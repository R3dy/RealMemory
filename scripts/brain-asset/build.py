"""Builds the brain surface that threads.py turns into ui/public/studio/brain.bin.

Source: the MNI ICBM152 2009a nonlinear symmetric template (grey and white
matter maps, 1 mm), as shipped in the nilearn wheel. Its licence asks for the
copyright notice in all copies: ui/public/studio/brain-notice.txt ships with it.

    python build.py <folder with the mni_icbm152_*.nii.gz files> surface.bin
    python threads.py surface.bin ../../ui/public/studio/brain.bin

Needs numpy, scipy, scikit-image and fast-simplification. The output holds
  * the brain surface (vertices, faces, how deep each vertex sits in a fold)
  * white matter fibres, traced along simulated current through white matter
  * anchor points per kind of memory, where the page puts a memory's light
All coordinates are millimetres in template space, stored as int16 / 100.
"""
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import cg
from skimage.measure import marching_cubes
import fast_simplification

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
ORIGIN = np.array([-98.0, -134.0, -72.0])
SURFACE_FACES = 84_000
ISO = 0.5
RNG = np.random.default_rng(152)


def volume(kind):
    raw = gzip.open(SRC / f"mni_icbm152_{kind}_tal_nlin_sym_09a_converted.nii.gz").read()
    dim = struct.unpack("<8h", raw[40:56])[1:4]
    data = np.frombuffer(raw, np.uint8, count=int(np.prod(dim)), offset=352)
    return data.reshape(dim, order="F").astype(np.float32) / 255.0


gm, wm = volume("gm"), volume("wm")


def grid_mm(shape, step=1):
    axes = [ORIGIN[i] + np.arange(shape[i]) * step for i in range(3)]
    return np.meshgrid(*axes, indexing="ij")


# ---------------------------------------------------------------- surface
def surface():
    # The averaged template has shallow folds. Weighing white matter up and
    # sharpening brings the gyri back without inventing any.
    tissue = np.clip(gm * 0.5 + wm, 0, 1)
    sharp = ndi.gaussian_filter(tissue + 3.0 * (tissue - ndi.gaussian_filter(tissue, 3.0)), 0.7)
    lab, _ = ndi.label(sharp > ISO)
    brain = lab == np.argmax(np.bincount(lab.ravel())[1:]) + 1
    # Fill the ventricles and other hollows: they would show as blobs through the glass.
    solid = ndi.binary_fill_holes(ndi.binary_closing(brain, iterations=2))
    field = np.where(ndi.binary_dilation(brain, iterations=2), sharp, 0.0)
    field = np.where(ndi.binary_erosion(solid, iterations=4), 1.0, field)
    v, f, _, _ = marching_cubes(np.pad(field, 2), ISO)
    v = v - 2
    f = largest_piece(v, f)
    v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=SURFACE_FACES)
    v = smooth(v, f, 2)
    v, f = compact(v, largest_piece(v, f))
    # Faces must wind outwards, or the glass is drawn inside out.
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    if np.einsum("ij,ij->i", a, np.cross(b, c)).sum() < 0:
        f = f[:, ::-1]
    # Fold depth: distance to a smooth hull around the brain.
    hull = ndi.binary_closing(np.pad(solid, 20), structure=ndi.generate_binary_structure(3, 1), iterations=16)
    depth = ndi.distance_transform_edt(hull)
    at = ndi.map_coordinates(depth, (v + 20).T, order=1)
    return v + ORIGIN, f, np.clip(at / 10.0, 0, 1)


def largest_piece(v, f):
    n = len(v)
    g = coo_matrix((np.ones(len(f) * 3), (f[:, [0, 1, 2]].ravel(), f[:, [1, 2, 0]].ravel())), shape=(n, n))
    from scipy.sparse.csgraph import connected_components

    _, lab = connected_components(g, directed=False)
    big = np.argmax(np.bincount(lab[f[:, 0]]))
    return f[lab[f[:, 0]] == big]


def compact(v, f):
    used = np.zeros(len(v), bool)
    used[f] = True
    remap = np.cumsum(used) - 1
    return v[used], remap[f]


def smooth(v, f, rounds):
    """Taubin smoothing: takes off voxel steps without shrinking the brain."""
    n = len(v)
    i, j = f[:, [0, 1, 2]].ravel(), f[:, [1, 2, 0]].ravel()
    a = coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)).tocsr()
    a = ((a + a.T) > 0).astype(np.float64)
    avg = diags(1.0 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)) @ a
    for _ in range(rounds):
        v = v + 0.55 * (avg @ v - v)
        v = v - 0.57 * (avg @ v - v)
    return v


# ---------------------------------------------------------------- fibres
STEP = 2


