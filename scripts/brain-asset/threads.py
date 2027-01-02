"""Draws the brain as threads: turns the surface from build.py into ui/public/studio/brain.bin.

    python threads.py <brain surface .bin from build.py> <output .bin>

Needs numpy and scipy. The look follows the RealMemory brand picture: bundles of
fine threads run along the folds, the folds themselves stay dark. The large
folds (Sylvian fissure, central sulcus, temporal folds) come from the template;
the ones in between are grown, because an averaged brain has lost them.

The output holds
  * threads in five groups: folds, cerebellum, stem, web (inside) and halo (outside)
  * cover: a plain surface just under the threads, which hides what lies behind it
  * roads: points on the threads, each knowing the next one on its way to the
    front, so a recall can run along the threads
  * anchor points per kind of memory, all on a thread
All coordinates are millimetres in template space (right, front, up).
"""
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import ConvexHull, cKDTree

RNG = np.random.default_rng(152)
CENTRE = np.array([33.0, -18.0, 10.0])  # of one half; the other mirrors it
STEP = 3.0  # mm between two points of a thread
FOLD_THREADS = 64
FOLD_WIDTH = 20.5  # mm from one fold to the next
SCALE = 0.05


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- surface
def read_surface(path):
    raw = gzip.open(path).read()
    size = struct.unpack("<I", raw[4:8])[0]
    head = json.loads(raw[8 : 8 + size])
    kind = {"i2": np.int16, "u1": np.uint8}

    def read(name):
        a = head["arrays"][name]
        return np.frombuffer(raw, kind[a["type"]], a["count"], 8 + size + a["offset"])

    steps = read("vertices").reshape(3, -1).astype(np.int64)
    return np.cumsum(steps, 1).astype(np.int16).T * head["scale"], read("depth") / 255.0


def sphere(n):
    """Evenly spread directions with triangles between them."""
    i = np.arange(n) + 0.5
    z, a = 1 - 2 * i / n, np.pi * (1 + 5**0.5) * i
    r = np.sqrt(1 - z * z)
    p = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    return p, ConvexHull(p).simplices


def averager(n, f):
    i, j = f[:, [0, 1, 2]].ravel(), f[:, [1, 2, 0]].ravel()
    a = coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)).tocsr()
    a = ((a + a.T) > 0).astype(np.float64)
    return diags(1 / np.asarray(a.sum(1)).ravel()) @ a


def spread_out(avg, x, rounds):
    for _ in range(rounds):
        x = avg @ x
    return x


def half(verts, depth, side):
    """One half of the cerebrum as a distance from its middle in every direction, and how its folds run."""
    c = CENTRE * [side, 1, 1]
    d, f = sphere(26_000)
    avg = averager(len(d), f)
    rel = verts - c
    far = np.linalg.norm(rel, axis=1)
    gap, near = cKDTree(rel / far[:, None]).query(d, k=14)
    got = np.where(gap < 0.10, far[near], 0)
    r = np.sort(got, axis=1)[:, -4]
    hit = r > 0
    # Towards the other half a flat wall closes it.
    inward = -side * d[:, 0]
    wall = np.where(inward > 0.02, (abs(c[0]) - 2.5) / np.maximum(inward, 0.02), 1e3)
    r = np.minimum(np.where(hit, r, 60), wall)
    r = spread_out(avg, r, 10)
    # Groove or crown, from the outermost layer of the template.
    top = np.where(got >= np.sort(got, axis=1)[:, -5:-4], 1.0, 0.0) * (gap < 0.10)
    deep = (depth[near] * top).sum(1) / np.maximum(top.sum(1), 1)
    fold = -(spread_out(avg, deep, 3) - spread_out(avg, deep, 120))
    fold = np.clip(fold / np.percentile(np.abs(fold), 90), -1.3, 1.3)
    return c, d, f, avg, r, fold


