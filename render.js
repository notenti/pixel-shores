#!/usr/bin/env node
"use strict";
// Pixel Shores renderer: writes wallpapers at exact Mac display resolutions.
//
//   node render.js --display mbp16 --coast maui --time golden --seed 1
//   node render.js --display studio --time all --seed 42          # five times of day
//   node render.js --display mbp14 --count 12 --sheet             # 12 random places + contact sheet
//
// Art is drawn on a grid of (screen / scale) pixels, enlarged by a whole number and
// centre-cropped to the exact panel size, so macOS shows it 1:1 with no resampling.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const E = require("./engine.js");

const DISPLAYS = {
  mba13:  { w: 2560, h: 1664, name: "MacBook Air 13\"" },
  mba15:  { w: 2880, h: 1864, name: "MacBook Air 15\"" },
  mbp14:  { w: 3024, h: 1964, name: "MacBook Pro 14\"" },
  mbp16:  { w: 3456, h: 2234, name: "MacBook Pro 16\"" },
  imac:   { w: 4480, h: 2520, name: "iMac 24\"" },
  studio: { w: 5120, h: 2880, name: "Studio Display" },
  xdr:    { w: 6016, h: 3384, name: "Pro Display XDR" },
  "4k":   { w: 3840, h: 2160, name: "4K UHD" },
};

function parseArgs(argv){
  const a = { display: "mbp16", scale: 4, coast: "auto", time: "midday", weather: "clear", seed: null, count: 1, out: "out", sheet: false, whales: true, heic: false };
  for (let i=2;i<argv.length;i++){
    const k = argv[i], v = argv[i+1];
    if (k === "--display") { a.display = v; i++; }
    else if (k === "--size") { const [w,h] = v.split("x").map(Number); a.size = { w, h, name: v }; i++; }
    else if (k === "--scale") { a.scale = Math.max(1, parseInt(v,10)); i++; }
    else if (k === "--coast") { a.coast = v; i++; }
    else if (k === "--time") { a.time = v; i++; }
    else if (k === "--weather") { a.weather = v; i++; }
    else if (k === "--seed") { a.seed = parseInt(v,10); i++; }
    else if (k === "--count") { a.count = parseInt(v,10); i++; }
    else if (k === "--out") { a.out = v; i++; }
    else if (k === "--sheet") a.sheet = true;
    else if (k === "--dynamic") { a.heic = true; a.time = "all"; }
    else if (k === "--no-whales") a.whales = false;
    else if (k === "--list") { list(); process.exit(0); }
    else if (k === "--help" || k === "-h") { help(); process.exit(0); }
    else { console.error(`Unknown option ${k}. Try --help.`); process.exit(1); }
  }
  return a;
}
function help(){
  console.log(`Pixel Shores renderer

  --display <id>   ${Object.keys(DISPLAYS).join(", ")} (default mbp16)
  --size WxH       any exact resolution instead of a preset
  --scale <n>      screen pixels per art pixel (default 4; 3 = finer, 6 = chunkier)
  --coast <id>     auto or one of: ${E.BIOME_KEYS.join(", ")}
  --time <id>      ${E.TOD_KEYS.join(", ")}, or all
  --weather <id>   ${E.WEATHER_KEYS.join(", ")}, or auto (picks what suits the coast; default clear)
  --seed <n>       place seed (default random)
  --count <n>      render n places with consecutive random seeds
  --sheet          also write a contact sheet of everything rendered
  --dynamic        render all five times and pack a macOS dynamic wallpaper (.heic, needs: pip install pillow-heif)
  --no-whales      leave whales out
  --out <dir>      output folder (default ./out)
  --list           list displays and coasts`);
}
function list(){
  console.log("Displays:"); for (const [k,d] of Object.entries(DISPLAYS)) console.log(`  ${k.padEnd(7)} ${d.w}×${d.h}  ${d.name}`);
  console.log("Weather:"); for (const k of E.WEATHER_KEYS) console.log(`  ${k.padEnd(9)} ${E.WEATHER[k].name}`);
  console.log("Coasts:"); for (const k of E.BIOME_KEYS) console.log(`  ${k.padEnd(11)} ${E.BIOMES[k].name} · ${E.BIOMES[k].place}`);
}

