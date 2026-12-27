"""Recover each revolute joint from the bearing surface where two links meet.

Fitting a plane to the contact points does not work: the contact includes flat
mating faces and bolt holes, so the plane lands anywhere. The bearing itself is
a cylinder, and on a cylinder every surface normal is square to the axis. So
take the normals of the contact triangles and find the direction most nearly
perpendicular to all of them -- that is the axis. Then fit a circle to the
contact points projected along it to get the centre.
"""
import json, pathlib, sys, numpy as np
from scipy.spatial import cKDTree
import segment

HERE = pathlib.Path(__file__).parent
MAP = json.loads((HERE / 'parts.json').read_text())

# Seed axes that the machine's layout fixes in advance. The pan and the hub are
# turntables on flat plates, so vertical. The hopper tips on a trunnion lying
# along X. Elbow and wrist_flex are the two joints of a planar arm carried round
# by the pan, so both are horizontal and square to the arm's reach: SEED_PLANAR
# marks them, and the direction is worked out from the pose.
SEED_PLANAR = 'planar'
CHAIN = [
    ('arm_base', 'arm_upper', 'shoulder_pan', (0, 0, 1)),
    ('arm_upper', 'arm_fore', 'elbow', SEED_PLANAR),
    ('arm_fore', 'arm_wrist', 'wrist_flex', SEED_PLANAR),
    ('arm_wrist', 'arm_gripper', 'wrist_roll', None),
    ('hub_fixed', 'ramp', 'ramp_rotate', (0, 0, 1)),
    ('bucket_mount', 'bucket', 'bucket_tip', (1, 0, 0)),
]

def fit(tris_a, verts_b, tol, seed=None):
    """tris_a: (n,3,3). seed: a known axis direction to start from.

    Iterates: keep only the contact faces whose normal is square to the current
    axis -- the bearing surface -- and re-fit from those alone. That sheds the
    flat mating plates and bolt bosses that otherwise dominate.
    """
    a, b, c = tris_a[:, 0], tris_a[:, 1], tris_a[:, 2]
    n = np.cross(b - a, c - a)
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    keep = ln.ravel() > 1e-9
    tris_a, n = tris_a[keep], n[keep] / ln[keep]

    tree = cKDTree(verts_b)
    ctrs = tris_a.mean(1)
    near = tree.query(ctrs, distance_upper_bound=tol)[0] < np.inf
    if near.sum() < 20:
        return None
    N, pts = n[near], tris_a[near].reshape(-1, 3)

    if seed is not None:
        axis = np.asarray(seed, float); axis /= np.linalg.norm(axis)
    else:
        _, _, vt = np.linalg.svd(N, full_matrices=False)
        axis = vt[-1] / np.linalg.norm(vt[-1])

    keep_n, keep_p = N, pts
    for _ in range(6):
        m = np.abs(keep_n @ axis) < 0.25           # only the cylindrical faces
        if m.sum() < 12: break
        keep_n = keep_n[m]
        keep_p = pts.reshape(-1, 3, 3)[:len(m)][m].reshape(-1, 3) if False else keep_p
        _, _, vt = np.linalg.svd(keep_n, full_matrices=False)
        new = vt[-1] / np.linalg.norm(vt[-1])
        if new @ axis < 0: new = -new
        if np.allclose(new, axis, atol=1e-4): axis = new; break
        axis = new
    sel = np.abs(N @ axis) < 0.25
    if sel.sum() >= 12:
        N = N[sel]
        pts = tris_a[near][sel].reshape(-1, 3)
    perp = float(np.abs(N @ axis).mean())          # 0 = a perfect cylinder

    # circle fit in the plane square to the axis
    e1 = np.cross(axis, [0, 0, 1.0])
    if np.linalg.norm(e1) < 1e-6: e1 = np.cross(axis, [0, 1.0, 0])
    e1 /= np.linalg.norm(e1); e2 = np.cross(axis, e1)
    p = pts - pts.mean(0)
    u, v = p @ e1, p @ e2
    A = np.column_stack([u, v, np.ones(len(u))])
    sol, *_ = np.linalg.lstsq(A, u**2 + v**2, rcond=None)
    cu, cv = sol[0] / 2, sol[1] / 2
    rad = float(np.sqrt(sol[2] + cu**2 + cv**2))
    resid = float(np.abs(np.hypot(u - cu, v - cv) - rad).mean())
    centre = pts.mean(0) + e1 * cu + e2 * cv
    if axis[np.argmax(np.abs(axis))] < 0: axis = -axis
    return axis, centre, rad, perp, resid, int(near.sum())

def main(stl, tol=5.0):
    tris = segment.load(stl) * 1000.0
    lab = segment.segment(tris / 1000.0)
    lm = MAP['landmarks']
    tris += np.array([-lm['hub_centre_xy'][0], -lm['hub_centre_xy'][1], -lm['table_top_z']])

    tri_of, vert_of = {}, {}
    for name, grp in MAP['groups'].items():
        t = tris[np.isin(lab, grp['solids'])]
        tri_of[name] = t
        vert_of[name] = np.unique(np.round(t.reshape(-1, 3), 3), axis=0)

    # the pan centre first: the planar seeds are square to the arm's reach
    pan = fit(tri_of['arm_base'], vert_of['arm_upper'], tol, (0, 0, 1))
    grip = vert_of['arm_gripper'].mean(0)
    reach = np.array([grip[0] - pan[1][0], grip[1] - pan[1][1], 0.0])
    reach /= np.linalg.norm(reach)
    planar = np.array([-reach[1], reach[0], 0.0])

    out = {}
    print(f'{"joint":<14}{"centre x,y,z":>25}{"axis":>23}{"r mm":>7}{"perp":>7}{"fit":>7}')
    for a, b, name, seed in CHAIN:
        if seed is SEED_PLANAR: seed = planar
        best = None
        for x, y in ((a, b), (b, a)):
            r = fit(tri_of[x], vert_of[y], tol, seed)
            if r and (best is None or r[4] < best[4]): best = r
        if not best:
            print(f'{name:<14} no contact'); continue
        axis, ctr, rad, perp, resid, n = best
        out[name] = {'centre': [round(float(v), 2) for v in ctr],
                     'axis': [round(float(v), 4) for v in axis],
                     'radius': round(rad, 2), 'perp': round(perp, 3),
                     'residual': round(resid, 3), 'faces': n}
        print(f'{name:<14}({ctr[0]:>7.1f},{ctr[1]:>7.1f},{ctr[2]:>7.1f})'
              f' ({axis[0]:>6.3f},{axis[1]:>6.3f},{axis[2]:>6.3f}){rad:>7.1f}{perp:>7.3f}{resid:>7.2f}')
    (HERE / 'joints.json').write_text(json.dumps(out, indent=2) + '\n')
    print('\nperp near 0 and fit under ~1 mm means the bearing was really found.')

if __name__ == '__main__':
    main(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 5.0)