def blur_mm(avg, edge, x, sigmas):
    """Blur by millimetres: where the corners sit closer together it takes more rounds."""
    ladder = [0, 3, 6, 10, 16, 24, 36, 54, 80, 120, 180]
    seen, done = [x], 0
    for n in ladder[1:]:
        x = spread_out(avg, x, n - done)
        seen.append(x)
        done = n
    seen = np.stack(seen)
    out = []
    for s in sigmas:
        at = np.interp(2 * s**2 / edge**2, ladder, np.arange(len(ladder)))
        lo = np.minimum(at.astype(int), len(ladder) - 2)
        i = np.arange(len(edge))
        out.append(seen[lo, i] * (1 - at + lo) + seen[lo + 1, i] * (at - lo))
    return out


def grow_folds(avg, edge, fold, rng):
    """Winding folds of one width everywhere. They start from the template's and keep following them."""
    fine = FOLD_WIDTH / (2 * np.pi) * 1.1
    u = fold + 0.5 * rough(avg, rng, 30)
    for _ in range(22):
        a, b = blur_mm(avg, edge, u, (fine, fine * 1.6))
        band = a - b
        u = np.tanh(1.5 * band / band.std() + 0.6 * fold)
    (u,) = blur_mm(avg, edge, u, (3.4,))
    return u / np.percentile(np.abs(u), 96)


def sylvian(p):
    """How close a point is to the long fissure above the temporal lobe, 0 to 1."""
    t = np.linspace(0, 1, 40)[:, None]
    line = np.array([24, -9]) * (1 - t) + np.array([-46, 17]) * t + np.array([0, -3]) * np.sin(np.pi * t)
    gap = cKDTree(line).query(p[:, 1:])[0]
    return np.exp(-((gap / 4.5) ** 2)) * np.clip((np.abs(p[:, 0]) - 32) / 8, 0, 1)


def rough(avg, rng, rounds):
    x = spread_out(avg, rng.standard_normal(avg.shape[0]), rounds)
    return x / x.std()


# ---------------------------------------------------------------- threads
def contours(f, level):
    """Where a value on the surface is zero: runs of (corner a, corner b, share of b)."""
    e = np.stack([f, np.roll(f, -1, 1)], 2).reshape(-1, 2)
    e.sort(1)
    cut = (level[e[:, 0]] > 0) != (level[e[:, 1]] > 0)
    key = e[:, 0] * len(level) + e[:, 1]
    tri = cut.reshape(-1, 3)
    pairs = key.reshape(-1, 3)[tri.sum(1) == 2][tri[tri.sum(1) == 2]].reshape(-1, 2)
    names, ends = np.unique(pairs, return_inverse=True)
    ends = ends.reshape(-1, 2)
    joined = [[] for _ in names]
    for a, b in ends.tolist():
        joined[a].append(b)
        joined[b].append(a)
    a, b = names // len(level), names % len(level)
    share = level[a] / (level[a] - level[b])
    seen = np.zeros(len(names), bool)
    for start in range(len(names)):
        if seen[start]:
            continue
        run, at = [start], start
        seen[start] = True
        while True:
            at = next((n for n in joined[at] if not seen[n]), None)
            if at is None:
                break
            seen[at] = True
            run.append(at)
        if start in joined[run[-1]] and len(run) > 2:
            run.append(start)
        yield a[run], b[run], share[run]


def even(p, n, step=STEP, soft=1.6):
    """A run with its corners off, at even steps, with the surface direction at each point."""
    closed = np.allclose(p[0], p[-1])
    mode = "wrap" if closed else "nearest"
    q = np.concatenate([p[:-1], n[:-1]], 1) if closed else np.concatenate([p, n], 1)
    q = ndi.gaussian_filter1d(q, soft, axis=0, mode=mode)
    if closed:
        q = np.r_[q, q[:1]]
    at = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q[:, :3], axis=0), axis=1))]
    if at[-1] < 16:
        return None
    t = np.linspace(0, at[-1], max(5, int(at[-1] / step)))
    q = np.stack([np.interp(t, at, q[:, k]) for k in range(6)], 1)
    return q[:, :3], unit(q[:, 3:])