def fibres():
    """Current through white matter between two sets of electrodes, three times:
    cortex to brainstem, left to right, and front to back. Its flow lines
    follow the real projection, callosal and association pathways."""
    w = ndi.zoom(ndi.gaussian_filter(wm, 0.8), 1 / STEP, order=1)
    g = ndi.zoom(ndi.gaussian_filter(gm, 0.8), 1 / STEP, order=1)
    x, y, z = grid_mm(w.shape, STEP)
    inside = (w + g) > 0.35
    lab, _ = ndi.label(inside)
    inside = lab == np.argmax(np.bincount(lab.ravel())[1:]) + 1
    sigma = np.where(inside, 0.012 + w**2, 0)
    rim = inside & ~ndi.binary_erosion(inside, iterations=1)
    cerebellum = (z < -16) & (y < -42)
    stem = inside & (z < -52) & (np.abs(x) < 14) & (y > -48)
    cortex = rim & ~cerebellum & (z > -30) & ~stem
    sets = [
        ("projection", cortex, stem, 520),
        ("callosal", cortex & (x < -14) & (z > -8), cortex & (x > 14) & (z > -8), 300),
        ("association", cortex & (y > 22), cortex & (y < -62), 380),
        ("cerebellar", rim & cerebellum & (y < -56), stem | (inside & (np.abs(x) < 9) & (np.abs(y + 32) < 7) & (np.abs(z + 34) < 8)), 300),
    ]
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(4) as pool:
        done = list(pool.map(lambda s: trace(sigma, inside, *s[1:]), sets))
    return [(name, lines) for (name, *_), lines in zip(sets, done)]


def trace(sigma, inside, source, sink, count):
    idx = -np.ones(inside.shape, np.int64)
    idx[inside] = np.arange(inside.sum())
    n = int(inside.sum())
    rows, cols, vals = [], [], []
    for ax in range(3):
        a = [slice(None)] * 3
        b = [slice(None)] * 3
        a[ax], b[ax] = slice(0, -1), slice(1, None)
        a, b = tuple(a), tuple(b)
        ok = inside[a] & inside[b]
        s = 2 * sigma[a][ok] * sigma[b][ok] / (sigma[a][ok] + sigma[b][ok])
        i, j = idx[a][ok], idx[b][ok]
        rows += [i, j]
        cols += [j, i]
        vals += [s, s]
    r, c, s = map(np.concatenate, (rows, cols, vals))
    adj = coo_matrix((s, (r, c)), shape=(n, n)).tocsr()
    pin = 10.0 * (source[inside] | sink[inside])
    diag = np.asarray(adj.sum(1)).ravel() + pin + 1e-9
    rhs = pin * source[inside]
    phi_in, _ = cg(diags(diag) - adj, rhs, rtol=1e-5, maxiter=1500, M=diags(1 / diag))
    phi = np.zeros(inside.shape)
    phi[inside] = phi_in
    # Carry the potential just past the edge so gradients there stay clean.
    near = ndi.distance_transform_edt(~inside, return_distances=False, return_indices=True)
    phi = ndi.gaussian_filter(phi[tuple(near)], 0.9)
    grad = [ndi.gaussian_filter(-d, 0.7) for d in np.gradient(phi)]

    seeds = np.argwhere(source & inside)
    seeds = seeds[RNG.permutation(len(seeds))[: count * 3]].astype(float) + RNG.uniform(-0.4, 0.4, (min(len(seeds), count * 3), 3))
    p, path, alive = seeds, [seeds], np.ones(len(seeds), bool)
    stop = ndi.binary_dilation(sink)
    end = np.full(len(seeds), 0)
    for k in range(1, 170):
        d1 = direction(grad, p)
        d2 = direction(grad, p + 0.4 * d1)
        nxt = p + 0.8 * d2 * alive[:, None]
        cell = np.clip(np.round(nxt).astype(int), 0, np.array(inside.shape) - 1)
        ok = inside[tuple(cell.T)]
        p = np.where((alive & ok)[:, None], nxt, p)
        end[alive & ok] = k
        path.append(p)
        alive &= ok & ~stop[tuple(cell.T)]
        if not alive.any():
            break
    path = np.stack(path, 1)
    lines = []
    for line, e in zip(path, end):
        pts = line[: e + 1]
        if len(pts) < 14:
            continue
        pts = ndi.gaussian_filter1d(pts, 2.2, axis=0, mode="nearest")
        cum = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
        if cum[-1] * STEP < 34:
            continue
        t = np.linspace(0, cum[-1], FIBRE_POINTS)
        lines.append(np.stack([np.interp(t, cum, pts[:, a]) for a in range(3)], 1) * STEP + ORIGIN)
        if len(lines) == count:
            break
    return np.array(lines)


