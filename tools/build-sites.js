#!/usr/bin/env node
// Turn the OpenStreetMap downloads from fetch-osm.js into sites.js: one small map per beach,
// rotated so the ocean is at the top, as a class grid (sand, rock, lawn, parking ...) plus
// building footprints, pools, roads, footpaths and trees. Map data © OpenStreetMap contributors (ODbL).
// usage: node tools/build-sites.js <osmDir> [out=sites.js]
"use strict";
const fs = require("fs"), path = require("path");
const BEACHES = require("./beaches.json");
const dir = process.argv[2], outFile = process.argv[3] || path.join(__dirname, "..", "sites.js");
if (!dir) { console.error("usage: build-sites.js <osmDir> [out]"); process.exit(1); }

const CELL = 2;                       // metres per grid cell
const r1 = v => Math.round(v*2)/2;    // half-metre precision for vectors

function build(b){
  const file = path.join(dir, b.id + ".json");
  if (!fs.existsSync(file)) { console.log(b.id, "no data, skipped"); return null; }
  const els = JSON.parse(fs.readFileSync(file, "utf8")).elements;
  const kx = 111320*Math.cos(b.lat*Math.PI/180), ky = 110540;
  const en0 = (lat, lon) => [(lon - b.lon)*kx, (lat - b.lat)*ky];
  // centre on the mapped beach nearest the given point (the named one if there is one)
  let ce = 0, cn = 0, bestB = 1e18;
  for (const e of els){ const t = e.tags || {}; if (t.natural !== "beach" || !e.geometry) continue;
    const g = e.geometry.map(q => en0(q.lat, q.lon)), mx = g.reduce((a, q) => a + q[0], 0)/g.length, my = g.reduce((a, q) => a + q[1], 0)/g.length;
    const named = t.name && b.name && t.name.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase().includes(b.name.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase().slice(0, 5));
    const d = Math.hypot(mx, my) - (named ? 300 : 0);
    if (d < bestB && Math.hypot(mx, my) < 450){ bestB = d; ce = mx; cn = my; } }
  if (b.center === "given") ce = cn = 0;
  const en = (lat, lon) => { const q = en0(lat, lon); return [q[0] - ce, q[1] - cn]; };
  const ringsOf = e => {
    if (e.type === "way" && e.geometry) return [{ role: "outer", pts: e.geometry.map(g => en(g.lat, g.lon)) }];
    if (e.type === "relation" && e.members) return e.members.filter(m => m.geometry).map(m => ({ role: m.role || "outer", pts: m.geometry.map(g => en(g.lat, g.lon)) }));
    return [];
  };

  // ---- which way is the sea? average the water-side normal of the coastline near the centre ----
  const coast = [];
  for (const e of els) if (e.tags && e.tags.natural === "coastline" && e.geometry){ const p = e.geometry.map(g => en(g.lat, g.lon)); for (let k=0;k<p.length-1;k++) coast.push([p[k], p[k+1]]); }
  if (!coast.length) { console.log(b.id, "no coastline in data, skipped"); return null; }
  let ax = 0, ay = 0;
  for (const [a, c] of coast){
    const mx = (a[0]+c[0])/2, my = (a[1]+c[1])/2, d = Math.hypot(mx, my), L = Math.hypot(c[0]-a[0], c[1]-a[1]);
    const w = L*Math.exp(-(d*d)/(2*180*180));
    ax += (c[1]-a[1])/L*w; ay += -(c[0]-a[0])/L*w;    // right of travel = water (land is on the left of OSM coastlines)
  }
  const theta = b.seaBearing != null ? (90 - b.seaBearing)*Math.PI/180 : Math.atan2(ay, ax);
  const phi = Math.PI/2 - theta, cp = Math.cos(phi), sp = Math.sin(phi);
  const FW = b.frame || 600, FH = FW;   // frame in metres
  const rot = ([e, n]) => { const e2 = e*cp - n*sp, n2 = e*sp + n*cp; return [e2, -n2]; };   // screen: x right, y down, sea up

  // put the shoreline at the centre column 45% of the way down
  const coastR = coast.map(([a, c]) => [rot(a), rot(c)]);
  let shoreY0 = 0, best = 1e9;
  for (const [a, c] of coastR){ if ((a[0] <= 0) !== (c[0] <= 0)){ const t = -a[0]/(c[0]-a[0]), y = a[1] + (c[1]-a[1])*t; if (Math.abs(y) < best) { best = Math.abs(y); shoreY0 = y; } } }
  const ox = -FW/2 + (b.shiftX || 0), oy = shoreY0 - FH*0.45 + (b.shiftY || 0);
  const tf = p => { const q = rot(p); return [q[0] - ox, q[1] - oy]; };
  const coastF = coastR.map(([a, c]) => [[a[0]-ox, a[1]-oy], [c[0]-ox, c[1]-oy]]);

  const cols = Math.ceil(FW/CELL), rows = Math.ceil(FH/CELL);
  const G = new Array(cols*rows);
  // land or water: side of the nearest coastline segment
  const bins = new Map(), BS = 40;
  coastF.forEach((s, k) => { const x0 = Math.floor(Math.min(s[0][0], s[1][0])/BS), x1 = Math.floor(Math.max(s[0][0], s[1][0])/BS), y0 = Math.floor(Math.min(s[0][1], s[1][1])/BS), y1 = Math.floor(Math.max(s[0][1], s[1][1])/BS);
    for (let bx=x0;bx<=x1;bx++) for (let by=y0;by<=y1;by++){ const key = bx+","+by; if (!bins.has(key)) bins.set(key, []); bins.get(key).push(k); } });
  // distance to a segment, and which side of it the point is on; at a shared corner the segment the point is most square to decides
  const segDist = (px, py, s) => { const [a, c] = s, dx = c[0]-a[0], dy = c[1]-a[1], L2 = dx*dx+dy*dy || 1; let t = ((px-a[0])*dx + (py-a[1])*dy)/L2; t = Math.max(0, Math.min(1, t)); const qx = a[0]+dx*t - px, qy = a[1]+dy*t - py; const cr = dx*(py-a[1]) - dy*(px-a[0]); return [qx*qx+qy*qy, cr, Math.abs(cr)/Math.sqrt(L2)]; };
  for (let r=0;r<rows;r++) for (let c=0;c<cols;c++){
    const px = (c+0.5)*CELL, py = (r+0.5)*CELL;
    let bestD = 1e18, side = 0, bestQ = -1;
    const consider = k => { const [d, cr, q] = segDist(px, py, coastF[k]); if (d < bestD - 1e-6 || (d < bestD + 1e-6 && q > bestQ)) { bestD = Math.min(d, bestD); side = cr; bestQ = q; } };
    for (let rad=0; rad<12 && bestD === 1e18; rad++){
      const bx0 = Math.floor(px/BS), by0 = Math.floor(py/BS);
      for (let bx=bx0-rad; bx<=bx0+rad; bx++) for (let by=by0-rad; by<=by0+rad; by++){
        if (Math.max(Math.abs(bx-bx0), Math.abs(by-by0)) !== rad) continue;
        for (const k of bins.get(bx+","+by) || []) consider(k);
      }
      if (bestD !== 1e18) for (let bx=bx0-rad-1; bx<=bx0+rad+1; bx++) for (let by=by0-rad-1; by<=by0+rad+1; by++) for (const k of bins.get(bx+","+by) || []) consider(k);
    }
    // screen y is flipped relative to the map, so land (left of travel on the map) has a negative cross product here
    G[r*cols+c] = side < 0 ? "d" : "~";
  }

  // ---- areas ----
  const inPoly = (px, py, pts) => { let ins = false; for (let i=0, j=pts.length-1; i<pts.length; j=i++){ const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > py) !== (yj > py) && px < (xj-xi)*(py-yi)/(yj-yi) + xi) ins = !ins; } return ins; };
  const inArea = (px, py, rings) => { let ins = false; for (const r of rings) if (r.pts.length > 2 && inPoly(px, py, r.pts)) ins = r.role === "inner" ? false : true; return ins; };
  function paint(rings, ch, only){
    rings = rings.map(r => ({ role: r.role, pts: r.pts.map(tf) }));
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of rings) for (const [x, y] of r.pts){ x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const c0 = Math.max(0, Math.floor(x0/CELL)), c1 = Math.min(cols-1, Math.ceil(x1/CELL)), rr0 = Math.max(0, Math.floor(y0/CELL)), rr1 = Math.min(rows-1, Math.ceil(y1/CELL));
    for (let r=rr0;r<=rr1;r++) for (let c=c0;c<=c1;c++){ const i = r*cols+c; if (only && !only.includes(G[i])) continue; if (inArea((c+0.5)*CELL, (r+0.5)*CELL, rings)) G[i] = ch; }
  }
  const isArea = e => e.type === "relation" || (e.geometry && e.geometry.length > 3 && e.geometry[0].lat === e.geometry[e.geometry.length-1].lat && e.geometry[0].lon === e.geometry[e.geometry.length-1].lon);
  const LAND = ["d","g","v","P","p","s","r"];
  const passes = [
    [t => /^(residential|commercial|retail)$/.test(t.landuse), "d", LAND],
    [t => t.leisure === "park", b.parkAs || "g", LAND],
    [t => /^(grass|recreation_ground|village_green|meadow|cemetery)$/.test(t.landuse) || /^(garden|golf_course|pitch|playground|dog_park)$/.test(t.leisure), "g", LAND],
    [t => /^(scrub|wood|grassland|heath|wetland)$/.test(t.natural) || /^(forest|orchard)$/.test(t.landuse), "v", LAND],
    [t => t.amenity === "parking" && t.parking !== "underground" && t.parking !== "multi-storey", "P", LAND],
    [t => (t.highway === "pedestrian" && t.area === "yes") || t.place === "square" || t.amenity === "marketplace", "p", LAND],
    [t => /^(beach|sand)$/.test(t.natural), "s", null],
    [t => /^(bare_rock|rock|scree|shingle)$/.test(t.natural), "r", null],
    [t => t.natural === "water" && t.water !== "pond" || t.natural === "water", "w", LAND],
    [t => t.natural === "reef", "f", ["~"]],
  ];
  for (const [test, ch, only] of passes) for (const e of els){ const t = e.tags; if (!t || !isArea(e) || !test(t) || t.building) continue; paint(ringsOf(e), ch, only); }
  // beaches mapped below the coastline: only let sand claim water right next to land
  // cliffs (lines) become rock
  for (const e of els){ const t = e.tags; if (!t || t.natural !== "cliff" || !e.geometry) continue; const p = e.geometry.map(g => tf(en(g.lat, g.lon)));
    for (let k=0;k<p.length-1;k++){ const L = Math.hypot(p[k+1][0]-p[k][0], p[k+1][1]-p[k][1]); for (let s=0;s<=L;s+=1){ const x = p[k][0] + (p[k+1][0]-p[k][0])*s/L, y = p[k][1] + (p[k+1][1]-p[k][1])*s/L;
      for (let dy=-3;dy<=3;dy+=1) for (let dx=-3;dx<=3;dx+=1){ const c = Math.floor((x+dx)/CELL), r = Math.floor((y+dy)/CELL); if (c>=0 && r>=0 && c<cols && r<rows && G[r*cols+c] !== "~") G[r*cols+c] = "r"; } } } }

  // ---- vectors, clipped to the frame ----
  const inFrame = (pts, m=30) => pts.some(([x, y]) => x > -m && y > -m && x < FW+m && y < FH+m);
  const flat = pts => pts.flatMap(([x, y]) => [r1(x), r1(y)]);
  const bldg = [], pools = [], roads = [], paths = [], trees = [], poi = [];
  const lv = t => { const L = parseFloat(t["building:levels"]); if (L > 0) return Math.min(40, Math.round(L)); const h = parseFloat(t.height); if (h > 0) return Math.max(1, Math.round(h/3.2)); return 0; };
  for (const e of els){
    const t = e.tags || {};
    if (t.building && (e.type === "way" || e.type === "relation")){
      const outer = ringsOf(e).filter(r => r.role !== "inner").map(r => r.pts.map(tf)).filter(p => p.length > 3 && inFrame(p));
      for (const p of outer){
        let A = 0; for (let i=0, j=p.length-1; i<p.length; j=i++) A += (p[j][0]+p[i][0])*(p[j][1]-p[i][1]); A = Math.abs(A/2);
        let kind = t.building, L = lv(t);
        if (kind === "yes") kind = A > 1500 ? "commercial" : "house";
        if (/^(detached|residential|semidetached_house|bungalow|cabin|hut|terrace)$/.test(kind)) kind = "house";
        if (/^(hotel|apartments|dormitory|condominium)$/.test(kind)) kind = "tower";
        if (/^(retail|commercial|office|supermarket|kiosk|church|civic|public|school)$/.test(kind)) kind = kind === "church" ? "church" : "shop";
        if (/^(roof|pavilion|carport|shelter|toilets|service|shed|garage|garages)$/.test(kind)) kind = kind === "toilets" ? "shed" : kind === "roof" || kind === "pavilion" || kind === "shelter" || kind === "carport" ? "roof" : "shed";
        if (!/^(house|tower|shop|church|roof|shed)$/.test(kind)) kind = A > 1200 ? "shop" : "house";
        if (!L) L = kind === "tower" ? (A > 1500 ? 10 : 5) : kind === "shop" ? 2 : 1;
        bldg.push([kind, L, ...flat(p)]);
      }
      continue;
    }
    if (t.leisure === "swimming_pool" && e.geometry && t.indoor !== "yes"){ const p = e.geometry.map(g => tf(en(g.lat, g.lon))); if (inFrame(p)) pools.push(flat(p)); continue; }
    if (t.highway && e.type === "way" && e.geometry && t.area !== "yes"){
      const p = e.geometry.map(g => tf(en(g.lat, g.lon))); if (!inFrame(p, 60)) continue;
      const hw = t.highway;
      if (/^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(hw)) roads.push([t.oneway === "yes" ? "major1" : "major", parseInt(t.lanes) || (t.oneway === "yes" ? 2 : 2), ...flat(p)]);
      else if (/^(residential|unclassified|living_street)$/.test(hw)) roads.push(["minor", 2, ...flat(p)]);
      else if (hw === "service" && t.service !== "parking_aisle" && t.access !== "private") roads.push(["service", 1, ...flat(p)]);
      else if (hw === "service") roads.push(["aisle", 1, ...flat(p)]);
      else if (/^(footway|path|pedestrian|cycleway|steps|track)$/.test(hw) && t.tunnel !== "yes") paths.push([hw === "track" ? "track" : "foot", ...flat(p)]);
    }
    if (t.natural === "tree" && e.type === "node"){ const [x, y] = tf(en(e.lat, e.lon)); if (x > 0 && y > 0 && x < FW && y < FH) trees.push(r1(x), r1(y)); }
    if (e.type === "node" && (t.amenity || t.shop || t.tourism || t.emergency)){
      const [x, y] = tf(en(e.lat, e.lon)); if (!(x > 0 && y > 0 && x < FW && y < FH)) continue;
      const k = t.emergency === "lifeguard" || t.amenity === "lifeguard" ? "lifeguard" : /^(restaurant|cafe|fast_food|ice_cream|bar|food_court)$/.test(t.amenity) ? "food" : t.amenity === "toilets" || t.amenity === "shower" ? "toilets" : t.shop ? "shop" : null;
      if (k) poi.push([k, r1(x), r1(y)]);
    }
  }

  // ---- join road pieces that meet end to end into long chains, so traffic can drive through ----
  const mergeRoads = list => {
    const key = (x, y) => x + "," + y, items = list.map(r => ({ kind: r[0], lanes: r[1], pts: (() => { const q = []; for (let k=2;k<r.length;k+=2) q.push([r[k], r[k+1]]); return q; })(), dead: false }));
    const ang = (a, b) => Math.atan2(b[1]-a[1], b[0]-a[0]);
    let changed = true;
    while (changed){ changed = false;
      const ends = new Map();
      items.forEach((it, k) => { if (it.dead) return; for (const e of [0, 1]){ const p = e ? it.pts[it.pts.length-1] : it.pts[0], kk = key(p[0], p[1]); if (!ends.has(kk)) ends.set(kk, []); ends.get(kk).push([k, e]); } });
      for (const [kk, arr] of ends){ if (arr.length < 2) continue;
        // at a junction, join the two pieces of the same road that line up best
        let best = null;
        for (let p1=0;p1<arr.length;p1++) for (let p2=0;p2<arr.length;p2++){ if (p1 === p2) continue; const [i, ei] = arr[p1], [j, ej] = arr[p2]; if (i === j) continue;
          const A = items[i], Bq = items[j]; if (A.dead || Bq.dead || A.kind !== Bq.kind) continue;
          const one = A.kind === "major1"; if (one && !(ei === 1 && ej === 0)) continue;   // one-way: A runs into B
          let a = A.pts.slice(), b = Bq.pts.slice(); if (ei === 0) a.reverse(); if (ej === 1) b.reverse();
          if (a.length < 2 || b.length < 2) continue;
          let d = Math.abs(ang(a[a.length-2], a[a.length-1]) - ang(b[0], b[1])); if (d > Math.PI) d = 2*Math.PI - d;
          if (d < 0.8 && (!best || d < best.d)) best = { d, A, Bq, a, b }; }
        if (!best) continue;
        const { A, Bq, a, b } = best;
        A.pts = a.concat(b.slice(1)); A.lanes = Math.max(A.lanes, Bq.lanes); Bq.dead = true; changed = true; break; }
    }
    return items.filter(it => !it.dead).map(it => [it.kind, it.lanes, ...it.pts.flat()]);
  };
  const roadsM = mergeRoads(roads);
  roads.length = 0; roads.push(...roadsM);

  // ---- encode the grid as run-length rows ----
  const grid = [];
  for (let r=0;r<rows;r++){ let s = "", c = 0; while (c < cols){ const ch = G[r*cols+c]; let n = 1; while (c+n < cols && G[r*cols+c+n] === ch) n++; s += (n > 1 ? n : "") + ch; c += n; } grid.push(s); }
  const counts = {}; for (const ch of G) counts[ch] = (counts[ch]||0) + 1;
  console.log(b.id.padEnd(13), "sea bearing", Math.round((90 - theta*180/Math.PI + 360) % 360) + "°", "| cells", JSON.stringify(counts), "| bldg", bldg.length, "pools", pools.length, "roads", roads.length, "paths", paths.length, "trees", trees.length/2, "poi", poi.length);
  return { name: b.name, island: b.island, lat: b.lat, lon: b.lon, w: FW, h: FH, cell: CELL, grid, bldg, pools, roads, paths, trees, poi };
}

const sites = {};
for (const b of BEACHES){ const s = build(b); if (s) sites[b.id] = s; }
const js = `"use strict";
// Real beach layouts for Pixel Shores, generated by tools/build-sites.js. Do not edit by hand.
// Map data © OpenStreetMap contributors, available under the Open Database License (openstreetmap.org/copyright).
// Each site: a ${CELL} m class grid with the ocean at the top (~ sea, f reef, s sand, r rock, v scrub, g lawn/park,
// d other land, P parking, p paved, w fresh water), plus buildings [kind, levels, x,y ...], pools, roads, paths, trees and points (metres).
(function(){
const SITES = ${JSON.stringify(sites)};
if (typeof window !== "undefined") window.PixelShoresSites = SITES;
if (typeof module !== "undefined") module.exports = SITES;
})();
`;
fs.writeFileSync(outFile, js);
console.log("wrote", outFile, (js.length/1024).toFixed(0) + " KB,", Object.keys(sites).length, "sites");
