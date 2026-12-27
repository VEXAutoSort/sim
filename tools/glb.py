"""STL triangle soup -> indexed, crease-smoothed GLB, one node per solid."""
import json, struct, numpy as np

CREASE = np.cos(np.deg2rad(38.0))

def weld(tris):
    """(n,3,3) float -> (verts, normals, indices) with creases kept sharp."""
    v = tris.reshape(-1, 3)
    q = np.round(v, 4)
    uq, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.ravel()

    a, b, c = tris[:, 0], tris[:, 1], tris[:, 2]
    fn = np.cross(b - a, c - a)
    ln = np.linalg.norm(fn, axis=1, keepdims=True)
    area = ln.ravel() / 2.0
    fn = np.divide(fn, np.where(ln == 0, 1, ln))

    # area-weighted normal per welded position
    acc = np.zeros((len(uq), 3))
    np.add.at(acc, inv, np.repeat(fn * area[:, None], 3, axis=0))
    ln2 = np.linalg.norm(acc, axis=1, keepdims=True)
    vn = np.divide(acc, np.where(ln2 == 0, 1, ln2))

    # a face-vertex whose face normal is far from the averaged one gets split
    face_n = np.repeat(fn, 3, axis=0)
    smooth = np.einsum('ij,ij->i', face_n, vn[inv]) >= CREASE

    out_pos, out_nrm, idx = [uq], [vn], np.where(smooth, inv, -1)
    sharp = ~smooth
    if sharp.any():
        base = len(uq)
        out_pos.append(v[sharp])
        out_nrm.append(face_n[sharp])
        idx[sharp] = base + np.arange(sharp.sum())
    pos = np.concatenate(out_pos).astype(np.float32)
    nrm = np.concatenate(out_nrm).astype(np.float32)
    # 16-bit indices halve the file wherever a part is small enough for them
    idx = idx.astype(np.uint16 if len(pos) < 65536 else np.uint32)
    return pos, nrm, idx

def write(path, parts, scale=1.0):
    """parts: list of (name, tris). Units are whatever tris are in, times scale."""
    buf, views, acc, meshes, nodes = bytearray(), [], [], [], []
    for name, tris in parts:
        p, n, i = weld(np.asarray(tris, np.float64) * scale)
        icomp = 5123 if i.dtype == np.uint16 else 5125
        for data, kind, comp, typ in ((p, 34962, 5126, 'VEC3'),
                                      (n, 34962, 5126, 'VEC3'),
                                      (i, 34963, icomp, 'SCALAR')):
            while len(buf) % 4: buf.append(0)
            off = len(buf)
            raw = data.tobytes()
            buf.extend(raw)
            views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(raw), 'target': kind})
            a = {'bufferView': len(views) - 1, 'componentType': comp,
                 'count': int(len(data)), 'type': typ}
            if typ == 'VEC3':
                a['min'] = data.min(0).tolist()
                a['max'] = data.max(0).tolist()
            acc.append(a)
        base = len(acc) - 3
        meshes.append({'name': name, 'primitives': [
            {'attributes': {'POSITION': base, 'NORMAL': base + 1}, 'indices': base + 2, 'material': 0}]})
        nodes.append({'name': name, 'mesh': len(meshes) - 1})

    gltf = {
        'asset': {'version': '2.0', 'generator': 'autosort stl->glb'},
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes, 'meshes': meshes, 'accessors': acc, 'bufferViews': views,
        'buffers': [{'byteLength': len(buf)}],
        'materials': [{'name': 'default', 'pbrMetallicRoughness': {
            'baseColorFactor': [0.82, 0.82, 0.83, 1.0], 'metallicFactor': 0.25,
            'roughnessFactor': 0.55}}],
    }
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    while len(buf) % 4: buf.append(0)
    total = 12 + 8 + len(js) + 8 + len(buf)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(buf), 0x004E4942)); f.write(bytes(buf))
    return total