def fold_threads(verts, depth):
    out, surfaces = [], []
    for side in (-1, 1):  # left, right
        mine = verts[:, 0] * side > 0.5
        rng = np.random.default_rng(152 + side)
        c, d, f, avg, r, fold = half(verts[mine], depth[mine], side)
        ground = c + d * r[:, None]
        link = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        long = np.linalg.norm(ground[link[:, 0]] - ground[link[:, 1]], axis=1)
        edge = np.bincount(link.ravel(), np.repeat(long, 2)) / np.bincount(link.ravel())
        fissure = sylvian(ground)
        u = grow_folds(avg, edge, fold * (1 - fissure) - 2.5 * fissure, rng)
        outer = side * d[:, 0]
        # Raise the ribbons a little so the outline is lobed, like a brain.
        lift = 3.0 * np.clip(u, -1, 1) * np.clip(outer * 2 + 1, 0, 1)
        p = c + d * (r + spread_out(avg, lift, 3))[:, None]
        n = surface_normals(p, f, c)
        surfaces.append((p, n, f, u))
        loose = [blurred_noise(avg, edge, rng, 5.0) for _ in range(16)]
        broad = [blurred_noise(avg, edge, rng, 11.0) for _ in range(8)]
        sway = [blurred_noise(avg, edge, rng, 7.0) for _ in range(6)]
        # The walls between the halves and the underside stay nearly bare.
        hidden = (n[:, 0] * side < -0.35) | ((np.abs(p[:, 0]) < 22) & (n[:, 2] < -0.3))
        for k in range(FOLD_THREADS):
            level = rng.normal(0.22, 0.17) if k % 4 else rng.uniform(-0.2, 0.9)
            mix = loose[k % 16] * 0.15 + loose[(k * 5 + 3) % 16] * 0.10 + broad[k % 8] * 0.17
            up = 0.8 * sway[k % 6] + rng.normal(0, 0.5)
            at = p + n * up[:, None]
            for a, b, s in contours(f, u + mix - level):
                s = s[:, None]
                bare = hidden[a] & (k % 9 > 0)
                run_p, run_n = at[a] * (1 - s) + at[b] * s, n[a] * (1 - s) + n[b] * s
                for part in stretches(~bare):
                    line = even(run_p[part], run_n[part])
                    if line:
                        out.append(line)
    return out, surfaces


def blurred_noise(avg, edge, rng, sigma):
    (x,) = blur_mm(avg, edge, rng.standard_normal(avg.shape[0]), (sigma,))
    return x / x.std()


def stretches(keep):
    """The unbroken stretches of a run."""
    if keep.all():
        return [slice(None)]
    cut = np.flatnonzero(np.diff(np.r_[0, keep.astype(int), 0]))
    return [slice(a, b) for a, b in cut.reshape(-1, 2) if b - a > 6]


def surface_normals(p, f, c):
    cross = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    cross *= np.sign(np.einsum("ij,ij->i", cross, p[f[:, 0]] - c))[:, None]
    n = np.zeros_like(p)
    for k in range(3):
        np.add.at(n, f[:, k], cross)
    return unit(n)