// ---------- PNG (RGB, no dependencies) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n=0;n<256;n++){ let c=n; for (let k=0;k<8;k++) c = c&1 ? 0xEDB88320^(c>>>1) : c>>>1; t[n]=c>>>0; } return t; })();
function crc32(buf){ let c = 0xFFFFFFFF; for (let i=0;i<buf.length;i++) c = CRC[(c^buf[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }
function chunk(type, data){
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// pixels: Uint32Array (ABGR little-endian, as the engine writes), gw×gh grid; output ow×oh at integer scale k with crop offset
function encodeScaledPNG(pixels, gw, gh, k, ow, oh, ox, oy){
  const stride = ow*3 + 1, raw = Buffer.alloc(stride*oh);
  let prevSrc = -1, rowStart = 0;
  for (let y=0;y<oh;y++){
    const sy = Math.floor((y + oy)/k), o = y*stride;
    raw[o] = 0;
    if (sy === prevSrc){ raw.copy(raw, o+1, rowStart+1, rowStart+stride); continue; }
    prevSrc = sy; rowStart = o;
    for (let x=0;x<ow;x++){ const v = pixels[sy*gw + Math.floor((x + ox)/k)], p = o + 1 + x*3; raw[p] = v & 255; raw[p+1] = (v>>8) & 255; raw[p+2] = (v>>16) & 255; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(ow,0); ihdr.writeUInt32BE(oh,4); ihdr[8]=8; ihdr[9]=2; ihdr[10]=0; ihdr[11]=0; ihdr[12]=0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- render ----------
const STILL_T = 7.3;
function renderGrid(seed, gw, gh, coast, tod, whales, weather){
  const sc = E.makeScene(seed, gw, gh, { biome: coast, tod, whales, weather });
  const px = new Uint32Array(gw*gh);
  sc.draw(STILL_T, px, true);
  return { sc, px };
}
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

function main(){
  const a = parseArgs(process.argv);
  const D = a.size || DISPLAYS[a.display];
  if (!D) { console.error(`Unknown display "${a.display}". Use --list.`); process.exit(1); }
  if (a.coast !== "auto" && !E.BIOMES[a.coast]) { console.error(`Unknown coast "${a.coast}". Use --list.`); process.exit(1); }
  const times = a.time === "all" ? E.TOD_KEYS : [a.time];
  for (const t of times) if (!E.TODS[t]) { console.error(`Unknown time "${t}".`); process.exit(1); }
  if (a.weather !== "auto" && !E.WEATHER[a.weather]) { console.error(`Unknown weather "${a.weather}". Use --list.`); process.exit(1); }
  const k = a.scale, gw = Math.ceil(D.w/k), gh = Math.ceil(D.h/k);
  const ox = Math.floor((gw*k - D.w)/2), oy = Math.floor((gh*k - D.h)/2);
  fs.mkdirSync(a.out, { recursive: true });
  const seed0 = a.seed ?? Math.floor(Math.random()*1e6);
  console.log(`${D.name}: ${D.w}×${D.h}, art grid ${gw}×${gh} at ${k}×`);
  const sheet = [];
  for (let n=0;n<a.count;n++){
    const seed = seed0 + n*7919;
    for (let ti=0; ti<times.length; ti++){
      const tod = times[ti], t0 = Date.now();
      const { sc, px } = renderGrid(seed, gw, gh, a.coast, tod, a.whales, a.weather);
      const png = encodeScaledPNG(px, gw, gh, k, D.w, D.h, ox, oy);
      const prefix = times.length > 1 ? `${ti+1}-` : "";
      const dir = times.length > 1 ? path.join(a.out, `${slug(sc.biomeName)}-${seed}${sc.weather !== "clear" ? "-" + sc.weather : ""}-${D.w}x${D.h}`) : a.out;
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, times.length > 1 ? `${prefix}${tod}.png` : `${slug(sc.biomeName)}-${seed}-${tod}${sc.weather !== "clear" ? "-" + sc.weather : ""}-${D.w}x${D.h}.png`);
      fs.writeFileSync(file, png);
      console.log(`  ${file}  (${sc.biomeName}, ${sc.todName}, ${sc.weatherName}, ${(png.length/1e6).toFixed(1)} MB, ${Date.now()-t0} ms)`);
      if (a.sheet) sheet.push({ px, label: `${sc.biomeName} ${seed} ${tod}` });
      if (a.heic && ti === times.length-1){
        const r = require("child_process").spawnSync("python3", [path.join(__dirname, "make_dynamic.py"), dir], { encoding: "utf8" });
        process.stdout.write(r.status === 0 ? `  ${r.stdout}` : `  Couldn't build the .heic: ${(r.stderr || "").trim().split("\n").pop()}\n`);
      }
    }
  }
  if (a.sheet && sheet.length){
    const cols = Math.min(4, sheet.length), rows = Math.ceil(sheet.length/cols), tw = Math.floor(gw/2), th = Math.floor(gh/2), pad = 4;
    const SW = cols*(tw+pad)+pad, SH = rows*(th+pad)+pad, out = new Uint32Array(SW*SH).fill(0xff1a1514);
    sheet.forEach((s, i) => { const cx = pad + (i%cols)*(tw+pad), cy = pad + Math.floor(i/cols)*(th+pad);
      for (let y=0;y<th;y++) for (let x=0;x<tw;x++) out[(cy+y)*SW + cx+x] = s.px[(y*2)*gw + x*2]; });
    const file = path.join(a.out, `sheet-${seed0}.png`);
    fs.writeFileSync(file, encodeScaledPNG(out, SW, SH, 1, SW, SH, 0, 0));
    console.log(`  ${file}  (contact sheet)`);
  }
}
main();
