#!/usr/bin/env node
// Download the OpenStreetMap features around each Hawaiian beach in tools/beaches.json
// (coastline, sand, roads, buildings, parks, parking, reef) into an output folder.
// OSM data is © OpenStreetMap contributors, available under the ODbL.
// usage: node tools/fetch-osm.js <outDir> [beachId ...]
"use strict";
const fs = require("fs"), path = require("path");
const BEACHES = require("./beaches.json");
const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const out = process.argv[2]; if (!out) { console.error("usage: fetch-osm.js <outDir> [id ...]"); process.exit(1); }
const only = process.argv.slice(3);
fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function query(b){
  const r = Math.round(b.radius || 700), a = `(around:${r},${b.lat},${b.lon})`;
  return `[out:json][timeout:90];(
    way["natural"]${a}; way["highway"]${a}; way["building"]${a}; way["leisure"]${a}; way["landuse"]${a};
    way["amenity"]${a}; way["man_made"]${a}; way["waterway"]${a}; way["tourism"]${a}; way["shop"]${a};
    relation["natural"]${a}; relation["building"]${a}; relation["leisure"]${a}; relation["landuse"]${a};
    node["amenity"]${a}; node["shop"]${a}; node["tourism"]${a}; node["natural"="tree"]${a}; node["leisure"]${a};
  ); out geom;`;
}

async function fetchOne(b){
  const file = path.join(out, b.id + ".json");
  if (fs.existsSync(file)) { console.log(b.id, "cached"); return; }
  let wait = 5000;
  for (let attempt = 0; attempt < 10; attempt++){
    const ep = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(ep, { method: "POST", headers: { "User-Agent": "pixel-shores-site-builder/1.0", "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(query(b)), signal: AbortSignal.timeout(120000) });
      const txt = await res.text();
      if (res.ok && txt.startsWith("{")){ const j = JSON.parse(txt); fs.writeFileSync(file, txt); console.log(b.id, "ok", j.elements.length, "elements via", new URL(ep).host); return; }
      console.log(b.id, "attempt", attempt, new URL(ep).host, res.status);
    } catch (e){ console.log(b.id, "attempt", attempt, new URL(ep).host, e.name); }
    await sleep(wait); wait = Math.min(wait*2, 60000);
  }
  console.log(b.id, "FAILED");
}

(async () => { for (const b of BEACHES) if (!only.length || only.includes(b.id)) { await fetchOne(b); await sleep(2000); } })();