def cerebellum_threads(rng):
    """Two joined lobes whose threads run from the stem to the back, like its leaves."""
    out = []
    for side in (-1, 1):
        c = np.array([side * 22.0, -67.0, -35.0])
        front, back = np.array([side * 15.0, -43.0, -29.0]), np.array([side * 19.0, -94.0, -38.0])
        axis = back - front
        e1 = unit(np.cross(axis, [0, 0, 1.0]))
        e2 = unit(np.cross(e1, axis))
        for k in range(300):
            a = 2 * np.pi * (k + rng.uniform(-0.5, 0.5)) / 300
            a += 0.13 * np.sin(a * 11 + side) + 0.1 * np.sin(a * 5)
            shell = 1 - 0.30 * rng.random() ** 4
            t = np.linspace(0, 1, 30)
            bulge = (1 - np.abs(2 * t**0.92 - 1) ** 2.5) ** 0.5
            turn = a + 0.22 * np.sin(t * rng.uniform(3, 7) + rng.uniform(0, 6.3))
            loose = (e1 * rng.normal(0, 2.2) + e2 * rng.normal(0, 2.2)) * (1 - bulge)[:, None]
            p = front + axis * t[:, None] + loose + (e1 * np.cos(turn)[:, None] * 24.0 + e2 * np.sin(turn)[:, None] * 18.5) * (bulge * shell)[:, None]
            line = even(p, unit(p - c), soft=0.8)
            if line:
                out.append(line)
    return out


def stem_threads(rng):
    """From under the middle of the brain down and back, where it fades."""
    spine = np.array([[0, -14, -8], [0, -21, -26], [0, -29, -44], [0, -36, -62], [0, -45, -82], [0, -57, -101], [0, -71, -118.0]])
    wide = np.array([24, 17, 13.5, 10.0, 7.5, 5.8, 4.8])
    deep = np.array([23, 15, 12.5, 9.0, 6.8, 5.2, 4.2])
    out = []
    t = np.linspace(0, 1, 34)
    at = np.linspace(0, 1, len(spine))
    mid = ndi.gaussian_filter1d(np.stack([np.interp(t, at, spine[:, k]) for k in range(3)], 1), 2, axis=0, mode="nearest")
    w = ndi.gaussian_filter1d(np.interp(t, at, wide), 2, mode="nearest")
    b = ndi.gaussian_filter1d(np.interp(t, at, deep), 2, mode="nearest")
    for k in range(150):
        a = 2 * np.pi * (k + rng.uniform(-0.5, 0.5)) / 150
        r = 1 - 0.5 * rng.random() ** 2
        turn = a + 0.16 * np.sin(a * 6) + rng.uniform(-0.9, 0.9) * t + 0.12 * np.sin(t * rng.uniform(5, 11) + a * 3)
        out_ = np.stack([np.cos(turn) * w, np.sin(turn) * b * 0.9, np.sin(turn) * b * -0.42], 1)
        p = mid + out_ * r
        out.append(even(p, unit(out_), soft=1.0))
    return [line for line in out if line]


def cover(surfaces):
    """The brain in a few thousand triangles, just under the threads. Never seen: it only hides what lies behind."""
    d, f = sphere(1400)
    verts, faces = [], []
    shapes = []
    for p, n, _, _ in surfaces:
        c = CENTRE * [np.sign(p[:, 0].mean()), 1, 1]
        out = unit(p - c)
        near = cKDTree(out).query(d, k=12)[1]
        r = np.linalg.norm(p - c, axis=1)[near].min(1) - 4.5
        shapes.append(c + d * r[:, None])
    for side in (-1, 1):
        shapes.append(np.array([side * 20.0, -68.0, -33.5]) + d * [17.0, 21.0, 13.5])
    for v in shapes:
        a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
        flip = np.einsum("ij,ij->i", np.cross(b - a, c - a), a - v.mean(0)) < 0
        g = np.where(flip[:, None], f[:, ::-1], f)
        faces.append(g + sum(map(len, verts)))
        verts.append(v)
    return np.concatenate(verts), np.concatenate(faces)


def web_threads(nodes, normals, pool, pool_n, rng):
    """Fine threads that leave a node for the folds around it."""
    tree = cKDTree(pool)
    out = []
    for p, n in zip(nodes, normals):
        near = np.array(tree.query_ball_point(p, 34))
        gap = np.linalg.norm(pool[near] - p, axis=1)
        near = near[(gap > 8) & ((pool_n[near] @ n) > 0.25)]
        if len(near) < 12:
            continue
        for j in rng.choice(near, 12, replace=False):
            q = pool[j]
            t = np.linspace(0, 1, max(4, int(np.linalg.norm(q - p) / 4)))[:, None]
            side = np.cross(unit(q - p), n) * rng.normal(0, 0.16) * np.linalg.norm(q - p)
            bow = (4 * t * (1 - t)) * (side + n * 0.6)
            out.append((p * (1 - t) + q * t + bow, unit(n * (1 - t) + pool_n[j] * t)))
    return out


