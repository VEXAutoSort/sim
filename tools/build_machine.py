"""Onshape STL -> machine.glb, one node per moving group.

    python3 tools/build_machine.py "Full Assembly.stl"

The CAD frame is re-origined so the ramp hub is at (0,0) and the table top is
z = 0, which is the frame the simulation works in. Units are millimetres.
"""
import sys, json, pathlib, numpy as np, glb

HERE = pathlib.Path(__file__).parent
MAP = json.loads((HERE / 'parts.json').read_text())
BUILD = HERE / 'build'

def main(stl):
    import segment
    tris = segment.load(stl) * 1000.0          # metres -> mm
    lab = segment.segment(tris / 1000.0)

    lm = MAP['landmarks']
    off = np.array([-lm['hub_centre_xy'][0], -lm['hub_centre_xy'][1], -lm['table_top_z']])
    tris = tris + off

    parts, report = [], []
    for name, grp in MAP['groups'].items():
        m = np.isin(lab, grp['solids'])
        if not m.any():
            raise SystemExit(f'group {name} matched no triangles')
        t = tris[m]
        parts.append((name, t))
        v = t.reshape(-1, 3)
        report.append((name, int(m.sum()), v.min(0), v.max(0)))

    BUILD.mkdir(exist_ok=True)
    out = HERE.parent / 'assets' / 'machine.glb'
    out.parent.mkdir(exist_ok=True)
    size = glb.write(str(out), parts)

    print(f'{len(parts)} groups, {len(tris)} triangles, {size/1e6:.2f} MB -> {out}')
    print(f'\n{"group":<16}{"tris":>8}  {"min x,y,z":>26}  {"max x,y,z":>26}')
    for n, c, lo, hi in report:
        print(f'{n:<16}{c:>8}  ({lo[0]:>7.1f},{lo[1]:>7.1f},{lo[2]:>7.1f})  '
              f'({hi[0]:>7.1f},{hi[1]:>7.1f},{hi[2]:>7.1f})')

if __name__ == '__main__':
    main(sys.argv[1])
