"""Split the Onshape STL export into connected solids.

    python3 tools/segment.py "Full Assembly.stl" build/

Writes tris.npy (metres) and labels.npy. Two solids are the same body when they
share a welded vertex, which is what Onshape's per-part meshes give you.
"""
import sys, struct, pathlib, numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

def load(path):
    raw = pathlib.Path(path).read_bytes()
    n = struct.unpack('<I', raw[80:84])[0]
    rec = np.frombuffer(raw, count=n, offset=84,
        dtype=np.dtype([('n', '<3f4'), ('v', '<3,3f4'), ('a', '<u2')]))
    return rec['v'].astype(np.float64)

def segment(tris):
    v = tris.reshape(-1, 3)
    _, inv = np.unique(np.round(v, 4), axis=0, return_inverse=True)
    idx = inv.ravel().reshape(-1, 3)
    rows = np.concatenate([idx[:, 0], idx[:, 1], idx[:, 2]])
    cols = np.concatenate([idx[:, 1], idx[:, 2], idx[:, 0]])
    g = coo_matrix((np.ones(len(rows), np.int8), (rows, cols)),
                   shape=(idx.max() + 1,) * 2)
    _, lab = connected_components(g, directed=False)
    return lab[idx[:, 0]]

if __name__ == '__main__':
    out = pathlib.Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    tris = load(sys.argv[1])
    # the export has shipped in both metres and centimetres; normalise to metres
    span = (tris.reshape(-1, 3).max(0) - tris.reshape(-1, 3).min(0)).max()
    if span > 20: tris /= 100.0
    lab = segment(tris)
    np.save(out / 'tris.npy', tris.astype(np.float32))
    np.save(out / 'labels.npy', lab.astype(np.int32))
    print(f'{len(tris)} triangles, {lab.max()+1} solids -> {out}')