def halo_threads(surfaces, rng):
    """A thin net just outside the brain."""
    p = np.concatenate([s[0] for s in surfaces])
    n = np.concatenate([s[1] for s in surfaces])
    open_air = np.flatnonzero((np.abs(p[:, 0]) > 7) & ((p[:, 2] > -30) | (np.abs(p[:, 0]) > 30)))
    pick = open_air[far_first(p[open_air], 520, rng)]
    out_at = p[pick] + n[pick] * rng.uniform(3.5, 12, len(pick))[:, None]
    tree, ground = cKDTree(out_at), cKDTree(p)
    done, out = set(), []
    for i in range(len(pick)):
        for j in tree.query(out_at[i], k=5)[1][1:]:
            if (min(i, j), max(i, j)) in done or (n[pick[i]] @ n[pick[j]]) < 0.5:
                continue
            done.add((min(i, j), max(i, j)))
            out.append((out_at[i], out_at[j], n[pick[i]], n[pick[j]]))
        for j in rng.choice(ground.query(out_at[i], k=60)[1], 2, replace=False):
            out.append((out_at[i], p[j], n[pick[i]], n[j]))
    t = np.linspace(0, 1, 3)[:, None]
    return [(a * (1 - t) + b * t, unit(na * (1 - t) + nb * t)) for a, b, na, nb in out]


# ---------------------------------------------------------------- places
def far_first(pts, n, rng):
    """`n` of the points, far apart first, so the first k always cover everything evenly."""
    n = min(n, len(pts))
    far = np.full(len(pts), np.inf)
    order = np.empty(n, np.int64)
    pick = int(rng.integers(len(pts)))
    for i in range(n):
        order[i] = pick
        far = np.minimum(far, ((pts - pts[pick]) ** 2).sum(1))
        far[pick] = -1
        pick = int(np.argmax(far))
    return order