FIBRE_POINTS = 22


def direction(grad, p):
    d = np.stack([ndi.map_coordinates(g, p.T, order=1, mode="nearest") for g in grad], 1)
    return d / np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- anchors
def anchors():
    """Where each kind of memory lives, after the part of the brain it leans on:
    events in the hippocampus, facts across the cortex, skills in the
    cerebellum and striatum. `working` is the prefrontal cortex, where the
    memories an agent just got arrive."""
    x, y, z = grid_mm(gm.shape)
    ax = np.abs(x)
    grey = gm > 0.55
    deep = ndi.distance_transform_edt((gm + wm) > 0.4) > 2.5
    t = np.clip((-y - 6) / 32, 0, 1)
    hippo = ((ax - (21 + 10 * t)) / 8) ** 2 + ((z - (-21 + 17 * t)) / 7) ** 2 + (np.maximum(np.abs(y + 22) - 17, 0) / 5) ** 2 < 1
    cerebellum = (z < -20) & (y < -46) & (z < -20 + (-y - 46) * 0.12)
    striatum = ((ax - 23) / 8) ** 2 + ((y - 3) / 17) ** 2 + ((z - 3) / 11) ** 2 < 1
    front = y > 34
    cortex = grey & deep & ~cerebellum & (z > -28) & ~front & ~hippo & ~striatum & (ax > 4) & ~((ax < 24) & (z < 22) & (y > -42))
    return {
        "episodic": spread(hippo & (gm + wm > 0.5), 1400),
        "semantic": spread(cortex, 3000),
        "procedural": np.concatenate([spread(cerebellum & grey & deep, 1700), spread(striatum, 400)]),
        "working": spread(front & grey & deep & (z > -8) & (z < 48), 240),
    }


def spread(mask, n):
    """`n` points of the mask, far apart first, so the first k of them always cover the region evenly."""
    pts = np.argwhere(mask).astype(np.float32)
    pts = pts[RNG.permutation(len(pts))[: min(len(pts), n * 6)]]
    pts += RNG.uniform(-0.5, 0.5, pts.shape).astype(np.float32)
    n = min(n, len(pts))
    far = np.full(len(pts), np.inf, np.float32)
    order = np.empty(n, np.int64)
    pick = 0
    for i in range(n):
        order[i] = pick
        far = np.minimum(far, ((pts - pts[pick]) ** 2).sum(1))
        far[pick] = -1
        pick = int(np.argmax(far))
    return pts[order] + ORIGIN


# ---------------------------------------------------------------- file
def main():
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(3) as pool:
        a, b, c = pool.submit(surface), pool.submit(fibres), pool.submit(anchors)
        (v, f, depth), bundles, spots = a.result(), b.result(), c.result()

    # Order vertices by first use so face indices are small steps: compresses far better.
    f = f[np.lexsort((v[f[:, 0], 0].round(-1), v[f[:, 0], 1].round(-1), v[f[:, 0], 2].round(-1)))]
    first = np.full(len(v), -1, np.int64)
    flat = f.ravel()
    _, at = np.unique(flat, return_index=True)
    order = flat[np.sort(at)]
    first[order] = np.arange(len(order))
    v, depth, f = v[order], depth[order], first[f]

    q = lambda p: np.round(np.asarray(p) * 100).astype("<i2")
    parts, head = [], {"version": 1, "scale": 0.01, "fibrePoints": FIBRE_POINTS, "arrays": {}}

    def put(name, arr):
        blob = arr.tobytes()
        blob += b"\0" * (-len(blob) % 4)
        head["arrays"][name] = {"type": arr.dtype.str.strip("<|"), "count": int(arr.size), "offset": sum(map(len, parts))}
        parts.append(blob)

    put("vertices", np.diff(q(v), axis=0, prepend=np.zeros((1, 3), "<i2")).astype("<i2").T.copy())
    put("faces", np.diff(f.ravel(), prepend=0).astype("<i4"))
    put("depth", (depth * 255).round().astype("u1"))
    for name, lines in bundles:
        put(f"fibres.{name}", q(lines))
    for name, pts in spots.items():
        put(f"anchors.{name}", q(pts))
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-(len(h) + 8) % 4)
    raw = b"RMB1" + struct.pack("<I", len(h)) + h + b"".join(parts)
    OUT.write_bytes(gzip.compress(raw, 9, mtime=0))
    print(f"{len(v)} vertices, {len(f)} faces, " + ", ".join(f"{n} {len(l)}" for n, l in bundles))
    print({k: len(p) for k, p in spots.items()}, f"{OUT.stat().st_size / 1024:.0f} KB (raw {len(raw) / 1024:.0f} KB)")


main()
