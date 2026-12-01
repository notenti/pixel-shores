#!/usr/bin/env node
"use strict";
// Render a live scene through a whole day into an MP4 (needs ffmpeg on PATH).
//
//   node timelapse.js --coast cornwall --seed 12 --minutes 60 --out day.mp4
//
// --minutes is the video length of one simulated day, in seconds of video at 30 fps... kept simple:
// --frames sets how many frames cover 24 hours (default 720 = 24 s at 30 fps).

const { spawn } = require("child_process");
const E = require("./engine.js");
const L = require("./live.js");

const a = { coast: "auto", seed: 108, w: 480, h: 300, scale: 3, frames: 720, fps: 30, out: "day.mp4", weather: "auto", date: null, start: 0 };
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i], v = process.argv[i + 1];
  if (k === "--coast") { a.coast = v; i++; } else if (k === "--seed") { a.seed = +v; i++; }
  else if (k === "--size") { [a.w, a.h] = v.split("x").map(Number); i++; } else if (k === "--scale") { a.scale = +v; i++; }
  else if (k === "--frames") { a.frames = +v; i++; } else if (k === "--fps") { a.fps = +v; i++; }
  else if (k === "--out") { a.out = v; i++; } else if (k === "--weather") { a.weather = v; i++; }
  else if (k === "--date") { a.date = v; i++; } else if (k === "--start") { a.start = +v; i++; }
  else { console.error(`Unknown option ${k}`); process.exit(1); }
}
const live = L.createLive(E, { seed: a.seed, biome: a.coast, W: a.w, H: a.h, weather: a.weather, sync: true });
const day = a.date ? new Date(a.date + "T00:00:00") : new Date(new Date().toDateString());
const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${a.w}x${a.h}`, "-r", String(a.fps), "-i", "-",
  "-vf", `scale=iw*${a.scale}:ih*${a.scale}:flags=neighbor`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "medium", a.out], { stdio: ["pipe", "inherit", "inherit"] });
const px = new Uint32Array(a.w * a.h);
let info, t0 = Date.now();
(async () => {
  for (let f = 0; f < a.frames; f++) {
    const hour = (a.start + f * 24 / a.frames) % 24;
    const date = new Date(day.getTime() + hour * 3.6e6);
    info = live.frame(date, f / a.fps * 2, px, hour);
    const ok = ff.stdin.write(Buffer.from(px.buffer));
    if (!ok) await new Promise(r => ff.stdin.once("drain", r));
    if (f % 120 === 0) process.stdout.write(`  ${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.round(hour % 1 * 60)).padStart(2, "0")}  ${info.from}→${info.to}  ${info.weather}\n`);
  }
  ff.stdin.end();
  ff.on("close", code => console.log(code === 0 ? `${a.out}  (${info.biomeName}, ${info.weather}, ${((Date.now() - t0) / 1000).toFixed(1)} s)` : `ffmpeg failed (${code})`));
})();
