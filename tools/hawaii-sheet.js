#!/usr/bin/env node
// Contact sheet of the real Hawaiian beaches: node tools/hawaii-sheet.js [out=docs/hawaii.png]
"use strict";
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const E = require("../engine.js");
const out = process.argv[2] || path.join(__dirname, "..", "docs", "hawaii.png");
const ids = E.BIOME_KEYS.filter(k => E.BIOMES[k].site), TW = 480, TH = 300, COLS = 3, GAP = 6, SC = 2;
const tods = ["midday", "golden", "morning", "midday", "golden", "midday", "morning", "golden", "midday", "golden", "midday", "morning", "golden"];
const rows = Math.ceil(ids.length/COLS), W = COLS*TW + (COLS+1)*GAP, H = rows*TH + (rows+1)*GAP, img = new Uint8Array(W*H*4).fill(255);
ids.forEach((id, k) => {
  const sc = E.makeScene(7, TW, TH, { biome: id, tod: tods[k % tods.length], weather: "clear" }), px = new Uint32Array(TW*TH);
  sc.draw(4, px, true);
  const ox = GAP + (k % COLS)*(TW + GAP), oy = GAP + Math.floor(k/COLS)*(TH + GAP);
  for (let y=0;y<TH;y++) for (let x=0;x<TW;x++){ const v = px[y*TW+x], i = ((oy+y)*W + ox + x)*4; img[i] = v & 255; img[i+1] = v >> 8 & 255; img[i+2] = v >> 16 & 255; img[i+3] = 255; }
});
for (let i=0;i<W*H*4;i+=4) if (img[i+3] !== 255) img[i+3] = 255;
// scale up and encode
const W2 = W*SC, H2 = H*SC, raw = Buffer.alloc((W2*4+1)*H2);
for (let y=0;y<H2;y++){ raw[y*(W2*4+1)] = 0; for (let x=0;x<W2;x++){ const s = ((y/SC|0)*W + (x/SC|0))*4, d = y*(W2*4+1) + 1 + x*4; raw[d] = img[s]; raw[d+1] = img[s+1]; raw[d+2] = img[s+2]; raw[d+3] = 255; } }
const crcT = []; for (let n=0;n<256;n++){ let c = n; for (let k=0;k<8;k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = b => { let c = ~0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const hd = Buffer.alloc(13); hd.writeUInt32BE(W2, 0); hd.writeUInt32BE(H2, 4); hd[8] = 8; hd[9] = 6;
fs.writeFileSync(out, Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk("IHDR", hd), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]));
console.log(out, ids.join(", "));
