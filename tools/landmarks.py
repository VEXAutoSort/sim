"""Measure the things the simulation needs: each bin, the tray, the ramp's
travel and what the two cameras actually see. Printed as JS ready to paste.
"""
import json, pathlib, sys, numpy as np, segment

HERE = pathlib.Path(__file__).parent
MAP = json.loads((HERE / 'parts.json').read_text())
J = json.loads((HERE / 'joints.json').read_text())

def main(stl):
    tris = segment.load(stl) * 1000.0
    lab = segment.segment(tris / 1000.0)
    lm = MAP['landmarks']
    tris += np.array([-lm['hub_centre_xy'][0], -lm['hub_centre_xy'][1], -lm['table_top_z']])

    def box(solids):
        v = tris[np.isin(lab, solids)].reshape(-1, 3)
        return v.min(0), v.max(0)

    pivot = np.array(J['ramp_rotate']['centre'][:2])
    print('// bins, measured; ring order runs anticlockwise from the far side')
    rows = []
    for s in MAP['groups']['bins']['solids']:
        lo, hi = box([s])
        c = (lo + hi) / 2
        d = c[:2] - pivot
        rows.append((np.degrees(np.arctan2(d[1], d[0])), float(np.hypot(*d)), c, hi[2] - lo[2], hi - lo))
    rows.sort(key=lambda r: -r[0])
    for az, r, c, h, sz in rows:
        print(f'  {{ x: {c[0]:7.1f}, y: {c[1]:7.1f}, deg: {az:6.1f}, r: {r:5.1f},'
              f' w: {sz[0]:5.1f}, l: {sz[1]:5.1f}, h: {h:4.1f} }},')

    for name in ('tray', 'ramp', 'bucket', 'cam_ramp_head', 'cam_tray_head'):
        lo, hi = box(MAP['groups'][name]['solids'])
        c = (lo + hi) / 2
        print(f'\n// {name:<14} centre ({c[0]:7.1f},{c[1]:7.1f},{c[2]:7.1f})'
              f'  size ({hi[0]-lo[0]:6.1f},{hi[1]-lo[1]:6.1f},{hi[2]-lo[2]:6.1f})'
              f'  top z {hi[2]:6.1f}')

    # how far the ramp has to swing to cover the fan, and the camera heights
    lo, hi = box(MAP['groups']['ramp']['solids'])
    print(f'\n// ramp spans y {lo[1]:.1f}..{hi[1]:.1f} from the hub, so it points +Y at yaw 0')
    print(f'// ramp lip reaches r = {hi[1] - pivot[1]:.1f} mm from the rotation axis')
    print(f'// bin azimuths {rows[0][0]:.1f} down to {rows[-1][0]:.1f}'
          f'  -> ramp travel {rows[0][0] - rows[-1][0]:.1f} deg')
    tl, th = box(MAP['groups']['tray']['solids'])
    for cam, stage_top in (('cam_tray_head', th[2]), ('cam_ramp_head', hi[2])):
        clo, chi = box(MAP['groups'][cam]['solids'])
        h = (clo[2] + chi[2]) / 2 - stage_top
        w = 2 * h * np.tan(np.radians(41))
        print(f'// {cam}: {h:.0f} mm above its stage -> {w:.0f} mm wide -> {960/w:.2f} px/mm')

if __name__ == '__main__':
    main(sys.argv[1])
