"""Find each revolute joint from where two links meet.

A servo joint is a ring of contact between the two parts it joins. Take the
vertices of A that sit within a few millimetres of B: their centroid is the
joint centre, and because that contact lies in a plane square to the axis, the
direction of least spread is the axis itself.
"""
import json, pathlib, sys, numpy as np
from scipy.spatial import cKDTree
import segment

HERE = pathlib.Path(__file__).parent
MAP = json.loads((HERE / 'parts.json').read_text())

CHAIN = [('arm_base', 'arm_upper'), ('arm_upper', 'arm_fore'),
         ('arm_fore', 'arm_wrist'), ('arm_wrist', 'arm_gripper'),
         ('hub_fixed', 'ramp'), ('bucket_mount', 'bucket'),
         ('tray_stand', 'tray')]

def main(stl, tol=4.0):
    tris = segment.load(stl) * 1000.0
    lab = segment.segment(tris / 1000.0)
    lm = MAP['landmarks']
    tris += np.array([-lm['hub_centre_xy'][0], -lm['hub_centre_xy'][1], -lm['table_top_z']])

    verts = {}
    for name, grp in MAP['groups'].items():
        v = tris[np.isin(lab, grp['solids'])].reshape(-1, 3)
        verts[name] = np.unique(np.round(v, 3), axis=0)

    out = {}
    print(f'{"joint":<26}{"centre x,y,z":>26}{"axis":>24}{"pts":>7}{"flat":>8}')
    for a, b in CHAIN:
        ta, tb = cKDTree(verts[a]), cKDTree(verts[b])
        pairs = ta.query_ball_tree(tb, tol)
        sel = np.array([i for i, p in enumerate(pairs) if p], dtype=int)
        if len(sel) < 12:
            print(f'{a}->{b:<16} no contact within {tol} mm'); continue
        pts = verts[a][sel]
        ctr = pts.mean(0)
        u, s, vt = np.linalg.svd(pts - ctr, full_matrices=False)
        axis = vt[2]                      # least spread = normal of the contact plane
        if axis[np.argmax(np.abs(axis))] < 0: axis = -axis
        flat = s[2] / s[1]                # small => the contact really is planar
        out[f'{a}->{b}'] = {'centre': [round(float(x), 2) for x in ctr],
                            'axis': [round(float(x), 4) for x in axis],
                            'points': int(len(pts)), 'flatness': round(float(flat), 3)}
        print(f'{a}->{b:<16}({ctr[0]:>7.1f},{ctr[1]:>7.1f},{ctr[2]:>7.1f})'
              f'  ({axis[0]:>6.3f},{axis[1]:>6.3f},{axis[2]:>6.3f}){len(pts):>7}{flat:>8.3f}')
    (HERE / 'joints.json').write_text(json.dumps(out, indent=2) + '\n')

if __name__ == '__main__':
    main(sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 4.0)