def regions(p, group):
    """Which kind of memory a point belongs to, after the part of the brain it leans on: events in the
    temporal lobe around the hippocampus, facts across the cortex, skills in the cerebellum. `working`
    is the front, where the memories an agent just got arrive."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    cortex = (group == 0) & (x > 5)
    temporal = cortex & (x > 22) & (z < -4 - (y + 10) * 0.30) & (y > -52) & (y < 22)
    front = cortex & (y > 36) & (z > -12)
    return {
        "episodic": temporal,
        "semantic": cortex & ~temporal & (y < 32) & (z > -22),
        "procedural": (group == 1) & (y < -50) & (y > -90),
        "working": front,
    }


def roads(p, cost_at, front, rng):
    """A tree over the threads: every point knows the next one on its way to the front."""
    pick = far_first(p, 6000, rng)
    q, weight = p[pick], cost_at[pick]
    i, j = cKDTree(q).query_pairs(17, output_type="ndarray").T
    g = np.linalg.norm(q[i] - q[j], axis=1)
    # Long jumps are dear: a road keeps to the bundles and crosses bare ground only to save a long way round.
    cost = (g + 0.5 * g**2) * (weight[i] + weight[j]) / 2
    graph = coo_matrix((cost, (i, j)), shape=(len(q), len(q))).tocsr()
    ends = []
    for side in (-1, 1):
        mine = np.flatnonzero(front[pick] & (q[:, 0] * side > 8) & (q[:, 1] > 44) & (q[:, 2] > 0) & (q[:, 2] < 34))
        ends += list(mine[far_first(q[mine], 2, rng)])
    dist, before, _ = dijkstra(graph, directed=False, indices=ends, return_predecessors=True, min_only=True)
    ok = np.isfinite(dist)
    print(f"roads: {ok.mean():.1%} reach the front")
    nxt = np.where(before < 0, np.arange(len(q)), before)
    # Leave out the few without a way: a path that starts there would end at once.
    return q[ok], (np.cumsum(ok) - 1)[nxt[ok]]


# ---------------------------------------------------------------- file
def main(src, out_path):
    verts, depth = read_surface(src)
    x, y, z = np.abs(verts[:, 0]), verts[:, 1], verts[:, 2]
    low = (z < -18) & (y < -42) & (z < -14 + (-y - 46) * 0.16)
    stem = (x < 20) & (z < -18) & (y < 2)
    cerebrum = ~low & ~stem
    folds, surfaces = fold_threads(verts[cerebrum], depth[cerebrum])
    groups = {"folds": folds, "cerebellum": cerebellum_threads(RNG), "stem": stem_threads(RNG)}

    p = np.concatenate([line[0] for g in ("folds", "cerebellum") for line in groups[g]])
    n = np.concatenate([line[1] for g in ("folds", "cerebellum") for line in groups[g]])
    kind = np.repeat([0, 1], [sum(len(l[0]) for l in folds), sum(len(l[0]) for l in groups["cerebellum"])])
    crowd = np.array(cKDTree(p).query_ball_point(p, 2.6, return_length=True)).astype(float)
    crowd /= np.median(crowd)
    dense = crowd > 1.0

    spots, nodes = {}, []
    for name, mask in regions(p, kind).items():
        here = np.flatnonzero(mask & (dense | (kind == 1)))
        here = here[RNG.permutation(len(here))[:16_000]]
        want = {"episodic": 1400, "semantic": 3000, "procedural": 2100, "working": 240}[name]
        order = here[far_first(p[here], want, RNG)]
        spots[name] = p[order]
        nodes.append(order[: {"episodic": 90, "semantic": 300, "procedural": 60, "working": 60}[name]])
    nodes = np.concatenate(nodes)
    groups["web"] = web_threads(p[nodes], n[nodes], p[dense], n[dense], RNG)
    groups["halo"] = halo_threads(surfaces, RNG)
    busy = crowd > 1.1
    q, nxt = roads(p[busy], 1 / np.clip(crowd[busy], 0.3, 3), (kind[busy] == 0) & (p[busy, 1] > 36), RNG)
    write(out_path, groups, cover(surfaces), q, nxt, spots)


def write(path, groups, shape, road, nxt, spots):
    parts, head = [], {"version": 2, "scale": SCALE, "arrays": {}}
    grid = lambda p: np.round(np.asarray(p) / SCALE).astype("<i2")

    def put(name, arr):
        blob = arr.tobytes()
        head["arrays"][name] = {"type": arr.dtype.str.strip("<|"), "count": int(arr.size), "offset": sum(map(len, parts))}
        parts.append(blob + b"\0" * (-len(blob) % 4))

    for name, lines in groups.items():
        p = grid(np.concatenate([l[0] for l in lines]))
        put(f"{name}.runs", np.array([len(l[0]) for l in lines], "<i2"))
        # Steps, one axis after the other: packs to less than half.
        put(f"{name}.points", np.diff(p, axis=0, prepend=np.zeros((1, 3), "<i2")).astype("<i2").T.copy())
        print(f"{name}: {len(lines)} threads, {len(p)} points")
    put("cover.points", grid(shape[0]))
    put("cover.faces", shape[1].astype("<i2"))
    put("roads.points", grid(road))
    put("roads.next", nxt.astype("<i2"))
    for name, pts in spots.items():
        put(f"anchors.{name}", grid(pts))
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-(len(h) + 8) % 4)
    raw = b"RMB1" + struct.pack("<I", len(h)) + h + b"".join(parts)
    Path(path).write_bytes(gzip.compress(raw, 9, mtime=0))
    print(f"{Path(path).stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
