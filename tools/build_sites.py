#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Turn the OpenStreetMap downloads from fetch_osm.py into the app's sites.json.

One small map per beach, rotated so the ocean is at the top, as a class grid (sand, rock, lawn, parking ...)
plus building footprints, pools, roads, footpaths and trees. Map data © OpenStreetMap contributors (ODbL).

Each site: a 2 m class grid with the ocean at the top, one run-length string per row
(~ sea, f reef, s sand, r rock, v scrub, g lawn/park, d other land, P parking, p paved, w fresh water),
plus buildings [kind, levels, x,y ...], pools, roads [kind, lanes, x,y ...], paths, trees and points (metres).

    uv run tools/build_sites.py osm/ [out=macos/PixelShores/Data/sites.json]

Rounding is half up and lengths use compensated sums, so the same downloads always give the same file.
"""

import json
import math
import re
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).parent
BEACHES = json.loads((HERE / "beaches.json").read_text())
CELL = 2  # metres per grid cell
NAN = float("nan")


def round_half_up(v: float) -> float:
    f = math.floor(v)
    return f + 1 if v - f >= 0.5 else f


def r1(v: float) -> float:
    """half-metre precision for vectors"""
    return round_half_up(v * 2) / 2


def hypot(a: float, b: float) -> float:
    """length of (a, b), scaled by the larger value and summed with Kahan compensation"""
    x, y = abs(a), abs(b)
    m = max(x, y)
    if m == math.inf:
        return math.inf
    if m == 0:
        return 0.0
    s = comp = 0.0
    for v in (x, y):
        n = v / m
        summand = n * n - comp
        prelim = s + summand
        comp = (prelim - s) - summand
        s = prelim
    return math.sqrt(s) * m


def leading_number(s, integer=False) -> float:
    """the number a string starts with ("3;4" is 3), or NaN"""
    if s is None:
        return NAN
    m = re.match(r"\s*([+-]?\d+)" if integer else r"\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)", str(s))
    return float(m.group(1)) if m else NAN


def fm(pattern: str, value) -> bool:
    return value is not None and re.fullmatch(pattern, str(value)) is not None


def letters(s: str) -> str:
    return re.sub(r"[^a-z]", "", unicodedata.normalize("NFD", s), flags=re.I).lower()


def build(b: dict, osm: Path):
    file = osm / f"{b['id']}.json"
    if not file.exists():
        print(b["id"], "no data, skipped")
        return None
    els = json.loads(file.read_text())["elements"]
    kx, ky = 111320 * math.cos(b["lat"] * math.pi / 180), 110540

    def en0(lat, lon):
        return [(lon - b["lon"]) * kx, (lat - b["lat"]) * ky]

    # centre on the mapped beach nearest the given point (the named one if there is one)
    ce = cn = 0.0
    best_b = 1e18
    for e in els:
        t = e.get("tags") or {}
        if t.get("natural") != "beach" or not e.get("geometry"):
            continue
        g = [en0(q["lat"], q["lon"]) for q in e["geometry"]]
        mx = sum(q[0] for q in g) / len(g)
        my = sum(q[1] for q in g) / len(g)
        named = bool(t.get("name") and b.get("name") and letters(b["name"])[:5] in letters(t["name"]))
        d = hypot(mx, my) - (300 if named else 0)
        if d < best_b and hypot(mx, my) < 450:
            best_b, ce, cn = d, mx, my
    if b.get("center") == "given":
        ce = cn = 0.0

    def en(lat, lon):
        q = en0(lat, lon)
        return [q[0] - ce, q[1] - cn]

    def rings_of(e):
        if e.get("type") == "way" and e.get("geometry"):
            return [{"role": "outer", "pts": [en(g["lat"], g["lon"]) for g in e["geometry"]]}]
        if e.get("type") == "relation" and e.get("members"):
            return [{"role": m.get("role") or "outer", "pts": [en(g["lat"], g["lon"]) for g in m["geometry"]]}
                    for m in e["members"] if m.get("geometry")]
        return []

    # ---- which way is the sea? average the water-side normal of the coastline near the centre ----
    coast = []
    for e in els:
        if (e.get("tags") or {}).get("natural") == "coastline" and e.get("geometry"):
            p = [en(g["lat"], g["lon"]) for g in e["geometry"]]
            coast += [(p[k], p[k + 1]) for k in range(len(p) - 1)]
    if not coast:
        print(b["id"], "no coastline in data, skipped")
        return None
    ax = ay = 0.0
    for a, c in coast:
        mx, my = (a[0] + c[0]) / 2, (a[1] + c[1]) / 2
        d, L = hypot(mx, my), hypot(c[0] - a[0], c[1] - a[1])
        w = L * math.exp(-(d * d) / (2 * 180 * 180))
        ax += (c[1] - a[1]) / L * w  # right of travel = water (land is on the left of OSM coastlines)
        ay += -(c[0] - a[0]) / L * w
    theta = (90 - b["seaBearing"]) * math.pi / 180 if b.get("seaBearing") is not None else math.atan2(ay, ax)
    phi = math.pi / 2 - theta
    cp, sp = math.cos(phi), math.sin(phi)
    FW = b.get("frame") or 600  # frame in metres
    FH = FW

    def rot(p):  # screen: x right, y down, sea up
        e2, n2 = p[0] * cp - p[1] * sp, p[0] * sp + p[1] * cp
        return [e2, -n2]

    # put the shoreline at the centre column 45% of the way down
    coast_r = [(rot(a), rot(c)) for a, c in coast]
    shore_y0, best = 0.0, 1e9
    for a, c in coast_r:
        if (a[0] <= 0) != (c[0] <= 0):
            t = -a[0] / (c[0] - a[0])
            y = a[1] + (c[1] - a[1]) * t
            if abs(y) < best:
                best, shore_y0 = abs(y), y
    ox = -FW / 2 + (b.get("shiftX") or 0)
    oy = shore_y0 - FH * 0.45 + (b.get("shiftY") or 0)

    def tf(p):
        q = rot(p)
        return [q[0] - ox, q[1] - oy]

    coast_f = [([a[0] - ox, a[1] - oy], [c[0] - ox, c[1] - oy]) for a, c in coast_r]

    cols, rows = math.ceil(FW / CELL), math.ceil(FH / CELL)
    G = [None] * (cols * rows)
    # land or water: side of the nearest coastline segment
    bins: dict[tuple[int, int], list[int]] = {}
    BS = 40
    for k, s in enumerate(coast_f):
        x0, x1 = math.floor(min(s[0][0], s[1][0]) / BS), math.floor(max(s[0][0], s[1][0]) / BS)
        y0, y1 = math.floor(min(s[0][1], s[1][1]) / BS), math.floor(max(s[0][1], s[1][1]) / BS)
        for bx in range(x0, x1 + 1):
            for by in range(y0, y1 + 1):
                bins.setdefault((bx, by), []).append(k)

    def seg_dist(px, py, s):
        """distance to a segment, and which side of it the point is on"""
        (a, c) = s
        dx, dy = c[0] - a[0], c[1] - a[1]
        L2 = dx * dx + dy * dy or 1
        t = max(0, min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L2))
        qx, qy = a[0] + dx * t - px, a[1] + dy * t - py
        cr = dx * (py - a[1]) - dy * (px - a[0])
        return qx * qx + qy * qy, cr, abs(cr) / math.sqrt(L2)

    for r in range(rows):
        for c in range(cols):
            px, py = (c + 0.5) * CELL, (r + 0.5) * CELL
            st = {"d": 1e18, "side": 0.0, "q": -1.0}

            # at a shared corner, the segment the point is most square to decides
            def consider(k):
                d, cr, q = seg_dist(px, py, coast_f[k])
                if d < st["d"] - 1e-6 or (d < st["d"] + 1e-6 and q > st["q"]):
                    st["d"], st["side"], st["q"] = min(d, st["d"]), cr, q

            bx0, by0 = math.floor(px / BS), math.floor(py / BS)
            rad = 0
            while rad < 12 and st["d"] == 1e18:
                for bx in range(bx0 - rad, bx0 + rad + 1):
                    for by in range(by0 - rad, by0 + rad + 1):
                        if max(abs(bx - bx0), abs(by - by0)) != rad:
                            continue
                        for k in bins.get((bx, by), []):
                            consider(k)
                if st["d"] != 1e18:
                    for bx in range(bx0 - rad - 1, bx0 + rad + 2):
                        for by in range(by0 - rad - 1, by0 + rad + 2):
                            for k in bins.get((bx, by), []):
                                consider(k)
                rad += 1
            # screen y is flipped relative to the map, so land (left of travel on the map) has a negative cross product
            G[r * cols + c] = "d" if st["side"] < 0 else "~"

    # ---- areas ----
    def in_poly(px, py, pts):
        ins = False
        j = len(pts) - 1
        for i in range(len(pts)):
            xi, yi = pts[i]
            xj, yj = pts[j]
            if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / (yj - yi) + xi:
                ins = not ins
            j = i
        return ins

    def in_area(px, py, rings):
        ins = False
        for ring in rings:
            if len(ring["pts"]) > 2 and in_poly(px, py, ring["pts"]):
                ins = ring["role"] != "inner"
        return ins

    def paint(rings, ch, only):
        rings = [{"role": ring["role"], "pts": [tf(p) for p in ring["pts"]]} for ring in rings]
        x0 = y0 = 1e9
        x1 = y1 = -1e9
        for ring in rings:
            for x, y in ring["pts"]:
                x0, x1, y0, y1 = min(x0, x), max(x1, x), min(y0, y), max(y1, y)
        c0, c1 = max(0, math.floor(x0 / CELL)), min(cols - 1, math.ceil(x1 / CELL))
        r0, r1_ = max(0, math.floor(y0 / CELL)), min(rows - 1, math.ceil(y1 / CELL))
        for r in range(r0, r1_ + 1):
            for c in range(c0, c1 + 1):
                i = r * cols + c
                if only and G[i] not in only:
                    continue
                if in_area((c + 0.5) * CELL, (r + 0.5) * CELL, rings):
                    G[i] = ch

    def is_area(e):
        g = e.get("geometry")
        return e.get("type") == "relation" or bool(
            g and len(g) > 3 and g[0]["lat"] == g[-1]["lat"] and g[0]["lon"] == g[-1]["lon"])

    LAND = ["d", "g", "v", "P", "p", "s", "r"]
    passes = [
        (lambda t: fm("residential|commercial|retail", t.get("landuse")), "d", LAND),
        (lambda t: t.get("leisure") == "park", b.get("parkAs") or "g", LAND),
        (lambda t: fm("grass|recreation_ground|village_green|meadow|cemetery", t.get("landuse"))
         or fm("garden|golf_course|pitch|playground|dog_park", t.get("leisure")), "g", LAND),
        (lambda t: fm("scrub|wood|grassland|heath|wetland", t.get("natural")) or fm("forest|orchard", t.get("landuse")), "v", LAND),
        (lambda t: t.get("amenity") == "parking" and t.get("parking") not in ("underground", "multi-storey"), "P", LAND),
        (lambda t: (t.get("highway") == "pedestrian" and t.get("area") == "yes") or t.get("place") == "square"
         or t.get("amenity") == "marketplace", "p", LAND),
        (lambda t: fm("beach|sand", t.get("natural")), "s", None),
        (lambda t: fm("bare_rock|rock|scree|shingle", t.get("natural")), "r", None),
        (lambda t: t.get("natural") == "water", "w", LAND),
        (lambda t: t.get("natural") == "reef", "f", ["~"]),
    ]
    for test, ch, only in passes:
        for e in els:
            t = e.get("tags")
            if not t or not is_area(e) or not test(t) or t.get("building"):
                continue
            paint(rings_of(e), ch, only)
    # cliffs (lines) become rock
    for e in els:
        t = e.get("tags")
        if not t or t.get("natural") != "cliff" or not e.get("geometry"):
            continue
        p = [tf(en(g["lat"], g["lon"])) for g in e["geometry"]]
        for k in range(len(p) - 1):
            L = hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1])
            if L == 0:
                continue
            s = 0
            while s <= L:
                x = p[k][0] + (p[k + 1][0] - p[k][0]) * s / L
                y = p[k][1] + (p[k + 1][1] - p[k][1]) * s / L
                for dy in range(-3, 4):
                    for dx in range(-3, 4):
                        c, r = math.floor((x + dx) / CELL), math.floor((y + dy) / CELL)
                        if 0 <= c < cols and 0 <= r < rows and G[r * cols + c] != "~":
                            G[r * cols + c] = "r"
                s += 1

    # ---- vectors, clipped to the frame ----
    def in_frame(pts, m=30):
        return any(x > -m and y > -m and x < FW + m and y < FH + m for x, y in pts)

    def flat(pts):
        return [v for x, y in pts for v in (r1(x), r1(y))]

    bldg, pools, roads, paths, trees, poi = [], [], [], [], [], []

    def levels(t):
        L = leading_number(t.get("building:levels"))
        if L > 0:
            return min(40, round_half_up(L))
        h = leading_number(t.get("height"))
        if h > 0:
            return max(1, round_half_up(h / 3.2))
        return 0

    for e in els:
        t = e.get("tags") or {}
        if t.get("building") and e.get("type") in ("way", "relation"):
            outer = [[tf(p) for p in ring["pts"]] for ring in rings_of(e) if ring["role"] != "inner"]
            for p in [p for p in outer if len(p) > 3 and in_frame(p)]:
                A = 0.0
                j = len(p) - 1
                for i in range(len(p)):
                    A += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1])
                    j = i
                A = abs(A / 2)
                kind, L = t["building"], levels(t)
                if kind == "yes":
                    kind = "commercial" if A > 1500 else "house"
                if fm("detached|residential|semidetached_house|bungalow|cabin|hut|terrace", kind):
                    kind = "house"
                if fm("hotel|apartments|dormitory|condominium", kind):
                    kind = "tower"
                if fm("retail|commercial|office|supermarket|kiosk|church|civic|public|school", kind):
                    kind = "church" if kind == "church" else "shop"
                if fm("roof|pavilion|carport|shelter|toilets|service|shed|garage|garages", kind):
                    kind = "shed" if kind == "toilets" else "roof" if kind in ("roof", "pavilion", "shelter", "carport") else "shed"
                if not fm("house|tower|shop|church|roof|shed", kind):
                    kind = "shop" if A > 1200 else "house"
                if not L:
                    L = (10 if A > 1500 else 5) if kind == "tower" else 2 if kind == "shop" else 1
                bldg.append([kind, L, *flat(p)])
            continue
        if t.get("leisure") == "swimming_pool" and e.get("geometry") and t.get("indoor") != "yes":
            p = [tf(en(g["lat"], g["lon"])) for g in e["geometry"]]
            if in_frame(p):
                pools.append(flat(p))
            continue
        if t.get("highway") and e.get("type") == "way" and e.get("geometry") and t.get("area") != "yes":
            p = [tf(en(g["lat"], g["lon"])) for g in e["geometry"]]
            if in_frame(p, 60):
                hw = t["highway"]
                if fm(r"(motorway|trunk|primary|secondary|tertiary)(_link)?", hw):
                    lanes = leading_number(t.get("lanes"), integer=True)
                    roads.append(["major1" if t.get("oneway") == "yes" else "major", int(lanes) if lanes == lanes and lanes else 2, *flat(p)])
                elif fm("residential|unclassified|living_street", hw):
                    roads.append(["minor", 2, *flat(p)])
                elif hw == "service" and t.get("service") != "parking_aisle" and t.get("access") != "private":
                    roads.append(["service", 1, *flat(p)])
                elif hw == "service":
                    roads.append(["aisle", 1, *flat(p)])
                elif fm("footway|path|pedestrian|cycleway|steps|track", hw) and t.get("tunnel") != "yes":
                    paths.append(["track" if hw == "track" else "foot", *flat(p)])
        if t.get("natural") == "tree" and e.get("type") == "node":
            x, y = tf(en(e["lat"], e["lon"]))
            if 0 < x < FW and 0 < y < FH:
                trees += [r1(x), r1(y)]
        if e.get("type") == "node" and (t.get("amenity") or t.get("shop") or t.get("tourism") or t.get("emergency")):
            x, y = tf(en(e["lat"], e["lon"]))
            if not (0 < x < FW and 0 < y < FH):
                continue
            am = t.get("amenity")
            k = ("lifeguard" if t.get("emergency") == "lifeguard" or am == "lifeguard"
                 else "food" if fm("restaurant|cafe|fast_food|ice_cream|bar|food_court", am)
                 else "toilets" if am in ("toilets", "shower")
                 else "shop" if t.get("shop") else None)
            if k:
                poi.append([k, r1(x), r1(y)])

    roads = merge_roads(roads)

    # ---- encode the grid as run-length rows ----
    grid = []
    for r in range(rows):
        s, c = "", 0
        while c < cols:
            ch, n = G[r * cols + c], 1
            while c + n < cols and G[r * cols + c + n] == ch:
                n += 1
            s += (str(n) if n > 1 else "") + ch
            c += n
        grid.append(s)
    counts: dict[str, int] = {}
    for ch in G:
        counts[ch] = counts.get(ch, 0) + 1
    bearing = round_half_up((90 - theta * 180 / math.pi + 360) % 360)
    print(f"{b['id']:<13} sea bearing {int(bearing)}° | cells {json.dumps(counts, separators=(',', ':'))} | bldg {len(bldg)} "
          f"pools {len(pools)} roads {len(roads)} paths {len(paths)} trees {len(trees) // 2} poi {len(poi)}")
    return {"name": b["name"], "island": b["island"], "lat": b["lat"], "lon": b["lon"], "w": FW, "h": FH, "cell": CELL,
            "grid": grid, "bldg": bldg, "pools": pools, "roads": roads, "paths": paths, "trees": trees, "poi": poi}


def merge_roads(lst):
    """join road pieces that meet end to end into long chains, so traffic can drive through"""
    items = [{"kind": r[0], "lanes": r[1], "pts": [[r[k], r[k + 1]] for k in range(2, len(r), 2)], "dead": False} for r in lst]

    def ang(a, b):
        return math.atan2(b[1] - a[1], b[0] - a[0])

    changed = True
    while changed:
        changed = False
        ends: dict[tuple, list] = {}
        for k, it in enumerate(items):
            if it["dead"]:
                continue
            for e in (0, 1):
                p = it["pts"][-1] if e else it["pts"][0]
                ends.setdefault((p[0], p[1]), []).append((k, e))
        for arr in ends.values():
            if len(arr) < 2:
                continue
            # at a junction, join the two pieces of the same road that line up best
            best = None
            for p1 in range(len(arr)):
                for p2 in range(len(arr)):
                    if p1 == p2:
                        continue
                    (i, ei), (j, ej) = arr[p1], arr[p2]
                    if i == j:
                        continue
                    A, Bq = items[i], items[j]
                    if A["dead"] or Bq["dead"] or A["kind"] != Bq["kind"]:
                        continue
                    if A["kind"] == "major1" and not (ei == 1 and ej == 0):
                        continue  # one-way: A runs into B
                    a, b = list(A["pts"]), list(Bq["pts"])
                    if ei == 0:
                        a.reverse()
                    if ej == 1:
                        b.reverse()
                    if len(a) < 2 or len(b) < 2:
                        continue
                    d = abs(ang(a[-2], a[-1]) - ang(b[0], b[1]))
                    if d > math.pi:
                        d = 2 * math.pi - d
                    if d < 0.8 and (best is None or d < best[0]):
                        best = (d, A, Bq, a, b)
            if best is None:
                continue
            _, A, Bq, a, b = best
            A["pts"] = a + b[1:]
            A["lanes"] = max(A["lanes"], Bq["lanes"])
            Bq["dead"] = True
            changed = True
            break
    return [[it["kind"], it["lanes"], *[v for p in it["pts"] for v in p]] for it in items if not it["dead"]]


def plain(v):
    """whole-number floats as integers, so 300.0 is written 300"""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, list):
        return [plain(x) for x in v]
    if isinstance(v, dict):
        return {k: plain(x) for k, x in v.items()}
    return v


def main() -> None:
    sys.stdout.reconfigure(line_buffering=True)  # show progress as it happens, also when piped
    if len(sys.argv) < 2:
        sys.exit("usage: build_sites.py <osmDir> [out]")
    osm = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else HERE.parent / "macos" / "PixelShores" / "Data" / "sites.json"
    sites = {}
    for b in BEACHES:
        s = build(b, osm)
        if s:
            sites[b["id"]] = s
    text = json.dumps(plain(sites), ensure_ascii=False, separators=(",", ":")) + "\n"
    out.write_text(text)
    print("wrote", out, f"{len(text.encode()) / 1024:.0f} KB,", len(sites), "sites")


if __name__ == "__main__":
    main()
