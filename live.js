"use strict";
// Pixel Shores live controller: turns a clock time into a living scene.
//
// It blends the five pre-lit times of day as the hours pass and drives the daily rhythm:
// the crowd on the beach, dawn-patrol surfers, evening walkers, fishing boats that leave at
// dawn and come back in the afternoon, the tide, an afternoon sea breeze, lights at dusk,
// and a weather plan for each day (morning fog that burns off, afternoon cloud, showers, storms).
//
// Works in the browser (window.PixelShoresLive) and in Node (require("./live.js")).

(function (root) {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const bump = (h, c, w) => Math.exp(-(((h - c) / w) ** 2));
  function hash(a, b) { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

  // ---------- weather plans: how one day's weather unfolds hour by hour ----------
  // each returns { fog, clouds, rain, grey, dark, wind, crowd } for hour h
  const PLANS = {
    clear:    { name: "Clear", at: () => ({ fog: 0, clouds: 0, rain: 0, grey: 0, dark: 1, wind: 0, crowd: 1 }) },
    clouds:   { name: "Afternoon clouds", at: h => ({ fog: 0, clouds: 0.25 + 0.75 * smooth(10, 14, h) * (1 - 0.5 * smooth(18, 21, h)), rain: 0, grey: 0.08 * smooth(12, 15, h), dark: 1, wind: 0.1, crowd: 1 }) },
    marine:   { name: "Morning fog", at: h => { const f = Math.max(0.8 * (1 - smooth(8, 11.5, h)), 0.35 * smooth(20, 23, h)); return { fog: f, clouds: 0, rain: 0, grey: 0.15 * f, dark: 1 - 0.05 * f, wind: 0, crowd: 1 - 0.6 * f }; } },
    overcast: { name: "Overcast", at: () => ({ fog: 0, clouds: 0, rain: 0, grey: 0.32, dark: 0.88, wind: 0.15, crowd: 0.6 }) },
    showers:  { name: "Passing showers", bursts: true, at: (h, plan) => {
      let r = 0; for (const [c, w] of plan.bursts) r = Math.max(r, smooth(c - w, c - w * 0.5, h) * (1 - smooth(c + w * 0.5, c + w, h)));
      return { fog: 0, clouds: 0.6, rain: r, grey: 0.18 + 0.2 * r, dark: 0.94 - 0.16 * r, wind: 0.3 + 0.3 * r, crowd: 0.7 - 0.55 * r }; } },
    storm:    { name: "Afternoon storm", at: h => { const s = smooth(13, 15, h) * (1 - smooth(18.5, 20.5, h)); return { fog: 0, clouds: 0.8 * (1 - s), rain: 2.2 * s, grey: 0.15 + 0.33 * s, dark: 0.94 - 0.34 * s, wind: 0.4 + 0.6 * s, crowd: 0.9 - 0.88 * s }; } },
  };
  const WX_TO_PLAN = { clear: "clear", clouds: "clouds", overcast: "overcast", fog: "marine", rain: "showers", storm: "storm", snow: "overcast" };

  // latitude of each coast, so daylight follows the real season there
  const LAT = { maui: 20.9, riviera: 44.3, caribbean: 12.2, maldives: 4.2, krabi: 8.0, oregon: 45.9, sydney: -33.9, seychelles: -4.6,
    cape: -34.2, baja: 24.1, cyclades: 36.9, iceland: 63.4, antarctic: -64.8, costarica: 9.6, cornwall: 50.2, skeleton: -20.0,
    waikiki: 21.3, hanauma: 21.3, lanikai: 21.4, makapuu: 21.3, waimea: 21.6, pipeline: 21.7, laniakea: 21.6, mokuleia: 21.6,
    kaanapali: 20.9, napili: 21.0, makena: 20.6, hookipa: 20.9, waianapanapa: 20.8 };
  // approximate sunrise and sunset (local clock hours) for a latitude and date; polar days are kept drawable
  function sunTimes(lat, date) {
    const doy = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 864e5);
    const decl = -23.44 * Math.cos(2 * Math.PI * (doy + 10) / 365) * Math.PI / 180, phi = lat * Math.PI / 180;
    const cosw = clamp(-Math.tan(phi) * Math.tan(decl), -1, 1), len = clamp(2 * Math.acos(cosw) * 180 / Math.PI / 15, 4.5, 20.5), noon = 12.6;
    return [Math.max(1.4, noon - len / 2), Math.min(22.6, noon + len / 2)];
  }
  // fireworks over the water: Friday and Saturday nights at nine, and New Year's midnight
  function fireworksOn(date, h) {
    const nye = (date.getMonth() === 11 && date.getDate() === 31 && h >= 23.9) || (date.getMonth() === 0 && date.getDate() === 1 && h < 0.3);
    const dow = date.getDay();
    return nye || ((dow === 5 || dow === 6) && h >= 21 && h < 21.3);
  }
  const FW = [[255, 90, 90], [255, 210, 90], [120, 220, 255], [190, 130, 255], [140, 255, 160], [255, 255, 255], [255, 150, 60]];
  function fireworks(out, W, H, shore, tAnim) {
    const add = (x, y, c, a) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x, v = out[i];
      const r = Math.min(255, (v & 255) + c[0] * a), g = Math.min(255, (v >> 8 & 255) + c[1] * a), b = Math.min(255, (v >> 16 & 255) + c[2] * a); out[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0; };
    const sc = H / 300, period = 1.1;
    for (let back = 0; back < 3; back++) {
      const slot = Math.floor(tAnim / period) - back, age = (tAnim / period - slot) / 2.6; if (age > 1) continue;
      for (let j = 0; j < 2; j++) {
        if (hash(slot, 50 + j) < 0.35 && j === 1) continue;
        const x = (0.08 + 0.84 * hash(slot, 60 + j)) * W, sy = shore[Math.max(0, Math.min(W - 1, Math.round(x)))], y = sy - H * (0.08 + 0.2 * hash(slot, 70 + j));
        const c = FW[Math.floor(hash(slot, 80 + j) * FW.length)], c2 = FW[Math.floor(hash(slot, 90 + j) * FW.length)], R = (20 + 18 * hash(slot, 100 + j)) * sc;
        const e = 1 - (1 - age) ** 3, fade = 1 - age ** 1.6, n = 40;
        if (age < 0.08) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) add(x + dx, y + dy, [255, 250, 230], 0.6 * (1 - age / 0.08));
        for (let k = 0; k < n; k++) {
          const a = k / n * Math.PI * 2 + hash(slot, k) * 0.2, rr = R * e * (0.85 + 0.3 * hash(k, slot + j));
          const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.9 + age * age * 4 * sc;
          add(px, py, k % 3 ? c : c2, fade); add(px + 1, py, k % 3 ? c : c2, fade * 0.7); add(px, py + 1, k % 3 ? c : c2, fade * 0.7);
          for (let s = 1; s <= 3; s++) add(px - Math.cos(a) * s * 1.6, py - Math.sin(a) * s * 1.6, c, fade * 0.5 / s);
          if (hash(k, Math.floor(tAnim * 12)) < 0.3) add(px, py, [255, 255, 255], fade * 0.6);
        }
        // soft coloured glow lighting the water around the burst
        const gr = Math.round(R * 1.5 * e);
        for (let dy = -gr; dy <= gr; dy += 1) for (let dx = -gr; dx <= gr; dx += 1) { const d = (dx * dx + dy * dy) / (gr * gr + 1); if (d > 1 || ((dx + dy) & 1)) continue; add(x + dx, y + dy, c, 0.16 * fade * (1 - d)); }
      }
    }
  }

  function dayKey(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
  function planFor(E, biome, dk, forced) {
    let key = forced && PLANS[forced] ? forced : null;
    if (!key) {
      const w = E.BIOMES[biome].wx || { clear: 5, clouds: 3, overcast: 1, fog: 0.8, rain: 0.6 };
      const keys = Object.keys(w), tot = keys.reduce((a, k) => a + w[k], 0);
      let r = hash(dk, 404) * tot; key = "clear";
      for (const k of keys) { r -= w[k]; if (r <= 0) { key = WX_TO_PLAN[k] || "clear"; break; } }
    }
    const plan = { key, name: PLANS[key].name, bursts: [] };
    if (key === "showers") { const n = 2 + Math.floor(hash(dk, 405) * 3); for (let i = 0; i < n; i++) plan.bursts.push([7 + hash(dk, 410 + i) * 13, 0.5 + hash(dk, 420 + i) * 0.9]); }
    return plan;
  }

  // ---------- the live scene ----------
  // opts: { seed, biome, W, H, sunrise=6.5, sunset=19.25, whales=true, weather (plan key or "auto") }
  function createLive(E, opts) {
    const biome = opts.biome && opts.biome !== "auto" ? opts.biome : E.biomeFor(opts.seed);
    let sunrise = opts.sunrise ?? 6.5, sunset = opts.sunset ?? 19.25, KF = [];
    const { W, H } = opts, N = W * H;
    // scenes for each time of day. Upcoming ones are built a few milliseconds per frame (see pump),
    // so changing light never stalls the animation. Only the very first scene is built in one go.
    const cache = new Map(), building = new Map();
    // the first scene built draws all day; the others only supply their lit ground and shadows.
    // One drawing scene stays warm in the JIT and keeps boats and animals where they are.
    let primary = null;
    const sceneOpts = tod => ({ biome, tod, whales: opts.whales !== false, weather: "clear", live: true });
    const want = tod => { if (!cache.has(tod) && !building.has(tod)) building.set(tod, E.sceneBuilder(opts.seed, W, H, sceneOpts(tod))); };
    const scene = tod => {
      if (!cache.has(tod)) {
        const g = building.get(tod) || E.sceneBuilder(opts.seed, W, H, sceneOpts(tod));
        building.delete(tod);
        let r; while (!(r = g.next()).done);
        cache.set(tod, r.value);
      }
      if (!primary) primary = cache.get(tod);
      return cache.get(tod);
    };
    const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
    function pump(budgetMs) {
      const t0 = now();
      for (const [tod, g] of building) {
        while (now() - t0 < budgetMs) { const r = g.next(); if (r.done) { cache.set(tod, r.value); building.delete(tod); if (!primary) primary = r.value; break; } }
        if (now() - t0 >= budgetMs) return;
      }
    }
    // light keyframes through the day, rebuilt each day as sunrise and sunset move with the season
    const setDay = date => {
      if (opts.sunrise == null || opts.sunset == null) [sunrise, sunset] = sunTimes(LAT[biome] ?? 30, date);
      if (opts.sunrise != null) sunrise = opts.sunrise; if (opts.sunset != null) sunset = opts.sunset;
      KF = [[sunrise - 1.0, "night"], [sunrise + 1.0, "morning"], [12.5, "midday"], [sunset - 1.6, "golden"], [sunset + 0.1, "sunset"], [sunset + 1.1, "night"]];
    };
    function keyframes(h) {
      if (h < KF[0][0] || h >= KF[KF.length - 1][0]) return ["night", "night", 0];
      for (let i = 0; i < KF.length - 1; i++) if (h < KF[i + 1][0]) return [KF[i][1], KF[i + 1][1], smooth(KF[i][0], KF[i + 1][0], h)];
      return ["night", "night", 0];
    }
    const blendBuf = new Uint32Array(N);
    let blendKey = "";
    function blendBase(a, b, f) {
      if (a === b || f < 0.02) return cache.get(a).base;
      if (f > 0.98) return cache.get(b).base;
      const key = a + b + Math.round(f * 48);
      if (key === blendKey) return blendBuf;
      const A = cache.get(a).base, B = cache.get(b).base, fi = Math.round(f * 256), fa = 256 - fi;
      for (let i = 0; i < N; i++) {
        const p = A[i], q = B[i];
        if (p === q) { blendBuf[i] = p; continue; }
        const r = ((p & 255) * fa + (q & 255) * fi) >> 8, g = ((p >> 8 & 255) * fa + (q >> 8 & 255) * fi) >> 8, bl = ((p >> 16 & 255) * fa + (q >> 16 & 255) * fi) >> 8;
        blendBuf[i] = ((255 << 24) | (bl << 16) | (g << 8) | r) >>> 0;
      }
      blendKey = key;
      return blendBuf;
    }
    let plan = null, planDay = -1;
    const mix3 = (p, q, f) => [lerp(p[0], q[0], f), lerp(p[1], q[1], f), lerp(p[2], q[2], f)];

    // the weather plan and daylight for date's day, and the clock hour to show
    function hourOf(date, hourOverride) {
      const dk = dayKey(date);
      if (dk !== planDay) { plan = planFor(E, biome, dk, opts.weather === "auto" ? null : opts.weather); planDay = dk; setDay(date); }
      return hourOverride ?? (date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600);
    }

    // build the scenes frame() needs at this time, for at most budgetMs, without drawing anything.
    // Returns true once frame() can draw without stopping to build. Lets a page build a new place
    // a slice at a time while it keeps animating the old one.
    function warm(date, budgetMs, hourOverride) {
      const [a, b] = keyframes(hourOf(date, hourOverride));
      want(a); want(b);
      pump(budgetMs);
      return cache.has(a) && cache.has(b);
    }

    // date: a Date for the wall clock; tAnim: seconds of animation time; out: Uint32Array W*H
    function frame(date, tAnim, out, hourOverride) {
      const h = hourOf(date, hourOverride);
      let [a, b, f] = keyframes(h);
      want(a); want(b);
      if (opts.sync) { scene(a); scene(b); }
      // until a scene is ready, hold the light on whichever neighbour we have
      if (!cache.has(a) && !cache.has(b)) scene(f < 0.5 ? a : b);
      if (!cache.has(a)) { a = b; f = 0; } else if (!cache.has(b)) { b = a; f = 0; }
      const TA = E.TODS[a], TB = E.TODS[b];
      const wx = PLANS[plan.key].at(h, plan);
      const day = smooth(7.5, 11, h) * (1 - smooth(16.5, 19.5, h));
      const lights = Math.max(1 - smooth(sunrise - 0.6, sunrise + 0.4, h), smooth(sunset - 0.2, sunset + 0.9, h));
      const abs = date.getTime() / 3.6e6;
      const live = {
        hour: h,
        base: blendBase(a, b, f),
        grade: { mul: mix3(TA.mul, TB.mul, f), add: mix3(TA.add, TB.add, f) },
        glint: lerp(TA.glint, TB.glint, f) * (1 - 0.8 * Math.min(1, wx.grey * 2.5 + wx.rain)), glintC: mix3(TA.glintC, TB.glintC, f),
        lights,
        crowd: clamp((0.04 + 0.96 * day) * wx.crowd, 0, 1),
        walkers: clamp((0.12 + 0.88 * Math.max(0.7 * day, bump(h, 7.2, 1.1), bump(h, sunset - 0.2, 1.0))) * Math.max(0.3, wx.crowd), 0, 1),
        surfers: clamp(Math.max(bump(h, sunrise + 1.2, 1.3), bump(h, 17, 1.6), 0.35 * day) * Math.max(0.2, wx.crowd), 0, 1),
        tide: Math.sin(abs / 12.42 * Math.PI * 2 + hash(opts.seed, 7) * 6.28),
        wind: clamp(0.15 + 0.55 * smooth(11, 15, h) * (1 - smooth(18, 21, h)) + wx.wind, 0, 1),
        fog: wx.fog, clouds: wx.clouds, rain: wx.rain, grey: wx.grey, dark: wx.dark,
      };
      const near = f < 0.5 ? cache.get(a) : cache.get(b), s = primary || near;
      live.wshade = near.wshade;
      live.amt = lerp(TA.amt, TB.amt, f);
      live.sv = [lerp(TA.sv[0], TB.sv[0], f), lerp(TA.sv[1], TB.sv[1], f)];
      s.draw(tAnim, out, false, live);
      const fw = (opts.fireworks !== false) && biome !== "antarctic" && fireworksOn(date, h) && lights > 0.6;
      if (fw) fireworks(out, W, H, s.shore, tAnim);
      // keep only the scenes we need now and next, build the next one ahead of time
      const [ka, kb] = keyframes(h), next = keyframes((h + 1.2) % 24)[1];
      want(next);
      for (const m of [cache, building]) for (const k of [...m.keys()]) if (k !== ka && k !== kb && k !== next) m.delete(k);
      if (!opts.sync) pump(opts.budget ?? 6);
      return { hour: h, from: a, to: b, f, biome, biomeName: s.biomeName, place: s.place, weather: plan.name, next, sunrise, sunset, fireworks: fw, crowd: live.crowd, tide: live.tide };
    }
    return { frame, warm, prepare: tod => want(tod), biome, W, H };
  }

  const api = { createLive, PLANS, dayKey, sunTimes, LAT };
  if (typeof module !== "undefined") module.exports = api;
  else root.PixelShoresLive = api;
})(typeof window !== "undefined" ? window : this);
