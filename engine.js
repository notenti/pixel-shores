"use strict";
// Pixel Shores engine: procedural aerial pixel-art coastlines.
// makeScene(seed, W, H, {biome, tod, whales}) -> { draw(t, out:Uint32Array, still?) , meta }
// Layout depends only on seed + biome, so every time of day shows the same place.

// ---------- utilities ----------
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const hex = h => { const n = parseInt(h.slice(1),16); return [n>>16&255, n>>8&255, n&255]; };
const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
const pack = c => ((255<<24)|((clamp(c[2],0,255)|0)<<16)|((clamp(c[1],0,255)|0)<<8)|(clamp(c[0],0,255)|0))>>>0;
const unpack = v => [v&255, v>>8&255, v>>16&255];
const BAYER = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(v => (v+0.5)/16);
const bay = (x,y) => BAYER[((y|0)&3)*4+((x|0)&3)];
function clamp(v,a,b){ return v<a?a:v>b?b:v; }
function hash2(x,y,s){ let h = Math.imul(x|0,374761393) + Math.imul(y|0,668265263) + Math.imul(s|0,2246822519); h = Math.imul(h^(h>>>13),1274126177); return ((h^(h>>>16))>>>0)/4294967296; }
function vnoise(x,y,sd){ const xi=Math.floor(x), yi=Math.floor(y), fx=x-xi, fy=y-yi, sx=fx*fx*(3-2*fx), sy=fy*fy*(3-2*fy);
  const a=hash2(xi,yi,sd), b=hash2(xi+1,yi,sd), c=hash2(xi,yi+1,sd), d=hash2(xi+1,yi+1,sd);
  return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy; }
// mix a packed pixel toward an rgb colour without allocating
function mixP(v, r, g, b, a){ const ia = 1 - a; return ((255<<24) | ((((v>>16)&255)*ia + b*a)<<16) | ((((v>>8)&255)*ia + g*a)<<8) | ((v&255)*ia + r*a)) >>> 0; }
// value noise that repeats every P units in x, so cloud and fog fields can scroll forever without a seam
function vnoiseP(x,y,sd,P){ const xi=Math.floor(x), yi=Math.floor(y), fx=x-xi, fy=y-yi, sx=fx*fx*(3-2*fx), sy=fy*fy*(3-2*fy);
  const x0=((xi%P)+P)%P, x1=(x0+1)%P, a=hash2(x0,yi,sd), b=hash2(x1,yi,sd), c=hash2(x0,yi+1,sd), d=hash2(x1,yi+1,sd);
  return a+(b-a)*sx+(c-a)*sy+(a-b-c+d)*sx*sy; }
const fbmP = (x,y,sd,P) => vnoiseP(x,y,sd,P)*0.55 + vnoiseP(x*2,y*2,sd+1,P*2)*0.3 + vnoiseP(x*4,y*4,sd+2,P*4)*0.15;
const TEXCACHE = new Map(), CAUSTCACHE = new Map();
const fbm = (x,y,sd) => vnoise(x,y,sd)*0.55 + vnoise(x*2.03,y*2.03,sd+1)*0.3 + vnoise(x*4.1,y*4.1,sd+2)*0.15;
const WHITE = [255,255,255], BLACK = [0,0,0];
const ICEC = [[228,241,247],[252,254,255],[158,200,222]];
const SHADOW = [30,56,92];
const FOGC = [222,228,232];

// ---------- people & fabric ----------
const SKIN = ["#f1cdb0","#e3b08c","#c68c66","#9a6343","#6b4430"].map(hex);
const HAIR = ["#1c1510","#3b2416","#6b4a2a","#d9b56a","#2a2a2a","#a8432a"].map(hex);
const CLOTH = ["#e2574c","#f3c43f","#3fa37a","#283a6b","#ef8fb4","#2fa3c8","#f4f1ec","#8a5bd1","#ff8a3d","#1c1f2b"].map(hex);
const FIELDS = [[118,160,72],[134,172,80],[100,142,62],[150,176,90],[196,184,112],[164,140,98]];
const FABRIC = [["#e2574c","#f4efe6"],["#2f86c8","#f4efe6"],["#f3c43f","#e98a3b"],["#3fa37a","#f4efe6"],["#ef8fb4","#ffffff"],["#283a6b","#f3c43f"],["#ff8a3d","#2fa3c8"],["#8a5bd1","#f4efe6"]].map(p=>p.map(hex));

// ---------- time of day ----------
const TODS = {
  morning: { name:"Morning",     mul:[0.97,0.97,1.02], add:[8,6,14],  sv:[2.5,-6], amt:.32, glint:5,  glintC:[255,250,240], lights:0 },
  midday:  { name:"Midday",      mul:[1,1,1],          add:[0,0,0],   sv:[1.5,2.5], amt:.36, glint:7,  glintC:[255,255,255], lights:0 },
  golden:  { name:"Golden hour", mul:[1.03,0.93,0.78], add:[16,8,0],  sv:[2.6,6.5],    amt:.42, glint:13, glintC:[255,236,190], lights:0 },
  sunset:  { name:"Sunset",      mul:[1.0,0.82,0.7],   add:[10,4,16], sv:[2.6,9],   amt:.46, glint:24, glintC:[255,196,120], lights:1 },
  night:   { name:"Night",       mul:[0.2,0.25,0.42],  add:[5,9,24],  sv:[-2,5],   amt:.28, glint:12, glintC:[190,215,255], lights:2 },
};
const TOD_KEYS = Object.keys(TODS);

// ---------- weather ----------
// grey: desaturate, dark: darken, amt: shadow strength, glint: sun sparkle, people: share of beachgoers who stay
const WEATHER = {
  clear:    { name:"Clear" },
  clouds:   { name:"Scattered clouds", clouds:0.5, amt:1 },
  overcast: { name:"Overcast", grey:0.35, dark:0.86, amt:0.2, glint:0.15, people:0.6, clouds:1.0, cloudsFlat:true },
  fog:      { name:"Fog", fog:0.55, grey:0.2, dark:0.95, amt:0.35, glint:0.2, people:0.5 },
  rain:     { name:"Rain", grey:0.38, dark:0.76, amt:0.15, glint:0, people:0.15, rain:1, wet:true, clouds:1.0, cloudsFlat:true },
  storm:    { name:"Storm", grey:0.48, dark:0.6, amt:0.08, glint:0, people:0.02, rain:2.4, wet:true, surf:1.7, whitecaps:true, lightning:true, clouds:1.0, cloudsFlat:true },
  snow:     { name:"Snow", grey:0.25, dark:0.92, amt:0.2, glint:0.2, people:0.25, snow:1, snowCover:0.75 },
};
const WEATHER_KEYS = Object.keys(WEATHER);
function weatherFor(seed, B){
  const w = B.wx || { clear:5, clouds:3, overcast:1, fog:0.6, rain:0.6 };
  const keys = Object.keys(w), tot = keys.reduce((a,k) => a + w[k], 0);
  let r = hash2(seed, 91, 17)*tot;
  for (const k of keys){ r -= w[k]; if (r <= 0) return k; }
  return keys[0];
}

// ---------- coasts ----------
const BIOMES = {
  maui: { name:"Lava Point", place:"West Maui",
    sand:["#f2dfae","#dcc38c","#fbefcf","#cfb37a"], sandTex:"fine",
    water:["#a8ecdf","#6fdcd0","#33c0c6","#1f97c0","#176aa8","#12498a"], depth:1, seabed:["reef","#3e7b78",.8],
    layout:"straight", shoreY:[.42,.52], sandFrac:.2,
    rock:{ style:"lava", c:["#3a3330","#5c5049","#1f1a18"], veg:"#8a8c45" }, headland:[.92,1],
    veg:{ style:"naupaka", c:["#1f5a35","#2f7a43","#4f9a52"] }, back:{ style:"lawn", c:["#5fae4f","#6cbb58","#4a9a44"] }, path:"pavers",
    trees:{ edge:["palm",7], back:[["palm",3],["broad",1.5]], broad:["#2f6a3a","#3f8a48","#64a858"] },
    props:{ umbrellas:5, towels:6, chairs:3, rack:.7, beachedCat:.55, castles:1.5, torches:1, hibiscus:4 },
    structs:{ bar:.25, lighthouse:0 },
    boats:{ canoe:.7, catamaran:.8, sup:2, kayak:.5 },
    animals:{ whale:["humpback",1,3], dolphins:.45, turtles:[1,4], birds:["gull",2], fish:1 },
    people:{ swimmers:8, snorkelers:4, walkers:7, surfers:0 }, surf:1 },

  riviera: { name:"Riviera Cove", place:"Ligurian coast",
    sand:["#e6d9c2","#c8b79c","#f6efe2","#b3a287"], sandTex:"pebbles",
    water:["#c2efe8","#86dcd8","#40b8cc","#1e86b8","#155f9c","#0f3f78"], depth:.65, seabed:["grass","#2f5f62",.8],
    layout:"cove", shoreY:[.46,.56], sandFrac:.13,
    rock:{ style:"limestone", c:["#d6cbb4","#eee5d2","#a4967c"], veg:"#5e7a3e" }, headland:[1,2],
    veg:{ style:"scrub", c:["#566b36","#6f8545","#8c9a5a"] }, back:{ style:"village", c:["#d9cdb7","#c4b69c","#7f8a52"], house:"riviera" }, path:"pavers",
    trees:{ edge:["upine",2], back:[["upine",3],["cypress",2]] },
    props:{ lido:1, towels:3, castles:.3 },
    structs:{ platform:.8, lighthouse:.4 },
    boats:{ yacht:2, sailboat:2.5, rowboat:1.5, jetski:.4, kayak:.5 },
    animals:{ dolphins:.5, birds:["gull",3], fish:1 },
    people:{ swimmers:12, snorkelers:2, walkers:6, surfers:0 }, surf:.45 },

  caribbean: { name:"Caribbean Pier", place:"Leeward Antilles",
    sand:["#fbf4e4","#ebdfc2","#ffffff","#e2d4b2"], sandTex:"fine",
    water:["#d2fbf2","#a2efe4","#69ddd8","#33bfd0","#1c93c3","#13629e"], depth:1.5, seabed:["grass","#6aa88a",.6],
    layout:"straight", shoreY:[.46,.56], sandFrac:.2,
    rock:{ style:"ironshore", c:["#7d746a","#a39a8e","#4f4840"], veg:"#7c9a4a" }, headland:[.35,1],
    veg:{ style:"seagrape", c:["#2f6a34","#4a8a42","#73ab5a"] }, back:{ style:"jungle", c:["#2a5a2e","#356a36","#1f4a26"] }, path:null,
    trees:{ edge:["palm",10], back:[["palm",6],["broad",5]], broad:["#2f6a34","#3e8442","#5aa052"] },
    props:{ umbrellas:2, loungers:6, towels:4, castles:.6, hammocks:1 },
    structs:{ pier:.85, bar:.75 },
    boats:{ catamaran:1, sailboat:1.5, kayak:1.2, sup:1.5, jetski:.6 },
    animals:{ dolphins:.4, turtles:[1,3], rays:[1,4], birds:["pelican",2], fish:2 },
    people:{ swimmers:9, snorkelers:3, walkers:5, surfers:0 }, surf:.45 },

  maldives: { name:"Lagoon Villas", place:"Maldives atoll",
    sand:["#fff9ee","#efe5cf","#ffffff","#e8dcc2"], sandTex:"fine",
    water:["#e0fff7","#acf4ea","#70e4de","#3cc5d4","#1a8cc2","#0f5797"], depth:2, seabed:["reef","#5aa79a",.55],
    layout:"atoll", shoreY:[.6,.68], sandFrac:.1,
    rock:null, headland:[0,0],
    veg:{ style:"seagrape", c:["#2c6a3a","#43874a","#69a85c"] }, back:{ style:"jungle", c:["#1f5230","#2a6438","#184428"] }, path:null,
    trees:{ edge:["palm",9], back:[["palm",8],["broad",5]], broad:["#255e33","#357a40","#52984f"] },
    props:{ loungers:5, towels:2, umbrellas:1 },
    structs:{ villas:1 },
    boats:{ seaplane:.7, dhoni:1, kayak:1.5, sup:1.2 },
    animals:{ mantas:[1,3], sharks:[2,5], turtles:[1,3], dolphins:.4, birds:["gull",1], fish:3 },
    people:{ swimmers:5, snorkelers:4, walkers:3, surfers:0 }, surf:.35, bio:true },

  krabi: { name:"Karst Bay", place:"Andaman Sea",
    sand:["#efdcb2","#d6bf92","#f8ecd0","#c3ab7f"], sandTex:"fine",
    water:["#bfe8d6","#86d4c2","#4cbcb2","#2b98a5","#1e7290","#165172"], depth:1, seabed:["reef","#3b7a6a",.35],
    layout:"straight", shoreY:[.5,.6], sandFrac:.17,
    rock:{ style:"karst", c:["#8b8780","#b8b2a8","#53504b"], veg:"#2f6b3a" }, headland:[1,1], karst:[2,4],
    veg:{ style:"seagrape", c:["#2b5e30","#3f7a3e","#5f9a50"] }, back:{ style:"jungle", c:["#244e2a","#2f6232","#1a3e22"] }, path:null,
    trees:{ edge:["palm",5], back:[["broad",8],["palm",3]], broad:["#2a5e2e","#3b7a3a","#5c9a4c"] },
    props:{ umbrellas:2, towels:5, longtailsBeached:1.6, rack:.4 },
    structs:{ bar:.4 },
    boats:{ longtail:3, kayak:2, sup:.6 },
    animals:{ birds:["gull",1], fish:2, turtles:[0,1] },
    people:{ swimmers:8, snorkelers:1, walkers:5, surfers:0 }, surf:.3 },

  oregon: { name:"Haystack Coast", place:"Pacific Northwest",
    sand:["#b9b2a2","#9c9587","#cec8ba","#868073"], sandTex:"fine",
    water:["#a6cbc2","#7fb2b0","#5d949c","#457788","#355f74","#294a60"], depth:1.2, seabed:["kelp","#4f5228",.75],
    layout:"straight", shoreY:[.4,.48], sandFrac:.3,
    rock:{ style:"basalt", c:["#3c3e41","#5b5e62","#222426"], veg:"#4d6a3a" }, headland:[.5,1], stacks:[2,5],
    veg:{ style:"dunegrass", c:["#7f8a4a","#9aa060","#b6b07a"] }, back:{ style:"forest", c:["#3a4c30","#465c38","#2e3e28"] }, path:null,
    trees:{ edge:["conifer",3], back:[["conifer",14]], conifer:["#25462e","#35643c","#55854f"] },
    props:{ driftwood:7, firepits:1.5, towels:1, kites:1.2, starfish:1 },
    structs:{ lighthouse:.55 },
    boats:{ trawler:.5, kayak:.4 },
    animals:{ whale:["orca",1,1], grayWhale:.5, seals:[3,9], birds:["gull",6], fish:0 },
    people:{ swimmers:0, snorkelers:0, walkers:10, surfers:2, dogs:.5 }, surf:1.25 },

  sydney: { name:"Surf Beach", place:"Eastern Australia",
    sand:["#f3dba3","#dcc083","#fbecca","#ccb079"], sandTex:"fine",
    water:["#b4ece0","#76d6ce","#38b6c3","#2190bb","#1a67a3","#134a84"], depth:1, seabed:["reef","#3d7c7a",.35],
    layout:"cove", shoreY:[.42,.5], sandFrac:.24,
    rock:{ style:"sandstone", c:["#c99a62","#e0b880","#8e6a40"], veg:"#8a9a52" }, headland:[1,2],
    veg:{ style:"dunegrass", c:["#7f9a4a","#99b060","#b4be7a"] }, back:{ style:"lawn", c:["#5aa64c","#66b257","#478f40"] }, path:"pavers",
    trees:{ edge:["conifer",1.5], back:[["conifer",3],["broad",1]], conifer:["#2f5a36","#3f7444","#5e9458"], broad:["#3b6a34","#4f8442","#6a9e54"] },
    props:{ umbrellas:4, towels:12, flags:1, surfboards:4, volleyball:.5, castles:1 },
    structs:{ lifeguard:1, oceanPool:.85 },
    boats:{ rib:.6, sup:.6 },
    animals:{ whale:["humpback",0,2], dolphins:.6, birds:["gull",3], fish:0 },
    people:{ swimmers:12, snorkelers:0, walkers:9, surfers:8, dogs:.3 }, surf:1.8 },

  seychelles: { name:"Granite Cove", place:"Seychelles",
    sand:["#fbefd9","#e9d8b9","#fff7e9","#dfcaa4"], sandTex:"fine",
    water:["#c6f6ea","#8be8da","#4ecfce","#25a8c6","#1a7eb4","#135698"], depth:1.2, seabed:["reef","#4c8f86",.7],
    layout:"cove", shoreY:[.46,.56], sandFrac:.18,
    rock:{ style:"granite", c:["#c4a294","#e2c3b3","#8b6a5e"], veg:"#4f8a45" }, headland:[1,2], boulders:[3,6],
    veg:{ style:"seagrape", c:["#2c6234","#447e40","#679e56"] }, back:{ style:"jungle", c:["#24502c","#2f6234","#1b4024"] }, path:null,
    trees:{ edge:["palm",6], back:[["broad",7],["palm",4]], broad:["#2a5e30","#3a7a3c","#5a9a50"] },
    props:{ towels:4, umbrellas:1, tortoises:2 },
    structs:{},
    boats:{ sailboat:2, catamaran:.6, kayak:1 },
    animals:{ turtles:[1,3], rays:[0,2], dolphins:.25, birds:["gull",1], fish:2 },
    people:{ swimmers:6, snorkelers:3, walkers:4, surfers:0 }, surf:.55 },

  cape: { name:"Penguin Cove", place:"Cape Peninsula",
    sand:["#f2eadb","#ddd3bc","#faf6ec","#cfc4ac"], sandTex:"fine",
    water:["#c0e6df","#8ccfca","#58b0b6","#3a8ea4","#2b6f8c","#215472"], depth:.9, seabed:["kelp","#5a5a2a",.4],
    layout:"cove", shoreY:[.44,.54], sandFrac:.16,
    rock:{ style:"granite", c:["#a8a398","#cdc8bd","#6c6860"], veg:"#6c7a45", lichen:true }, headland:[1,2], boulders:[5,9],
    veg:{ style:"fynbos", c:["#5d6b3c","#76844a","#93985e"] }, back:{ style:"scrub", c:["#6a7444","#7f8850","#545c36"] }, path:"boardwalk",
    trees:{ edge:["bush",4], back:[["bush",22],["broad",2]], broad:["#4a5a32","#5e7040","#7d8a52"], bush:["#56603a","#6c7848","#8e9660"] },
    props:{ towels:2, penguins:22 },
    structs:{ lighthouse:.3 },
    boats:{ kayak:.6 },
    animals:{ whale:["right",1,2], seals:[0,3], birds:["gull",4], fish:0 },
    people:{ swimmers:3, snorkelers:0, walkers:6, surfers:0 }, surf:.85 },

  baja: { name:"Desert Coast", place:"Baja California",
    sand:["#ead1a2","#d1b482","#f6e3be","#c4a678"], sandTex:"fine",
    water:["#ade9de","#6dd5cc","#2fb8c4","#1f8dba","#1969a5","#134b87"], depth:.9, seabed:["reef","#4a8a7c",.4],
    layout:"straight", shoreY:[.44,.54], sandFrac:.22,
    rock:{ style:"sandstone", c:["#b8895c","#d6a977","#7b5838"], veg:"#8b8a4a" }, headland:[.9,1], boulders:[0,3],
    veg:{ style:"scrub", c:["#8a8448","#a29a5c","#c0b27a"] }, back:{ style:"desert", c:["#dcc192","#c7a978","#8f8a4c"] }, path:null,
    trees:{ edge:["cactus",3], back:[["cactus",10],["bush",14],["palm",.6]], bush:["#6e6a3a","#8a8448","#a8a060"] },
    props:{ palapas:5, towels:4, pangasBeached:3, rack:.3 },
    structs:{},
    boats:{ panga:2, kayak:1, sailboat:.5 },
    animals:{ grayWhale:1, sealions:[2,6], dolphins:.5, birds:["pelican",4], fish:2 },
    people:{ swimmers:6, snorkelers:2, walkers:5, surfers:0 }, surf:.7 },

  cyclades: { name:"Cyclades Cove", place:"Aegean islands",
    sand:["#efe1c2","#d8c6a0","#faf2dd","#c8b38a"], sandTex:"pebbles",
    water:["#c3f1ee","#84dde0","#3fbad5","#1d8acb","#1460ad","#0f4089"], depth:.7, seabed:["grass","#2b6466",.7],
    layout:"cove", shoreY:[.46,.56], sandFrac:.13,
    rock:{ style:"granite", c:["#b6ab9a","#d4cab9","#7a7164"], veg:"#8a8f5a" }, headland:[1,2], boulders:[0,3],
    veg:{ style:"scrub", c:["#7c8150","#949860","#b0ae7c"] }, back:{ style:"village", c:["#e2d8c4","#cfc3ab","#8f9260"], house:"cyclades" }, path:"pavers",
    trees:{ edge:["broad",2], back:[["broad",3],["bush",6]], broad:["#6e7a56","#87926a","#a3ab86"], bush:["#6c7448","#848c58","#a0a474"] },
    props:{ palapas:5, towels:3 },
    structs:{ lighthouse:.4 },
    boats:{ caique:2.5, sailboat:1.5, yacht:1, kayak:.5 },
    animals:{ dolphins:.45, birds:["gull",2], fish:1 },
    people:{ swimmers:9, snorkelers:2, walkers:5, surfers:0 }, surf:.45 },

  iceland: { name:"Black Sand", place:"South Iceland",
    sand:["#2c2c2f","#1d1d20","#4a4a50","#161618"], sandTex:"fine",
    water:["#a3c7c6","#74a3aa","#4f8292","#3b6a7e","#2d546a","#223f56"], depth:1.1, seabed:["reef","#3a5a60",.15],
    layout:"straight", shoreY:[.42,.5], sandFrac:.26,
    rock:{ style:"basalt", c:["#36383c","#55595e","#1e2023"], veg:"#6f8f45" }, headland:[.9,1], stacks:[3,5],
    veg:{ style:"dunegrass", c:["#5d7238","#738a44","#8ea35a"] }, back:{ style:"moss", c:["#6b8a40","#7f9e4c","#4a5a36"] }, path:null,
    trees:{ edge:["bush",2], back:[["bush",10]], bush:["#5a7036","#6f8a42","#8aa458"] },
    props:{ driftwood:2, towels:0 },
    structs:{ lighthouse:.4 },
    boats:{ trawler:.6 },
    animals:{ whale:["orca",0,1], seals:[2,6], birds:["puffin",6], fish:0 },
    people:{ swimmers:0, snorkelers:0, walkers:7, surfers:0, dogs:.2 }, surf:1.7,
    wx:{ clear:2, clouds:3, overcast:3, fog:2, rain:2, storm:.6, snow:.6 } },

  antarctic: { name:"Ice Coast", place:"Antarctic Peninsula",
    sand:["#5c5957","#46444a","#77736e","#3c3a3b"], sandTex:"pebbles",
    water:["#86bccb","#5596ad","#33738f","#255d7a","#1c4b66","#153b55"], depth:.9, seabed:["reef","#2c5a6a",.1],
    layout:"cove", shoreY:[.46,.56], sandFrac:.1,
    rock:{ style:"basalt", c:["#3a3a3e","#5a5a60","#202024"], veg:"#eef3f6" }, headland:[1,2], bergs:[2,5], floes:[6,14],
    veg:{ style:"scrub", c:["#dfe7ee","#eef3f7","#c9d5df"] }, back:{ style:"snow", c:["#eef3f7","#e2eaf1","#cddae5"] }, path:null,
    trees:{},
    props:{ penguins:70 },
    structs:{ station:.8 },
    boats:{ ship:.8, zodiac:2.5, kayak:.5 },
    animals:{ whale:["humpback",1,2], seals:[3,8], birds:["gull",2], fish:0 },
    people:{ swimmers:0, snorkelers:0, walkers:4, surfers:0 }, surf:.5,
    wx:{ clear:3, clouds:3, overcast:2, fog:1, snow:1.5 } },

  costarica: { name:"River Mouth", place:"Pacific Costa Rica",
    sand:["#a89a84","#8c7f6b","#c1b49c","#7a6e5c"], sandTex:"fine",
    water:["#a9d9c9","#7cc3b6","#4fa6a6","#2f8798","#22688a","#1a4f75"], depth:1, seabed:["reef","#3f7a6a",.25],
    layout:"straight", shoreY:[.42,.5], sandFrac:.16, river:true,
    rock:{ style:"lava", c:["#3e3834","#5e544c","#221e1c"], veg:"#4f7a3a" }, headland:[.5,1],
    veg:{ style:"seagrape", c:["#2b5e30","#3f7a3e","#5f9a50"] }, back:{ style:"jungle", c:["#1f4a26","#2a5c2e","#163a1e"] }, path:null,
    trees:{ edge:["palm",8], back:[["broad",10],["palm",4]], broad:["#244f28","#336a34","#4f8a46"] },
    props:{ towels:3, umbrellas:1, pangasBeached:2.5, surfboards:2 },
    structs:{},
    boats:{ panga:1.5, sup:.6 },
    animals:{ whale:["humpback",0,1], dolphins:.4, crocs:[1,3], turtles:[0,2], birds:["macaw",3], fish:1 },
    people:{ swimmers:4, snorkelers:0, walkers:5, surfers:6, dogs:.3 }, surf:1.3,
    wx:{ clear:3, clouds:3, overcast:1, rain:1.5, storm:.4, fog:.4 } },

  cornwall: { name:"Cornish Cove", place:"Cornwall",
    sand:["#efe0bb","#d8c79c","#f8eed4","#c6b38a"], sandTex:"fine",
    water:["#a8e0d6","#6cc6c4","#3aa2b0","#26809c","#1e6386","#184c6c"], depth:1, seabed:["reef","#2f6466",.45],
    layout:"cove", shoreY:[.42,.52], sandFrac:.17,
    rock:{ style:"granite", c:["#8d867a","#b3ab9c","#5a554d"], veg:"#6e8a42", lichen:true }, headland:[1,2], boulders:[1,3],
    veg:{ style:"fynbos", c:["#5f7a3c","#7a9248","#9aa85a"] }, back:{ style:"fields", c:["#6f9a48","#5a8a3a","#3a5a2c"] }, path:null,
    trees:{ edge:["bush",4], back:[["broad",4],["bush",6]], broad:["#355a2c","#477236","#628c48"], bush:["#4f6a32","#64823e","#86a052"] },
    props:{ huts:1, towels:6, umbrellas:1, surfboards:2, castles:1, flags:1 },
    structs:{ lifeguard:.8, lighthouse:.35 },
    boats:{ rowboat:1, sailboat:1, kayak:1, sup:.8, trawler:.3 },
    animals:{ dolphins:.35, seals:[0,2], birds:["gull",5], fish:0 },
    people:{ swimmers:7, snorkelers:0, walkers:9, surfers:5, dogs:.5 }, surf:1.3,
    wx:{ clear:3, clouds:4, overcast:2, fog:1, rain:1.5, storm:.4 } },

  skeleton: { name:"Skeleton Coast", place:"Namibia",
    sand:["#e6c897","#cfac7b","#f2dab2","#bd9c6e"], sandTex:"fine",
    water:["#a7d6cf","#72b8b6","#4b97a0","#367a8e","#2a6078","#214a60"], depth:1, seabed:["reef","#3a6a6a",.1],
    layout:"straight", shoreY:[.42,.52], sandFrac:.2, sealBeach:true,
    rock:{ style:"sandstone", c:["#9a7a5a","#b8946c","#6a503a"], veg:"#9a8a5a" }, headland:[.4,1],
    veg:{ style:"dunegrass", c:["#a89a62","#bca870","#cdb886"] }, back:{ style:"dunes", c:["#e2b47e","#f0cc98","#c08a58"] }, path:null,
    trees:{},
    props:{ tracks:1, driftwood:1 },
    structs:{ wreck:.9 },
    boats:{ trawler:.3 },
    animals:{ whale:["right",0,1], seals:[18,34], birds:["cormorant",5], fish:0 },
    people:{ swimmers:0, snorkelers:0, walkers:1, surfers:0 }, surf:1.4,
    wx:{ clear:3, fog:4, clouds:1, overcast:1 } },

  // ---- real Hawaiian beaches: layouts from OpenStreetMap (sites.js), life tuned to each place ----
  waikiki: { name:"Waikīkī Beach", place:"Honolulu · Oʻahu", site:"waikiki",
    sand:["#f1ddb0","#dcc48f","#faeed2","#cdb383"], sandTex:"fine",
    water:["#b2f0e2","#73dccf","#3cc2c8","#2399c2","#1a6fab","#13498a"], depth:1.1, seabed:["reef","#4c8a7e",.55],
    layout:"straight", shoreY:[.44,.46], sandFrac:.2, headland:[0,0],
    rock:{ style:"ironshore", c:["#8a8378","#aaa196","#5a544c"], veg:"#7c9a4a" },
    veg:{ style:"naupaka", c:["#2a6a3c","#3a8a48","#5aa458"] }, back:{ style:"urban", c:["#c4bcaa","#5f9e50","#3f7a3c"] }, path:null,
    trees:{ edge:["palm",3], broad:["#2f6a3a","#3f8a48","#64a858"] }, siteTrees:{ lawn:[["palm",4],["broad",3]], land:[["palm",5],["broad",2]] },
    siteLife:{ traffic:1.5, parked:.9, strollers:2 },
    props:{ umbrellas:9, towels:16, chairs:6, loungers:5, rack:1, beachedCat:1, surfboards:6, castles:1, torches:1 },
    structs:{ lifeguard:1 },
    boats:{ canoe:.6, catamaran:.35, sup:.8, kayak:.15, sailboat:.15 },
    animals:{ whale:["humpback",0,2], turtles:[1,3], dolphins:.1, birds:["tern",2], birds2:["frigate",.6], fish:1 },
    people:{ swimmers:18, snorkelers:2, walkers:14, surfers:10 }, surf:.9,
    wx:{ clear:5, clouds:4, overcast:.5, rain:.6 } },

  hanauma: { name:"Hanauma Bay", place:"Southeast Oʻahu", site:"hanauma",
    sand:["#efd9a8","#d8bf8a","#f8ead0","#c8ad7c"], sandTex:"fine",
    water:["#c4f6e8","#86e6d6","#49cccc","#26a4c6","#1a78b0","#134f8e"], depth:.9, seabed:["reef","#4a6f62",.9],
    layout:"cove", shoreY:[.5,.52], sandFrac:.2, headland:[0,0],
    rock:{ style:"lava", c:["#6a5848","#8a7460","#3e3228"], veg:"#7d8a48" },
    veg:{ style:"naupaka", c:["#2c6236","#3f7e42","#5f9a50"] }, back:{ style:"scrub", c:["#7d8a4a","#93a05a","#62703c"] }, path:null,
    trees:{ edge:["palm",5], bush:["#5c6a34","#6f7e40","#8a9854"], broad:["#3a6a3a","#4c8446","#6aa05a"] }, siteTrees:{ land:[["bush",70],["broad",14]], lawn:[["palm",6],["broad",4]], veg:[["bush",30]] },
    siteLife:{ traffic:.6, parked:.95, strollers:1.5 },
    props:{ towels:16, umbrellas:3, chairs:2 },
    structs:{ lifeguard:1 },
    boats:{},
    animals:{ turtles:[3,6], rays:[0,1], fish:5, birds:["frigate",1], birds2:["tern",1] },
    people:{ swimmers:8, snorkelers:24, walkers:7, surfers:0 }, surf:.35,
    wx:{ clear:6, clouds:3, rain:.4 } },

  lanikai: { name:"Lanikai Beach", place:"Windward Oʻahu", site:"lanikai",
    sand:["#fbf0d8","#e8dab8","#fffaf0","#dccaa2"], sandTex:"fine",
    water:["#d0fbf0","#98f0e2","#5ad9d8","#2fb6d2","#1d86bf","#13599a"], depth:1.6, seabed:["reef","#5ea596",.45],
    layout:"straight", shoreY:[.44,.46], sandFrac:.12, headland:[0,0],
    rock:{ style:"lava", c:["#4a4038","#665a50","#2a2420"], veg:"#6a8a44" },
    veg:{ style:"naupaka", c:["#2a663a","#3a8446","#5aa058"] }, back:{ style:"yards", c:["#6aae54","#80bc62","#4a8a40"] }, path:null,
    trees:{ edge:["palm",4], broad:["#2f6a36","#428446","#64a458"] }, siteTrees:{ land:[["broad",14],["palm",9]], lawn:[["palm",3]] },
    siteLife:{ traffic:.45, parked:.5, strollers:1 },
    props:{ towels:12, umbrellas:3, chairs:4, castles:1, surfboards:1 },
    structs:{},
    boats:{ kayak:1.35, sup:.72, canoe:.23, sailboat:.14 },
    animals:{ turtles:[1,3], birds:["frigate",1], birds2:["tern",1], fish:1 },
    people:{ swimmers:10, snorkelers:2, walkers:9, surfers:0, dogs:.4 }, surf:.35,
    wx:{ clear:4, clouds:4, overcast:1, rain:1.2 } },

  makapuu: { name:"Makapuʻu Beach", place:"East Oʻahu", site:"makapuu",
    sand:["#f0dcae","#d9c290","#f9ecd0","#cbb282"], sandTex:"fine",
    water:["#a6eadc","#68d4cc","#33b6c4","#1e8cbc","#1764a3","#124686"], depth:.9, seabed:["reef","#3e7270",.35],
    layout:"cove", shoreY:[.46,.48], sandFrac:.2, headland:[0,0],
    rock:{ style:"lava", c:["#3e3632","#5e524a","#221c1a"], veg:"#7e8a46" },
    veg:{ style:"naupaka", c:["#2c6234","#3e7c40","#5e984e"] }, back:{ style:"scrub", c:["#8a8a4e","#a09e60","#6c7040"] }, path:null,
    trees:{ edge:["palm",2], bush:["#5a6834","#6e7c40","#8a9654"] }, siteTrees:{ land:[["bush",18]], veg:[["bush",8]], lawn:[["palm",3],["broad",2]] },
    siteLife:{ traffic:1, parked:.85, strollers:1 },
    props:{ towels:9, umbrellas:2, tents:2, surfboards:2 },
    structs:{ lifeguard:1 },
    boats:{},
    animals:{ whale:["humpback",1,3], dolphins:.3, turtles:[0,2], birds:["frigate",2], birds2:["tern",1.2] },
    people:{ swimmers:5, snorkelers:0, walkers:6, surfers:9 }, surf:1.7,
    wx:{ clear:4, clouds:4, overcast:1, rain:1.2 } },

  waimea: { name:"Waimea Bay", place:"North Shore · Oʻahu", site:"waimea", diver:true,
    sand:["#f3dfae","#ddc590","#fbefd0","#cdb382"], sandTex:"fine",
    water:["#a8eadc","#6ad6cc","#34b8c6","#1f8ebe","#1766a6","#124888"], depth:1, seabed:["reef","#3f7870",.3],
    layout:"cove", shoreY:[.46,.48], sandFrac:.25, headland:[0,0],
    rock:{ style:"lava", c:["#3c3430","#5c5048","#201a18"], veg:"#5f8a44" },
    veg:{ style:"naupaka", c:["#24603a","#357e44","#559a52"] }, back:{ style:"jungle", c:["#2a5a2e","#356a36","#1f4a26"] }, path:null,
    trees:{ edge:["palm",5], broad:["#2a5e2e","#3b7a3a","#5c9a4c"] }, siteTrees:{ land:[["broad",22],["palm",4]], lawn:[["palm",4],["broad",4]], veg:[["broad",10]] },
    siteLife:{ traffic:1.2, parked:.95, strollers:1 },
    props:{ towels:12, umbrellas:3, tents:3, surfboards:2, castles:1 },
    structs:{ lifeguard:1 },
    boats:{ sup:.18 },
    animals:{ whale:["humpback",0,2], dolphins:.35, turtles:[1,3], birds:["frigate",1.5], fish:1 },
    people:{ swimmers:12, snorkelers:3, walkers:8, surfers:5 }, surf:1.3,
    wx:{ clear:5, clouds:4, overcast:.6, rain:.8 } },

  pipeline: { name:"ʻEhukai · Pipeline", place:"North Shore · Oʻahu", site:"pipeline",
    sand:["#f2dcaa","#dbc28c","#faecce","#ccb07e"], sandTex:"fine",
    water:["#a2e6da","#62d0c8","#2eb2c2","#1c88ba","#1662a2","#114484"], depth:.8, seabed:["reef","#3a6c68",.6],
    layout:"straight", shoreY:[.44,.46], sandFrac:.22, headland:[0,0],
    rock:{ style:"lava", c:["#3c3430","#5c5048","#201a18"], veg:"#5f8a44" },
    veg:{ style:"naupaka", c:["#24603a","#357e44","#559a52"] }, back:{ style:"yards", c:["#5e9e4e","#74b05c","#447e3c"] }, path:null,
    trees:{ edge:["conifer",4], conifer:["#3a5a34","#4c7040","#6a8a54"], broad:["#2a5e2e","#3b7a3a","#5c9a4c"] }, siteTrees:{ land:[["palm",6],["broad",8],["conifer",4]], lawn:[["conifer",3],["palm",3]] },
    siteLife:{ traffic:1.1, parked:.95, strollers:1 },
    props:{ towels:10, umbrellas:2, tents:2, surfboards:6, chickens:2 },
    structs:{ lifeguard:1 },
    boats:{},
    animals:{ whale:["humpback",1,2], turtles:[0,2], birds:["frigate",1.2], fish:0 },
    people:{ swimmers:3, snorkelers:0, walkers:11, surfers:16 }, surf:2.1,
    wx:{ clear:5, clouds:4, overcast:.6, rain:.8 } },

  laniakea: { name:"Laniākea", place:"North Shore · Oʻahu", site:"laniakea",
    sand:["#efd9a6","#d8bf88","#f8ead0","#c8ad7a"], sandTex:"fine",
    water:["#a8e8da","#6ad2c8","#34b4c4","#1f8abc","#1764a4","#124686"], depth:.8, seabed:["reef","#3e6c62",.75],
    layout:"straight", shoreY:[.46,.48], sandFrac:.16, headland:[0,0],
    rock:{ style:"lava", c:["#3e3632","#5e524a","#221c1a"], veg:"#6a8a44" },
    veg:{ style:"naupaka", c:["#24603a","#357e44","#559a52"] }, back:{ style:"scrub", c:["#6f8a48","#83a056","#56703a"] }, path:null,
    trees:{ edge:["conifer",3], conifer:["#3a5a34","#4c7040","#6a8a54"] }, siteTrees:{ land:[["broad",8],["conifer",5],["palm",3]], veg:[["bush",8]] },
    siteLife:{ traffic:1.4, parked:1, strollers:1.2 },
    props:{ towels:5, umbrellas:1, surfboards:2, trucks:.8, chickens:1 },
    structs:{},
    boats:{ sup:.18 },
    animals:{ basking:[3,6], monk:.3, turtles:[3,6], whale:["humpback",0,2], birds:["frigate",1], fish:1 },
    people:{ swimmers:4, snorkelers:4, walkers:10, surfers:7 }, surf:1.3,
    wx:{ clear:5, clouds:4, overcast:.6, rain:.8 } },

  mokuleia: { name:"Mokulēʻia", place:"North Shore · Oʻahu", site:"mokuleia",
    sand:["#eed8a6","#d6bd8a","#f6e8cc","#c6ab7c"], sandTex:"fine",
    water:["#a4e6d8","#66d0c6","#32b2c2","#1e88ba","#1762a2","#114484"], depth:.9, seabed:["reef","#3e6c62",.6],
    layout:"straight", shoreY:[.46,.48], sandFrac:.18, headland:[0,0],
    rock:{ style:"lava", c:["#3e3632","#5e524a","#221c1a"], veg:"#6a8a44" },
    veg:{ style:"naupaka", c:["#2a5e34","#3c7a40","#5a964e"] }, back:{ style:"scrub", c:["#7a8a48","#8ea058","#5e703c"] }, path:null,
    trees:{ edge:["conifer",7], conifer:["#3a5a34","#4c7040","#6a8a54"] }, siteTrees:{ land:[["conifer",12],["broad",5],["palm",2]], veg:[["conifer",6],["bush",6]], lawn:[["conifer",3]] },
    siteLife:{ traffic:.5, parked:.5, strollers:.6 },
    props:{ towels:4, tents:2, kites:1, driftwood:2, skydivers:1.6, chickens:1 },
    structs:{},
    boats:{ kitesurf:.63, windsurf:.27 },
    animals:{ monk:.55, turtles:[1,3], whale:["humpback",1,2], dolphins:.3, birds:["frigate",1.5], birds2:["tern",.8] },
    people:{ swimmers:2, snorkelers:1, walkers:5, surfers:2, dogs:.6 }, surf:1,
    wx:{ clear:5, clouds:4, overcast:.6, rain:.6 } },

  kaanapali: { name:"Kāʻanapali Beach", place:"West Maui", site:"kaanapali", diver:true,
    sand:["#f2dcaa","#dcc28e","#fbedcd","#ceb27e"], sandTex:"fine",
    water:["#aef0e0","#70dccf","#38c0c6","#2096c0","#176caa","#12488a"], depth:1, seabed:["reef","#3f7c76",.5],
    layout:"straight", shoreY:[.44,.46], sandFrac:.2, headland:[0,0],
    rock:{ style:"lava", c:["#2e2826","#4a403c","#181412"], veg:"#7a8a44" },
    veg:{ style:"naupaka", c:["#1f5a35","#2f7a43","#4f9a52"] }, back:{ style:"urban", c:["#c4bcaa","#5aa64e","#3a7a3a"] }, path:null,
    trees:{ edge:["palm",5], broad:["#2f6a3a","#3f8a48","#64a858"] }, siteTrees:{ lawn:[["palm",9],["broad",3]], land:[["palm",8],["broad",3]] },
    siteLife:{ traffic:.8, parked:.9, strollers:1.8 },
    props:{ loungers:9, umbrellas:7, towels:10, chairs:4, beachedCat:1.4, rack:.6, torches:1, hibiscus:3 },
    structs:{ lifeguard:.5 },
    boats:{ catamaran:.72, canoe:.41, sup:.72, kayak:.27, sailboat:.27 },
    animals:{ whale:["humpback",2,4], dolphins:.45, turtles:[1,3], birds:["frigate",1], fish:2 },
    people:{ swimmers:13, snorkelers:7, walkers:12, surfers:1 }, surf:.7,
    wx:{ clear:7, clouds:3, overcast:.4, rain:.3 } },

  napili: { name:"Nāpili Bay", place:"West Maui", site:"napili",
    sand:["#f4e0b2","#dec694","#fbefd4","#d0b684"], sandTex:"fine",
    water:["#b6f2e4","#78ded2","#3ec4c8","#2298c2","#176eaa","#12488a"], depth:1, seabed:["reef","#467e74",.6],
    layout:"cove", shoreY:[.46,.48], sandFrac:.2, headland:[0,0],
    rock:{ style:"lava", c:["#2e2826","#4a403c","#181412"], veg:"#7a8a44" },
    veg:{ style:"naupaka", c:["#1f5a35","#2f7a43","#4f9a52"] }, back:{ style:"yards", c:["#62ac52","#76ba60","#4a9044"] }, path:null,
    trees:{ edge:["palm",7], broad:["#2f6a3a","#3f8a48","#64a858"] }, siteTrees:{ land:[["palm",10],["broad",5]], lawn:[["palm",6]] },
    siteLife:{ traffic:.5, parked:.85, strollers:1 },
    props:{ towels:12, umbrellas:4, chairs:5, loungers:2, castles:1, hibiscus:3 },
    structs:{},
    boats:{ sup:.45, kayak:.23 },
    animals:{ basking:[0,2], turtles:[3,6], whale:["humpback",1,2], birds:["frigate",1], fish:2 },
    people:{ swimmers:10, snorkelers:8, walkers:7, surfers:1 }, surf:.6,
    wx:{ clear:7, clouds:3, overcast:.4, rain:.3 } },

  makena: { name:"Mākena · Big Beach", place:"South Maui", site:"makena",
    sand:["#f1d9a4","#dac088","#faeacb","#cbaf7a"], sandTex:"fine",
    water:["#a8ecde","#6cd8cc","#36bcc6","#1f92be","#1768a6","#124888"], depth:.8, seabed:["reef","#3c7470",.25],
    layout:"straight", shoreY:[.42,.44], sandFrac:.25, headland:[0,0],
    rock:{ style:"lava", c:["#3a2e2a","#5a4840","#1e1816"], veg:"#7a7e44" },
    veg:{ style:"naupaka", c:["#2a5e34","#3c7a40","#5a964e"] }, back:{ style:"scrub", c:["#8a8a4c","#a29e5e","#6e703e"] }, path:null,
    trees:{ edge:["bush",6], bush:["#5c6a34","#6f7e40","#8a9854"] }, siteTrees:{ land:[["bush",30],["broad",2]], veg:[["bush",14]], park:[["bush",2]] },
    siteLife:{ traffic:.5, parked:.85, strollers:.8 },
    props:{ towels:12, umbrellas:5, tents:3, trucks:.8, surfboards:2 },
    structs:{ lifeguard:1 },
    boats:{},
    animals:{ whale:["humpback",2,3], dolphins:.3, turtles:[0,2], birds:["frigate",1.2], fish:0 },
    people:{ swimmers:7, snorkelers:0, walkers:9, surfers:7 }, surf:1.6,
    wx:{ clear:8, clouds:2, overcast:.3, rain:.2 } },

  hookipa: { name:"Hoʻokipa", place:"North Shore · Maui", site:"hookipa",
    sand:["#ecd4a0","#d4ba86","#f6e6c6","#c4a876"], sandTex:"fine",
    water:["#9ee2d6","#60ccc4","#2eaec0","#1c84b8","#155ea0","#104282"], depth:.8, seabed:["reef","#38665e",.7],
    layout:"straight", shoreY:[.46,.48], sandFrac:.14, headland:[0,0],
    rock:{ style:"lava", c:["#3a3230","#5a4e48","#1e1a18"], veg:"#6a8a44" },
    veg:{ style:"naupaka", c:["#24603a","#357e44","#559a52"] }, back:{ style:"scrub", c:["#6a8a48","#7ea056","#52703a"] }, path:null,
    trees:{ edge:["conifer",3], conifer:["#3a5a34","#4c7040","#6a8a54"] }, siteTrees:{ land:[["broad",8],["conifer",4]], lawn:[["palm",3],["broad",2]], veg:[["bush",8]] },
    siteLife:{ traffic:1.2, parked:.95, strollers:1 },
    props:{ towels:3, surfboards:3, trucks:.4 },
    structs:{ lifeguard:.7 },
    boats:{ windsurf:1.44 },
    animals:{ basking:[5,10], monk:.2, turtles:[2,4], whale:["humpback",1,2], birds:["frigate",1.2], fish:1 },
    people:{ swimmers:2, snorkelers:0, walkers:9, surfers:9 }, surf:1.6,
    wx:{ clear:4, clouds:4, overcast:1, rain:1.2 } },

  waianapanapa: { name:"Waiʻānapanapa", place:"Hāna Coast · Maui", site:"waianapanapa", zoom:.42,
    sand:["#2a2826","#1c1a19","#45413d","#141312"], sandTex:"pebbles",
    water:["#8edcd0","#58c2c0","#2ca2bc","#1c7cb4","#14589c","#0f3e7e"], depth:.7, seabed:["reef","#2c4a48",.3],
    layout:"cove", shoreY:[.48,.5], sandFrac:.1, headland:[0,0],
    rock:{ style:"lava", c:["#2a2422","#463c38","#141010"], veg:"#4a7a3a" },
    veg:{ style:"naupaka", c:["#1d5430","#2c7038","#4a8c46"] }, back:{ style:"jungle", c:["#1f4a26","#2a5c2e","#163a1e"] }, path:null,
    trees:{ edge:["broad",6], broad:["#1f4a26","#2e6430","#4a8442"] }, siteTrees:{ land:[["broad",30],["palm",3]], veg:[["broad",16]], lawn:[["palm",2],["broad",3]], rock:[["bush",4]] },
    siteLife:{ traffic:.3, parked:.8, strollers:1.4 },
    props:{ towels:3 },
    structs:{},
    boats:{},
    animals:{ turtles:[0,2], whale:["humpback",0,1], birds:["tern",1.5], birds2:["frigate",.6], fish:0 },
    people:{ swimmers:2, snorkelers:0, walkers:9, surfers:0 }, surf:1.2,
    wx:{ clear:3, clouds:4, overcast:1.5, rain:2 } },
};
const BIOME_KEYS = Object.keys(BIOMES);
// "any coast" keeps to the invented coasts; the real beaches are picked by name
const AUTO_KEYS = BIOME_KEYS.filter(k => !BIOMES[k].site);
function biomeFor(seed){ return AUTO_KEYS[Math.floor(hash2(seed, 77, 13)*AUTO_KEYS.length)]; }

// ---------- real places ----------
// sites.js holds OpenStreetMap layouts of real beaches (ocean at the top): a class grid plus buildings, roads and paths in metres.
const SITECACHE = new Map();
function siteData(id){
  if (SITECACHE.has(id)) return SITECACHE.get(id);
  let S = typeof window !== "undefined" ? window.PixelShoresSites : null;
  if (!S && typeof require === "function"){ try { S = require("./sites.js"); } catch (e) { S = null; } }
  const s = S && S[id];
  if (!s){ SITECACHE.set(id, null); return null; }
  const cols = Math.round(s.w/s.cell), rows = Math.round(s.h/s.cell), g = new Uint8Array(cols*rows);
  s.grid.forEach((row, r) => { let c = 0; row.replace(/(\d*)(\D)/g, (m, n, ch) => { n = n ? +n : 1; g.fill(ch.charCodeAt(0), r*cols + c, r*cols + c + n); c += n; return ""; }); });
  const d = Object.assign({}, s, { cols, rows, g }); SITECACHE.set(id, d); return d;
}
const SC = { sea: 126, reef: 102, fresh: 119, sand: 115, rock: 114, veg: 118, lawn: 103, land: 100, park: 80, paved: 112 };

// ---------- scene ----------
// makeScene builds a scene in one go. sceneBuilder is the same work as a generator that pauses
// between chunks, so the live wallpaper can build upcoming times of day a few milliseconds per frame.
function makeScene(seed, W, H, opts){ const g = sceneBuilder(seed, W, H, opts); let r; while (!(r = g.next()).done); return r.value; }
function* sceneBuilder(seed, W, H, opts){
  const bk = (opts.biome && opts.biome !== "auto") ? opts.biome : biomeFor(seed);
  const B = BIOMES[bk];
  const TOD = TODS[opts.tod || "midday"];
  const wxKey = (!opts.weather || opts.weather === "auto") ? (opts.weather === "auto" ? weatherFor(seed, B) : "clear") : opts.weather;
  const WX = WEATHER[wxKey] || WEATHER.clear;
  const night = TOD.lights === 2, lightsOn = TOD.lights > 0;
  const NIGHT0 = night, LIGHTS0 = lightsOn;
  const rng = mulberry32((seed*2654435761 ^ (BIOME_KEYS.indexOf(bk)+1)*40503)>>>0);
  const R = () => rng();
  const range = (a,b) => a + R()*(b-a);
  const pick = arr => arr[Math.floor(R()*arr.length)];
  const wf = W/320;
  const cnt = v => { if (!v) return 0; const x = v*wf*Math.max(1, H/300); return x < 1 ? (R() < x ? 1 : 0) : Math.round(x*(0.6 + R()*0.8)); };
  const between = a => a ? Math.round(a[0] + R()*(a[1]-a[0])*Math.max(0.6, Math.min(1.6, wf))) : 0;
  const s = 1, p = 1;
  const sd = seed % 99991;
  const N = W*H;
  const FS = Math.max(1, H/300), FQ = Math.sqrt(FS); // landscape scale: features grow with the canvas, sprites stay pixel-sized
  const col = {};
  const cs = B.sand.map(hex); col.sand = cs[0]; col.sandDark = cs[1]; col.sandLight = cs[2]; col.wet = cs[3];
  const WC = B.water.map(hex);
  col.foam = WHITE; col.caustic = mix(WC[0], WHITE, 0.6);
  const SV = TOD.sv;

  // ---- real place: sample the site grid onto the canvas ----
  const SITE = B.site ? siteData(B.site) : null;
  let siteCls = null, mpp = 1, oyM = 0, oxM = 0;
  const toPx = (xm, ym) => [(xm - oxM)/mpp, (ym - oyM)/mpp];
  if (SITE){
    // zoom in on the middle of the site, and put the back of the sand two-thirds of the way down:
    // water and beach fill the top two-thirds, roads and buildings the bottom third
    const zoom = B.zoom || 0.7, vw = SITE.w*zoom, ox = (SITE.w - vw)/2;
    mpp = vw/W; oxM = ox;
    // slide the view up or down until water and sand fill two-thirds of it (rows above the map are open sea)
    const target = B.beachShare || 0.67, vh = H*mpp, cs = SITE.cell, c0 = Math.floor(ox/cs), c1 = Math.ceil((ox + vw)/cs);
    const share = oy => { let b = 0, n = 0; for (let ym = oy; ym < oy + vh; ym += cs){ const r = Math.floor(ym/cs); for (let c=c0;c<c1;c++){ n++; if (r < 0) { b++; continue; } const ch = SITE.g[Math.min(r, SITE.rows-1)*SITE.cols + Math.min(c, SITE.cols-1)]; if (ch === SC.sea || ch === SC.reef || ch === SC.sand) b++; } } return b/n; };
    let lo = 0, hi = SITE.h - vh;   // share falls as the view moves down the map; never past the map's edges
    for (let k=0;k<24;k++){ const mid = (lo + hi)/2; if (share(mid) > target) lo = mid; else hi = mid; }
    oyM = (lo + hi)/2;
    // but never slide the beach itself off the bottom: the back of most of the sand stays in the top 88%
    const backs = [];
    for (let c=c0;c<c1;c++){ let r = 0; while (r < SITE.rows && (SITE.g[r*SITE.cols+c] === SC.sea || SITE.g[r*SITE.cols+c] === SC.reef)) r++; let r2 = r; while (r2 < SITE.rows && SITE.g[r2*SITE.cols+c] === SC.sand) r2++; if (r2 > r && r < SITE.rows) backs.push(r2*cs); }
    if (backs.length){ backs.sort((a,b) => a-b); oyM = Math.max(oyM, backs[Math.floor(backs.length*0.5)] - 0.88*vh); }
    siteCls = new Uint8Array(N);
    const jit = SITE.cell*1.3;
    for (let y=0;y<H;y++){ if ((y & 7) === 7) yield; for (let x=0;x<W;x++){
      const xm = x*mpp + oxM + (vnoise(x*0.22, y*0.22, sd+140)-0.5)*jit, ym = y*mpp + oyM + (vnoise(x*0.22, y*0.22, sd+141)-0.5)*jit;
      const r = Math.floor(ym/SITE.cell), c = clamp(Math.floor(xm/SITE.cell), 0, SITE.cols-1);
      siteCls[y*W+x] = r < 0 ? SC.sea : SITE.g[Math.min(r, SITE.rows-1)*SITE.cols + c];
    } }
  }
  const isSea = ch => ch === SC.sea || ch === SC.reef;

  // ---- shoreline ----
  const shore = new Float32Array(W);
  const sBase = range(B.shoreY[0], B.shoreY[1]);
  const bayDir = R() < 0.5 ? 1 : -1, tilt = (R()-0.5)*0.1;
  // on a real site the shore is the first solid land coming down each column (skipping specks of rock)
  if (SITE) for (let x=0;x<W;x++){ let y = 0;
    for (; y<H; y++){ const ch = siteCls[y*W+x]; if (isSea(ch) || ch === SC.fresh) continue; let ok = true; for (let k=1;k<6 && y+k<H;k++) if (isSea(siteCls[(y+k)*W+x])) { ok = false; break; } if (ok) break; }
    shore[x] = y; }
  else for (let x=0;x<W;x++){
    const u = x/W;
    let y = H*sBase + (fbm(x*0.011/FS, 3.7, sd)-0.5)*H*0.14 + Math.sin(u*Math.PI)*H*0.05*bayDir + (u-0.5)*H*tilt;
    if (B.layout === "cove") y += Math.sin(u*Math.PI)*H*0.08 - H*0.04;
    if (B.layout === "atoll") y += (fbm(x*0.006/FS, 8.1, sd)-0.5)*H*0.12;
    shore[x] = y;
  }
  const shoreAt = x => shore[clamp(Math.round(x),0,W-1)];

  // ---- rocks ----
  const shapes = [];
  const rockC = B.rock ? B.rock.c.map(hex) : null;
  if (B.rock && !SITE){
    let nh = R() < B.headland[0] ? (B.headland[1] > 1 && (B.layout === "cove" || R() < 0.4) ? 2 : 1) : 0;
    const firstSide = R() < 0.5 ? -1 : 1;
    for (let k=0;k<nh;k++){
      const side = k === 0 ? firstSide : -firstSide;
      const Rr = range(30, 48) * FS * (bk === "krabi" ? 1.3 : 1);
      const cx = side < 0 ? range(-Rr*0.2, W*0.1) : range(W*0.9, W + Rr*0.2);
      const cy = shoreAt(cx) - Rr*range(0.15, 0.4);
      shapes.push({ cx, cy, rx: Rr, ry: Rr*range(0.6,0.8), n: 0.9, f: 0.09/FS, kind:"head" });
    }
    const nb = between(B.boulders);
    for (let k=0;k<nb;k++){
      const cxc = range(W*0.05, W*0.95), cyc = shoreAt(cxc) + range(-18, 6)*FS;
      const m = 1 + Math.floor(R()*4);
      for (let j=0;j<m;j++){ const r = range(3, 11)*FQ; shapes.push({ cx: cxc + range(-14,14)*FS, cy: cyc + range(-8,8)*FS, rx: r, ry: r*range(0.75,1), n: 0.35, f: 2.2/r, kind:"boulder" }); }
    }
    const ns = between(B.stacks);
    for (let k=0;k<ns;k++){ const r = (k === 0 ? range(12,18) : range(4, 10))*FS; const cx = range(W*0.08, W*0.92); shapes.push({ cx, cy: shoreAt(cx) - range(14*FS, Math.max(16*FS, shoreAt(cx)*0.75)), rx: r, ry: r*range(0.7,1), n: 0.5, f: 2.5/r, kind:"stack" }); }
    const nk = between(B.karst);
    for (let k=0;k<nk;k++){ const r = range(10, 24)*FS; const cx = range(W*0.1, W*0.9); shapes.push({ cx, cy: shoreAt(cx) - range(22*FS, Math.max(26*FS, shoreAt(cx)*0.8)), rx: r, ry: r*range(0.65,0.95), n: 0.7, f: 1.8/r, kind:"karst" }); }
    const nbg = between(B.bergs);
    for (let k=0;k<nbg;k++){ const r = range(8, 22)*FS; const cx = range(W*0.06, W*0.94); shapes.push({ cx, cy: shoreAt(cx) - range(30*FS, Math.max(34*FS, shoreAt(cx)*0.85)), rx: r, ry: r*range(0.6,0.9), n: 0.6, f: 2/r, kind:"berg", style:"ice", float:true }); }
    const nfl = between(B.floes);
    for (let k=0;k<nfl;k++){ const r = range(2, 6)*FQ; const cx = range(W*0.03, W*0.97); shapes.push({ cx, cy: shoreAt(cx) - range(5*FS, 40*FS), rx: r, ry: r*range(0.6,1), n: 0.5, f: 2.5/r, kind:"floe", style:"ice", float:true }); }
  }
  const inRock = (x,y) => {
    for (let k=0;k<shapes.length;k++){
      const sh = shapes[k], dx = (x-sh.cx)/sh.rx, dy = (y-sh.cy)/sh.ry, d = dx*dx+dy*dy;
      if (d > 2.2) continue;
      if (d < 0.72 + (fbm(x*sh.f, y*sh.f, sd+11+(sh.cx|0))-0.5)*sh.n) return k;
    }
    return -1;
  };
  // river channel cut through the land (river mouth coasts)
  let river = null;
  if (B.river){
    const rx0 = range(W*0.3, W*0.7), rph = R()*6.28;
    const cxAt = y => rx0 + Math.sin(y*0.025/FS + rph)*W*0.05 + (fbm(y*0.02/FS, 2.2, sd)-0.5)*W*0.06;
    const mouthY = shoreAt(cxAt(shoreAt(rx0)));
    const wAt = y => (13 + 8*Math.max(0, 1 - (y - mouthY)/(H*0.3)) + 26*Math.max(0, 1 - (y - mouthY)/(14*FS))**1.5)*FQ;
    river = { cxAt, wAt, mouthX: cxAt(mouthY), mouthY, c: [hex("#6f8256"), hex("#5d7049"), hex("#8b9a6a")] };
  }

  // ---- land bands ----
  const sandEnd = new Float32Array(W), vegEnd = new Float32Array(W);
  const pathH = B.path ? 6 : 0;
  const pathY = B.path ? Math.round(H - range(12, 18)*FS) : H + 10;
  const backMin = (B.path ? 26 : 16)*FS;
  if (SITE) for (let x=0;x<W;x++){ let y = shore[x]; while (y < H && siteCls[y*W+x] === SC.sand) y++; sandEnd[x] = y; vegEnd[x] = y + 2; }
  else for (let x=0;x<W;x++){
    sandEnd[x] = Math.min(shore[x] + H*(B.sandFrac + fbm(x*0.02/FS, 9, sd)*0.1), H - backMin);
    vegEnd[x] = sandEnd[x] + (3 + fbm(x*0.1/FQ, 4, sd)*7)*FQ;
  }
  // T: 0 water, 1 sand, 2 rock, 3 veg, 4 back, 5 path, 6 road, 7 building, 8 pool
  // sub (real places): 1 lawn, 2 other land, 3 parking, 4 paving; isReef marks reef flats in the water
  const T = new Uint8Array(N), shapeOf = new Int16Array(N).fill(-1), isRiv = new Uint8Array(N), sub = new Uint8Array(N), isReef = new Uint8Array(N);
  if (SITE) for (let i=0;i<N;i++){ const ch = siteCls[i];
    if (ch === SC.sea) T[i] = 0; else if (ch === SC.reef){ T[i] = 0; isReef[i] = 1; } else if (ch === SC.fresh){ T[i] = 0; isRiv[i] = 1; }
    else if (ch === SC.sand) T[i] = 1; else if (ch === SC.rock) T[i] = 2; else if (ch === SC.veg) T[i] = 3;
    else { T[i] = 4; sub[i] = ch === SC.lawn ? 1 : ch === SC.park ? 3 : ch === SC.paved ? 4 : 2; } }
  else for (let y=0;y<H;y++){ if ((y & 3) === 3) yield; for (let x=0;x<W;x++){
    const i = y*W+x;
    const si = inRock(x,y);
    if (si >= 0){ T[i] = 2; shapeOf[i] = si; }
    else if (river && y >= shore[x] - 1 && Math.abs(x - river.cxAt(y)) < river.wAt(y)/2){ T[i] = 0; isRiv[i] = 1; }
    else if (y < shore[x]) T[i] = 0;
    else if (y < sandEnd[x]) T[i] = 1;
    else if (y < vegEnd[x]) T[i] = 3;
    else if (y >= pathY && y < pathY+pathH) T[i] = 5;
    else T[i] = 4;
  } }

  // ---- distances ----
  // exact Euclidean distance transform (Felzenszwalb & Huttenlocher): distance from each masked pixel to the nearest unmasked one
  function* chamfer(mask){
    const INF = 1e20, M = Math.max(W,H), f = new Float64Array(M), d = new Float64Array(M), v = new Int32Array(M), z = new Float64Array(M+1);
    const g = new Float64Array(N);
    for (let i=0;i<N;i++) g[i] = mask[i] ? INF : 0;
    const pass = n => {
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q=1;q<n;q++){
        let s = ((f[q]+q*q) - (f[v[k]]+v[k]*v[k])) / (2*q - 2*v[k]);
        while (s <= z[k]) { k--; s = ((f[q]+q*q) - (f[v[k]]+v[k]*v[k])) / (2*q - 2*v[k]); }
        k++; v[k] = q; z[k] = s; z[k+1] = INF;
      }
      k = 0;
      for (let q=0;q<n;q++){ while (z[k+1] < q) k++; d[q] = (q-v[k])*(q-v[k]) + f[v[k]]; }
    };
    for (let x=0;x<W;x++){ for (let y=0;y<H;y++) f[y] = g[y*W+x]; pass(H); for (let y=0;y<H;y++) g[y*W+x] = d[y]; if ((x & 127) === 127) yield; }
    for (let y=0;y<H;y++){ const o = y*W; for (let x=0;x<W;x++) f[x] = g[o+x]; pass(W); for (let x=0;x<W;x++) g[o+x] = d[x]; if ((y & 127) === 127) yield; }
    const out = new Float32Array(N);
    for (let i=0;i<N;i++) out[i] = g[i] >= INF*0.5 ? 1e9 : Math.sqrt(g[i]);
    return out;
  }
  const isWater = new Uint8Array(N), isRock = new Uint8Array(N);
  for (let i=0;i<N;i++){ isWater[i] = (T[i]===0 || (shapeOf[i] >= 0 && shapes[shapeOf[i]].float)) ? 1 : 0; isRock[i] = T[i]===2 ? 1 : 0; }
  yield;
  const dist = yield* chamfer(isWater);
  for (let y=0;y<H;y++){ if ((y & 3) === 3) yield; for (let x=0;x<W;x++){ const i=y*W+x; if (T[i]===0 && dist[i]>1e8) dist[i] = Math.max(1, shore[x]-y); } }
  const rd = yield* chamfer(isRock);
  const nearRock = new Uint8Array(N);
  const nearBerg = new Uint8Array(N), extraFoam = new Uint8Array(N);
  for (let y=0;y<H;y++) for (let x=0;x<W;x++) if (isRock[y*W+x]){ const fl = shapeOf[y*W+x] >= 0 && shapes[shapeOf[y*W+x]].float; for (let dy=-3;dy<=3;dy++) for (let dx=-3;dx<=3;dx++){ const X=x+dx, Y=y+dy; if (X>=0&&Y>=0&&X<W&&Y<H){ nearRock[Y*W+X]=1; if (fl && dx*dx+dy*dy <= 6) nearBerg[Y*W+X]=1; } } }

  // ---- water colours ----
  const base = new Uint32Array(N);
  const TH = [0, 3, 12*FQ, 26*FS, 48*FS, 80*FS].map(v => v*B.depth);
  let maxD = 0;
  const wIdx = [], wDn = [];
  const sbType = B.seabed[0], sbC = hex(B.seabed[1]), sbAmt = B.seabed[2];
  for (let y=0;y<H;y++){ if ((y & 3) === 3) yield; for (let x=0;x<W;x++){
    const i = y*W+x;
    if (T[i] !== 0) continue;
    const dn = dist[i]; if (dn > maxD) maxD = dn;
    wIdx.push(i); wDn.push(dn);
    const d2 = dn + (fbm(x*0.05/FS, y*0.05/FS, sd+3)-0.5)*12*B.depth*FS;
    let k = 0; while (k < TH.length-2 && d2 >= TH[k+1]) k++;
    const f = clamp((d2 - TH[k])/(TH[k+1]-TH[k]), 0, 1);
    let c = clamp((f-0.55)/0.45,0,1) > bay(x,y) ? WC[k+1] : WC[k];
    if (d2 > TH[5]) c = WC[5];
    const r = fbm(x*0.045/FQ, y*0.07/FQ, sd+5);
    const nr = nearRock[i] || (rd[i] < 1e8 && false);
    if (sbType === "kelp"){
      if (dn > 10*FQ && dn < 70*FS && r > 0.7 - sbAmt*0.1){ const blob = vnoise(x*0.3/FQ, y*0.3/FQ, sd+6); if (blob > 0.56) c = mix(c, sbC, blob > 0.66 ? 0.6 : (bay(x,y) < 0.5 ? 0.42 : 0.12)); if (blob > 0.55 && hash2(x,y,sd+7) < 0.02) c = [130,120,58]; }
    } else if (dn > 4 && dn < 34*B.depth*FS && (r > 0.66 - sbAmt*0.08 || (nr && r > 0.5))){
      const a = (r > 0.7 || (nr && r > 0.55)) ? 0.42 : (bay(x,y) < 0.5 ? 0.42 : 0);
      c = mix(c, sbC, a * (sbType === "grass" ? 1.1 : 1) * (1 - dn/(44*B.depth*FS)));
    } else if (dn < 30*FS && r < 0.28) c = mix(c, WHITE, 0.1);
    if (river){
      if (isRiv[i]){ const n2 = vnoise(x*0.25, y*0.06, sd+88); c = n2 > 0.66 ? river.c[2] : (n2 < 0.3 ? river.c[1] : river.c[0]); if (dn > 3*FQ && hash2(x,y,sd+93) < 0.015) c = mix(c, WHITE, 0.25); if (dn < 1.5) c = mix(c, BLACK, 0.18); }
      else { const d = Math.hypot(x - river.mouthX, (y - river.mouthY)*1.5)/(H*0.32); const a = clamp(1 - d, 0, 1); if (a > 0 && fbm(x*0.03/FQ, y*0.05/FQ, sd+89) > 0.62 - a*0.45) c = mix(c, river.c[0], a*0.7 > bay(x,y)*0.5 + 0.2 ? a*0.75 : a*0.35); }
    }
    if (isReef[i]){ const rn = vnoise(x*0.3/FQ, y*0.3/FQ, sd+142); c = mix(c, sbC, rn > 0.5 ? 0.62 : rn > 0.32 ? 0.42 : 0.22); if (hash2(x,y,sd+143) < 0.05) c = mix(c, [214,200,160], 0.35); }
    if (SITE && isRiv[i]){ const n2 = vnoise(x*0.2, y*0.2, sd+144); c = n2 > 0.6 ? [92,140,128] : [74,120,112]; }
    if (nearBerg[i]) c = mix(c, [176,226,236], 0.45);
    base[i] = pack(c);
  } }
  const waterIdx = Int32Array.from(wIdx), waterDn = Float32Array.from(wDn);
  const deepCap = Math.max(16, maxD - 6);

  // ---- land colours ----
  const vegC = B.veg.c.map(hex), backC = B.back.c.map(hex);
  const pathC = B.path === "boardwalk" ? [[176,132,88],[148,106,68],[120,86,54]] : [[221,212,196],[189,178,160],[205,196,180]];
  const rv = B.rock ? hex(B.rock.veg) : null;
  const rh = i => Math.sqrt(Math.min(rd[i], 14));
  for (let y=0;y<H;y++){ if ((y & 3) === 3) yield; for (let x=0;x<W;x++){
    const i = y*W+x, t = T[i]; if (t === 0) continue;
    let c;
    if (t === 1){
      const ld = y - shore[x], hh = hash2(x,y,sd+8);
      if (ld < 3 || (ld < 5 && bay(x,y) < (5-ld)/2.5)) c = col.wet;
      else if (B.sandTex === "pebbles"){ const h2 = hash2(x>>1, y>>1, sd+9); c = h2 < 0.2 ? col.sandDark : h2 < 0.45 ? mix(col.sand, col.sandDark, 0.5) : h2 > 0.9 ? col.sandLight : col.sand; if (hh < 0.08) c = col.sandLight; }
      else c = hh < 0.05 ? col.sandDark : hh > 0.975 ? col.sandLight : col.sand;
      if (ld >= 5 && ld < 7 && hh < 0.18) c = mix(col.sand, col.wet, 0.5);
      if (WX.wet) c = mix(c, col.wet, 0.4);
    } else if (t === 2){
      const shp = shapes[shapeOf[i]], st = (shp && shp.style) || B.rock.style, RC = st === "ice" ? ICEC : rockC;
      const edge = rd[i] <= 1;
      const L = (x>0&&y>0 ? rh(i-W-1) : 0) - (x<W-1&&y<H-1 ? rh(i+W+1) : 0);
      const n = fbm(x*0.25, y*0.25, sd+30);
      c = RC[0];
      if (st === "lava"){ c = n > 0.62 ? RC[1] : n < 0.32 ? RC[2] : RC[0]; }
      else if (st === "basalt"){ c = ((x + ((y>>1)&1)*2) % 4 === 0 || y % 3 === 0) ? mix(RC[0], RC[2], 0.4) : RC[0]; if (L > 0.2) c = RC[1]; else if (L < -0.2) c = RC[2]; }
      else if (st === "sandstone"){ const band = Math.floor(rd[i]*0.6 + n*3) % 2; c = band ? RC[0] : mix(RC[0], RC[1], 0.6); if (L > 0.25) c = RC[1]; else if (L < -0.25) c = RC[2]; }
      else if (st === "karst"){ c = vnoise(x*0.8, y*0.12, sd+33) > 0.7 ? [176,122,74] : n > 0.6 ? RC[1] : RC[0]; if (L < -0.2) c = RC[2]; }
      else if (st === "ironshore"){ c = hash2(x,y,sd+34) < 0.3 ? RC[2] : n > 0.55 ? RC[1] : RC[0]; }
      else if (st === "ice"){ if (L > 0.16) c = RC[1]; else if (L < -0.16) c = RC[2]; if (Math.abs(vnoise(x*0.18, y*0.18, sd+38)-0.5) < 0.02) c = mix(c, RC[2], 0.5); }
      else { // granite / limestone
        if (L > 0.22) c = RC[1]; else if (L < -0.22) c = RC[2];
        if (Math.abs(vnoise(x*0.12, y*0.12, sd+35)-0.5) < 0.025) c = mix(c, RC[2], 0.7);
        if (B.rock.lichen && hash2(x,y,sd+36) < 0.03) c = [214,150,60];
      }
      const vegDepth = st === "karst" ? 3 : st === "limestone" ? 5 : st === "granite" ? 9 : 6;
      if (rv && rd[i] > vegDepth && n > (st === "karst" ? 0.3 : 0.5) && st !== "ironshore" && st !== "ice") c = n > 0.62 ? mix(rv, WHITE, 0.15) : (hash2(x,y,sd+37) < 0.3 ? mix(rv, BLACK, 0.25) : rv);
      if (edge) c = st === "ice" ? [120,176,204] : mix(RC[2], BLACK, 0.2);
    } else if (t === 3 && SITE && y - sandEnd[x] > 8){
      // inland scrub on a real site: kiawe and grass, no beach-hedge flowers
      const n = vnoise(x*0.3, y*0.3, sd+20) + hash2(x,y,sd+21)*0.2, d = vnoise(x*0.08, y*0.08, sd+157);
      c = n < 0.45 ? vegC[0] : n < 0.95 ? vegC[1] : vegC[2]; if (d < 0.35) c = mix(c, backC[0], 0.55);
    } else if (t === 3){
      const st = B.veg.style;
      const n = vnoise(x*0.5, y*0.5, sd+20) + hash2(x,y,sd+21)*0.25;
      if (st === "dunegrass"){ c = (n > 0.7 && hash2(x,y,sd+22) > 0.3) ? vegC[Math.floor(hash2(x,y,sd+23)*3)] : col.sand; }
      else if (st === "scrub" || st === "fynbos"){ c = n < 0.45 ? vegC[0] : n < 0.9 ? vegC[1] : vegC[2]; if (vnoise(x*0.3,y*0.3,sd+24) < 0.25) c = mix(col.sand, vegC[2], 0.3); if (st === "fynbos" && hash2(x,y,sd+25) < 0.04) c = hash2(x,y,9) < 0.5 ? [228,120,150] : [240,200,80]; }
      else { c = n < 0.4 ? vegC[0] : n < 0.95 ? vegC[1] : vegC[2]; if (st === "naupaka" && hash2(x,y,sd+22) < 0.035) c = [245,241,230]; }
    } else if (t === 4 && sub[i] && sub[i] !== 2){
      const k = sub[i], hh = hash2(x,y,sd+145);
      if (k === 1){ c = Math.floor((x*0.35 + y)/6) % 2 ? [96,170,78] : [106,180,86]; if (hh < 0.04) c = [80,150,66]; }
      else if (k === 3) c = hh < 0.07 ? [92,94,98] : hh > 0.97 ? [60,62,66] : [80,82,86];
      else { const row = y >> 1; c = (x + (row & 1)*2) % 4 === 0 || (y & 1) ? [210,204,192] : [222,216,204]; if (hh < 0.05) c = [196,190,178]; }
    } else if (t === 4){
      const st = B.back.style;
      if (st === "urban"){ const n = vnoise(x*0.16, y*0.16, sd+29), hh = hash2(x,y,sd+146); c = n > 0.52 ? (hh < 0.35 ? backC[2] : backC[1]) : (hh < 0.06 ? mix(backC[0], BLACK, 0.08) : backC[0]); }
      else if (st === "yards"){ const n = vnoise(x*0.28, y*0.28, sd+29); c = n < 0.33 ? backC[2] : n < 0.72 ? backC[0] : backC[1]; if (hash2(x,y,sd+147) < 0.03) c = mix(c, BLACK, 0.1); }
      else if (st === "lawn"){ c = Math.floor((x*0.35 + y)/6) % 2 ? backC[0] : backC[1]; if (hash2(x,y,sd+23) < 0.03) c = backC[2]; }
      else if (st === "fields"){
        const sk = 0.12, xr = x + y*sk, yr = y - x*sk*0.6, rh = 26*FQ, row = Math.floor(yr/rh), cw = (34 + 26*hash2(row, 1, sd+80))*FQ;
        const xo = xr + hash2(row, 2, sd+80)*cw, col2 = Math.floor(xo/cw), fy = ((yr % rh) + rh) % rh, fx = ((xo % cw) + cw) % cw;
        const id = row*7919 + col2, hedge = fy < 1.6*FQ || fx < 1.6*FQ;
        if (hedge) c = (hash2(x,y,sd+82) < 0.5) ? [52,78,40] : [66,94,48];
        else { const k = Math.floor(hash2(id, 3, sd+83)*FIELDS.length); c = FIELDS[k]; if (k >= 4 && (Math.floor(fy) % 3) === 0) c = mix(c, BLACK, 0.12); else if (hash2(x,y,sd+84) < 0.04) c = mix(c, BLACK, 0.08); }
      }
      else if (st === "dunes"){
        const hgt = (a,b) => fbm(a*0.005/FQ + b*0.003, b*0.04/FQ, sd+85) + 0.25*vnoise(a*0.02/FQ, b*0.09/FQ, sd+86);
        const L = hgt(x, y-1) - hgt(x, y+1);
        c = L > 0.012 ? backC[1] : L < -0.016 ? backC[2] : backC[0];
        if (L < -0.016 && hgt(x, y-2) - hgt(x, y) > 0.012) c = mix(backC[1], WHITE, 0.25);
        if (((x*0.15 + y*1.6 + hgt(x,y)*40) % 5) < 0.8) c = mix(c, backC[2], 0.18);
      }
      else if (st === "desert"){ c = hash2(x,y,sd+26) < 0.06 ? backC[1] : backC[0]; if (vnoise(x*0.4,y*0.4,sd+27) > 0.82 && hash2(x,y,sd+28) < 0.5) c = backC[2]; }
      else if (st === "village"){ const n = vnoise(x*0.12,y*0.12,sd+29); c = n > 0.74 ? mix(backC[0], backC[2], 0.55) : (hash2(x,y,sd+29) < 0.07 ? backC[1] : backC[0]); if (n > 0.82 && hash2(x,y,sd+31) < 0.4) c = backC[2]; }
      else { const n = vnoise(x*0.35, y*0.35, sd+30); c = n < 0.4 ? backC[2] : n < 0.75 ? backC[0] : backC[1]; }
    } else {
      const ry = y - pathY;
      if (B.path === "boardwalk"){ c = (x % 3 === 0) ? pathC[1] : pathC[0]; if (ry === 0 || ry === pathH-1) c = pathC[2]; }
      else { const row = Math.floor(ry/3), joint = (x + (row%2 ? 4 : 0)) % 8 === 0 || ry % 3 === 0; c = (ry === 0 || ry === pathH-1) ? pathC[1] : joint ? mix(pathC[0], pathC[1], 0.6) : pathC[0]; }
    }
    if (WX.snowCover && t !== 5) c = mix(c, [238,242,246], WX.snowCover*(0.55 + 0.45*vnoise(x*0.2, y*0.2, sd+87)));
    base[i] = pack(c);
  } }

  // ---- layers & helpers ----
  const over = new Uint32Array(N);    // structures over water/land (piers, villas, beached boats)
  const canopy = new Uint32Array(N);  // tree crowns, drawn above moving things
  const wshade = new Uint8Array(N);   // shadows cast on water
  const occ = new Uint8Array(N);
  const emitters = [];                // {x,y,kind,...}
  const inB = (x,y) => x>=0 && y>=0 && x<W && y<H;
  const bset = (x,y,c) => { x=Math.round(x); y=Math.round(y); if (inB(x,y)) base[y*W+x] = pack(c); };
  const oset = (x,y,c) => { x=Math.round(x); y=Math.round(y); if (inB(x,y)) over[y*W+x] = pack(c); };
  const cset = (x,y,c) => { x=Math.round(x); y=Math.round(y); if (WX.snowCover) c = mix(c, [236,240,244], 0.45*WX.snowCover); if (inB(x,y)) canopy[y*W+x] = pack(c); };
  const shadeAt = (x,y,a) => { x=Math.round(x); y=Math.round(y); if (!inB(x,y)) return; const i=y*W+x; if (T[i]===0) { wshade[i] = 1; return; } base[i] = pack(mix(unpack(base[i]), SHADOW, a)); };
  const amt = TOD.amt * (WX.amt ?? 1);
  const stamp = (grid, x0, y0, colors, setter=bset) => { for (let r=0;r<grid.length;r++) for (let c=0;c<grid[r].length;c++){ const ch = grid[r][c]; if (ch==='.') continue; const cc = colors[ch]; if (cc) setter(x0+c, y0+r, cc); } };
  function freeRect(x0,y0,w,h,types,pad=1){
    x0=Math.round(x0); y0=Math.round(y0);
    if (x0<1||y0<1||x0+w>=W-1||y0+h>=H-1) return false;
    for (let y=y0-pad;y<y0+h+pad;y++) for (let x=x0-pad;x<x0+w+pad;x++){ if (!inB(x,y)) return false; const i=y*W+x; if (occ[i] || !types.includes(T[i])) return false; }
    return true;
  }
  const mark = (x0,y0,w,h) => { for (let y=Math.round(y0);y<Math.round(y0)+h;y++) for (let x=Math.round(x0);x<Math.round(x0)+w;x++) if (inB(x,y)) occ[y*W+x]=1; };
  function placeOnSand(w,h,minLd,maxFromEnd,tries=60){
    for (let k=0;k<tries;k++){
      const x = Math.floor(R()*(W-w));
      const top = shore[x] + minLd, bot = sandEnd[x] - maxFromEnd - h;
      if (bot <= top) continue;
      const y = Math.floor(top + R()*(bot-top));
      if (freeRect(x,y,w,h,[1])){ mark(x,y,w,h); return [x,y]; }
    }
    return null;
  }
  const shadowRect = (x,y,w,h,k=1) => { for (let yy=0;yy<h;yy++) for (let xx=0;xx<w;xx++) shadeAt(x+xx+SV[0]*k, y+yy+SV[1]*k, amt*0.8); };
  const roll = () => [R(), R(), R(), R()]; // pre-roll so time of day never changes the random sequence

  // ---- people on towels ----
  const LYING = [".HHH.",".KKK.","KUUUK","KKKKK",".BBB.",".K.K.",".K.K.",".K.K.",".K.K."];
  const towelsLive = [];
  function towel(x,y,fab){
    const r = roll();
    if (opts.live){ towelsLive.push({ x, y, fab, r, vis: hash2(x, y, sd+123) }); return; }
    if (night || r[0] > (WX.people ?? 1)) return;
    for (let yy=0;yy<11;yy++) for (let xx=0;xx<5;xx++) bset(x+xx, y+yy, xx%2 ? fab[0] : fab[1]);
    if (r[0] < 0.8){ const sk = SKIN[Math.floor(r[1]*SKIN.length)], suit = CLOTH[Math.floor(r[2]*CLOTH.length)];
      stamp(LYING, x, y+1, { H: HAIR[Math.floor(r[3]*HAIR.length)], K: sk, U: r[3] < 0.5 ? suit : sk, B: suit }); }
  }
  function umbrella(cx, cy, r, fab, style){
    const off = R()*6.28;
    if (night || WX.rain || WX.snow){ const nc = fab ? mix(fab[0], BLACK, 0.2) : [150,116,66]; if (style === "straw") { for (let y=-r;y<=r;y++) for (let x=-r;x<=r;x++) if (x*x+y*y <= r*r) bset(cx+x, cy+y, (Math.floor(Math.hypot(x,y)*1.2)%2) ? [206,170,104] : [182,144,82]); return; } for (let y=-1;y<=1;y++) for (let x=-1;x<=1;x++) bset(cx+x, cy+y, nc); return; }
    for (let y=-r;y<=r;y++) for (let x=-r;x<=r;x++) if (x*x+y*y <= r*r) shadeAt(cx+x+SV[0]*0.8, cy+y+SV[1]*0.8, amt);
    for (let y=-r;y<=r;y++) for (let x=-r;x<=r;x++){
      const d2 = x*x+y*y; if (d2 > r*r) continue;
      let c;
      if (style === "straw"){ const d = Math.sqrt(d2); c = (Math.floor(d*1.2) % 2) ? [206,170,104] : [182,144,82]; if (Math.floor((Math.atan2(y,x)+3.2)*r*0.9) % 3 === 0) c = mix(c, BLACK, 0.12); if (d < 1.2) c = [130,96,56]; }
      else if (style === "solid"){ c = fab[0]; if (Math.floor(((Math.atan2(y,x)+off+12.56) % 6.283)/6.283*8) % 2) c = mix(fab[0], BLACK, 0.1); }
      else { const k = Math.floor(((Math.atan2(y,x)+off+12.56) % 6.283)/6.283*8); c = k%2 ? fab[0] : fab[1]; }
      if (d2 > (r-1)*(r-1)) c = mix(c, BLACK, 0.18); else if (x+y > r*0.3) c = mix(c, BLACK, 0.08);
      bset(cx+x, cy+y, c);
    }
    if (style !== "straw") bset(cx, cy, [90,70,50]);
  }
  function lounger(x,y,c){ const r = roll(); for (let yy=0;yy<7;yy++) for (let xx=0;xx<3;xx++) shadeAt(x+xx+SV[0]*0.4, y+yy+SV[1]*0.4, amt*0.7);
    for (let yy=0;yy<7;yy++) for (let xx=0;xx<3;xx++) bset(x+xx, y+yy, (xx===0||xx===2) ? [236,236,232] : (yy < 2 ? mix(c, WHITE, 0.3) : c));
    if (!night && !WX.rain && r[0] < 0.55*(WX.people ?? 1)){ const sk = SKIN[Math.floor(r[1]*SKIN.length)]; bset(x+1, y+1, HAIR[Math.floor(r[2]*HAIR.length)]); bset(x+1, y+2, sk); bset(x+1, y+3, CLOTH[Math.floor(r[3]*CLOTH.length)]); bset(x+1, y+4, sk); bset(x+1, y+5, sk); } }

  yield;
  // ================= REAL PLACE: roads, buildings, pools, parking =================
  const boats = [];           // moving / anchored boats
  const villaLights = [];
  const lanes = [], walkways = [], parkSpots = [];
  const ST = B.siteLife || {};
  // walk a polyline in pixel space: fn(x, y, nx, ny, along) every half pixel
  function walkLine(pts, fn){ let acc = 0; for (let k=0;k<pts.length-1;k++){ const [x0,y0] = pts[k], [x1,y1] = pts[k+1], L = Math.hypot(x1-x0, y1-y0); if (L < 1e-6) continue; const ux = (x1-x0)/L, uy = (y1-y0)/L; for (let u=0; u<L; u+=0.5) fn(x0+ux*u, y0+uy*u, -uy, ux, acc+u); acc += L; } }
  // every pixel within w/2 of a polyline
  function strokeLine(pts, w, fn){ const r = w/2;
    for (let k=0;k<pts.length-1;k++){ const [ax,ay] = pts[k], [bx,by] = pts[k+1], dx = bx-ax, dy = by-ay, L2 = dx*dx+dy*dy || 1e-6;
      const x0 = Math.max(0, Math.floor(Math.min(ax,bx)-r)), x1 = Math.min(W-1, Math.ceil(Math.max(ax,bx)+r)), y0 = Math.max(0, Math.floor(Math.min(ay,by)-r)), y1 = Math.min(H-1, Math.ceil(Math.max(ay,by)+r));
      for (let y=y0;y<=y1;y++) for (let x=x0;x<=x1;x++){ let t = ((x+0.5-ax)*dx + (y+0.5-ay)*dy)/L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const qx = ax+dx*t-x-0.5, qy = ay+dy*t-y-0.5; if (qx*qx+qy*qy <= r*r) fn(x, y); } } }
  function polyPixels(pts){ let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x,y] of pts){ x0 = Math.min(x0,x); x1 = Math.max(x1,x); y0 = Math.min(y0,y); y1 = Math.max(y1,y); }
    const out = []; x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W-1, Math.ceil(x1)); y1 = Math.min(H-1, Math.ceil(y1));
    for (let y=y0;y<=y1;y++){ const py = y+0.5, xs = [];
      for (let i=0, j=pts.length-1; i<pts.length; j=i++){ const [xi,yi] = pts[i], [xj,yj] = pts[j]; if ((yi > py) !== (yj > py)) xs.push((xj-xi)*(py-yi)/(yj-yi) + xi); }
      xs.sort((a,b) => a-b); for (let k=0;k+1<xs.length;k+=2) for (let x=Math.max(x0, Math.ceil(xs[k]-0.5)); x<=Math.min(x1, Math.floor(xs[k+1]-0.5)); x++) out.push(y*W+x); }
    return out; }
  const CARC = [[236,236,232],[30,32,38],[170,176,184],[196,40,40],[40,80,150],[226,226,220],[120,124,130],[214,170,60],[60,120,90],[250,250,246]].map(c => c);
  if (SITE){
    const P = f => { const pts = []; for (let k=0;k<f.length;k+=2) pts.push(toPx(f[k], f[k+1])); return pts; };
    const px = m => m/mpp;
    // roads: sidewalks first, then asphalt, then paint
    const roads = SITE.roads.map(r => { const kind = r[0], nl = r[1]; return { kind, pts: P(r.slice(2)), w: px(kind.startsWith("major") ? Math.max(2, nl)*3.4 + 1 : kind === "minor" ? 6.4 : 4.2) }; });
    for (const rd of roads) if (rd.kind !== "service" && rd.kind !== "aisle") strokeLine(rd.pts, rd.w + px(3.4), (x,y) => { const i = y*W+x; if (T[i] === 0 || T[i] === 1 || T[i] === 6) return; T[i] = 5; base[i] = pack(hash2(x,y,sd+150) < 0.08 ? [194,190,182] : [214,210,202]); occ[i] = 1; });
    for (const rd of roads) strokeLine(rd.pts, rd.w, (x,y) => { const i = y*W+x; if (T[i] === 0) return; T[i] = 6; base[i] = pack(hash2(x,y,sd+151) < 0.06 ? [88,90,94] : [70,72,77]); occ[i] = 1; });
    const paint = (x,y,c) => { x = Math.round(x); y = Math.round(y); if (inB(x,y) && T[y*W+x] === 6) base[y*W+x] = pack(c); };
    for (const rd of roads){
      if (rd.kind === "major") walkLine(rd.pts, (x,y,nx,ny) => { paint(x+nx*0.6, y+ny*0.6, [236,196,64]); paint(x-nx*0.6, y-ny*0.6, [236,196,64]); for (const sg of [-1,1]) paint(x+nx*sg*(rd.w/2-1.2), y+ny*sg*(rd.w/2-1.2), [226,226,220]); });
      else if (rd.kind === "major1") walkLine(rd.pts, (x,y,nx,ny,a) => { if (Math.floor(a/4) % 2 === 0) paint(x, y, [226,226,220]); });
      if (rd.kind === "aisle") continue;
      // drive on the right: one lane each way unless one-way
      const ln = (pts, off) => { const q = []; for (let k=0;k<pts.length;k++){ const a = pts[Math.max(0,k-1)], b = pts[Math.min(pts.length-1,k+1)], L = Math.hypot(b[0]-a[0], b[1]-a[1]) || 1; q.push([pts[k][0] - (b[1]-a[1])/L*off, pts[k][1] + (b[0]-a[0])/L*off]); }
        const cum = [0]; for (let k=1;k<q.length;k++) cum.push(cum[k-1] + Math.hypot(q[k][0]-q[k-1][0], q[k][1]-q[k-1][1])); return { pts: q, cum, L: cum[cum.length-1], kind: rd.kind }; };
      if (rd.kind === "major1") lanes.push(ln(rd.pts, 0)); else { lanes.push(ln(rd.pts, rd.w/4)); lanes.push(ln(rd.pts.slice().reverse(), rd.w/4)); }
    }
    // footpaths and beach walks (never across the sand or the sea)
    for (const pa of SITE.paths){ const pts = P(pa.slice(1)), track = pa[0] === "track";
      strokeLine(pts, Math.max(2, px(2.4)), (x,y) => { const i = y*W+x; if (T[i] !== 3 && T[i] !== 4) return; T[i] = 5; base[i] = pack(track ? (hash2(x,y,sd+152) < 0.3 ? [190,170,130] : [176,156,118]) : (hash2(x,y,sd+152) < 0.1 ? [200,196,186] : [222,218,208])); });
      let L = 0; for (let k=1;k<pts.length;k++) L += Math.hypot(pts[k][0]-pts[k-1][0], pts[k][1]-pts[k-1][1]);
      if (L > 20){ const cum = [0]; for (let k=1;k<pts.length;k++) cum.push(cum[k-1] + Math.hypot(pts[k][0]-pts[k-1][0], pts[k][1]-pts[k-1][1])); walkways.push({ pts, cum, L }); } }
    // pools
    for (const f of SITE.pools){ const pix = polyPixels(P(f)), set = new Set(pix);
      for (const i of pix){ if (T[i] === 0) continue; const x = i % W, y = (i/W)|0, edge = !set.has(i-1) || !set.has(i+1) || !set.has(i-W) || !set.has(i+W);
        T[i] = 8; occ[i] = 1; base[i] = pack(edge ? [238,236,228] : (hash2(x,y,sd+153) < 0.12 ? [130,222,238] : (y + x) % 7 === 0 ? [96,206,230] : [80,196,226])); } }
    // parking: painted bays, most of them full in the day
    const fill = ST.parked ?? 0.75;
    for (let y=2;y<H-8;y+=9) for (let x=2;x<W-4;x+=4){ let ok = true; for (let yy=0;yy<8 && ok;yy++) for (let xx=0;xx<4;xx++){ const i = (y+yy)*W+x+xx; if (T[i] !== 4 || sub[i] !== 3 || occ[i]) { ok = false; break; } } if (!ok) continue;
      for (let yy=0;yy<8;yy++) bset(x, y+yy, [196,196,190]); mark(x, y, 4, 8);
      if (R() < fill) parkSpots.push([x+2, y+4, CARC[Math.floor(R()*CARC.length)], R()]); }
    // buildings: roofs, then the shadows they throw
    const roofCols = { house: [[150,72,56],[112,114,120],[84,118,94],[178,150,118],[214,212,204],[74,92,120],[132,96,70]], shop: [[214,206,190],[196,192,184],[226,222,212],[180,170,150]], tower: [[236,238,240],[218,222,226],[244,242,236],[206,210,214]], church: [[140,60,48]], roof: [[96,120,80],[150,110,70],[112,114,120]], shed: [[150,150,146],[120,126,120]] };
    const bOwner = new Int32Array(N).fill(-1), bLev = new Uint8Array(N), blds = [];
    const lx = -SV[0], ly = -SV[1], ll = Math.hypot(lx, ly) || 1;
    SITE.bldg.forEach((b, bi) => {
      const kind = b[0], lev = b[1], pts = P(b.slice(2)), pix = polyPixels(pts).filter(i => T[i] !== 0 && T[i] !== 6 && T[i] !== 8);
      if (pix.length < 2) return;
      const cols = roofCols[kind] || roofCols.house, rc = cols[Math.floor(hash2(bi, 7, sd+154)*cols.length)];
      for (const i of pix){ T[i] = 7; occ[i] = 1; bOwner[i] = bi; bLev[i] = Math.min(255, lev); }
      blds.push({ kind, lev, pts, pix, bi });
      const flat = kind === "tower" || kind === "shop" || kind === "shed";
      for (const i of pix){ const x = i % W, y = (i/W)|0, cx = x+0.5, cy = y+0.5;
        // nearest wall and which way it faces
        let bd = 1e9, nx = 0, ny = 0, bd2 = 1e9;
        for (let k=0;k<pts.length-1;k++){ const [ax,ay] = pts[k], [qx,qy] = pts[k+1], dx = qx-ax, dy = qy-ay, L2 = dx*dx+dy*dy || 1e-6; let t = ((cx-ax)*dx + (cy-ay)*dy)/L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(ax+dx*t-cx, ay+dy*t-cy);
          if (d < bd){ bd2 = bd; bd = d; const L = Math.sqrt(L2); nx = dy/L; ny = -dx/L; } else if (d < bd2) bd2 = d; }
        let c;
        if (flat){ c = bd < 1.2 ? mix(rc, BLACK, 0.32) : bd < 2.2 && kind === "tower" ? mix(rc, WHITE, 0.35) : rc; if (bd >= 1.2 && hash2(x>>1, y>>1, sd+155+bi) < (kind === "tower" ? 0.05 : 0.03)) c = mix(rc, BLACK, 0.3); if (bd >= 2 && hash2(x, y, sd+156+bi) < 0.02) c = [150,154,158]; }
        else { const face = (nx*lx + ny*ly)/ll; c = mix(rc, face > 0.2 ? WHITE : BLACK, face > 0.2 ? 0.14 : face < -0.2 ? 0.22 : 0.06); if (Math.abs(bd2 - bd) < 0.7 && bd > 1.5) c = mix(rc, WHITE, 0.25); if (bd < 0.8) c = mix(c, BLACK, 0.12); }
        base[i] = pack(c);
      }
      // a lift tower on tall roofs
      if (kind === "tower" && pix.length > 120){ let sx = 0, sy = 0; for (const i of pix){ sx += i % W; sy += (i/W)|0; } sx = Math.round(sx/pix.length); sy = Math.round(sy/pix.length);
        for (let yy=-2;yy<=2;yy++) for (let xx=-3;xx<=3;xx++){ const i = (sy+yy)*W+sx+xx; if (inB(sx+xx, sy+yy) && bOwner[i] === bi) base[i] = pack(yy === -2 || xx === -3 ? [244,242,236] : [176,178,180]); } }
      // windows that light up at dusk
      const nl = kind === "tower" ? Math.min(14, 2 + Math.floor(pix.length/90)) : kind === "shop" ? 2 : 1;
      for (let k=0;k<nl;k++){ const i = pix[Math.floor(R()*pix.length)]; villaLights.push({ x: i % W, y: (i/W)|0, window: true, on: R() < (kind === "house" ? 0.6 : 0.8) }); }
    });
    const shaded = new Uint8Array(N);
    for (const bd of blds){
      const hM = Math.min(bd.lev, 18)*3.3 + 1.5, ox = SV[0]*hM/(4.2*mpp)*0.7, oy = SV[1]*hM/(4.2*mpp)*0.7, L = Math.hypot(ox, oy), steps = Math.max(1, Math.ceil(L/0.7));
      const own = new Set(bd.pix), edge = bd.pix.filter(i => !own.has(i-1) || !own.has(i+1) || !own.has(i-W) || !own.has(i+W));
      const drop = (X, Y) => { X = Math.round(X); Y = Math.round(Y); if (!inB(X,Y)) return; const i = Y*W+X; if (shaded[i] || bOwner[i] === bd.bi || (bOwner[i] >= 0 && bLev[i] >= bd.lev)) return; shaded[i] = 1; shadeAt(X, Y, amt*0.9); };
      for (const i of edge){ const x = i % W, y = (i/W)|0; for (let k=1;k<=steps;k++) drop(x + ox*k/steps, y + oy*k/steps); }
      for (const i of bd.pix) drop(i % W + ox, ((i/W)|0) + oy);
      if ((bd.bi & 7) === 7) yield;
    }
    // parked cars (static)
    for (const [x, y, c] of parkSpots){ shadowRect(x-1, y-3, 3, 6, 0.4); for (let yy=-3;yy<3;yy++) for (let xx=-1;xx<=1;xx++) bset(x+xx, y+yy, (yy === -2 || yy === 1) && xx === 0 ? [46,56,70] : (yy === -2 || yy === 1) ? mix(c, BLACK, 0.4) : xx === 0 ? mix(c, WHITE, 0.12) : c); }
  }

  yield;
  // ================= STRUCTURES =================
  const S = B.structs || {};

  // pier
  if (R() < (S.pier || 0)){
    const x0 = Math.round(range(W*0.3, W*0.7)), w = 5;
    const len = Math.min(Math.round(range(34, 60)*FS), Math.max(10, shoreAt(x0) - 8));
    const y1 = Math.round(shoreAt(x0) + 4), y0 = Math.round(shoreAt(x0) - len);
    for (let y=y0;y<y1;y++) for (let x=x0;x<x0+w;x++){ shadeAt(x+SV[0]*0.5+1, y+SV[1]*0.5+2, amt); }
    for (let y=y0;y<y1;y++) for (let x=x0;x<x0+w;x++){ const c = y % 2 ? [168,124,82] : [150,108,70]; oset(x, y, (x===x0||x===x0+w-1) ? [118,84,54] : c); mark(x,y,1,1); }
    for (let y=y0-6;y<y0;y++) for (let x=x0-5;x<x0+w+5;x++){ shadeAt(x+SV[0]*0.5+1, y+SV[1]*0.5+2, amt); }
    for (let y=y0-6;y<y0;y++) for (let x=x0-5;x<x0+w+5;x++) oset(x, y, (y===y0-6||x===x0-5||x===x0+w+4) ? [118,84,54] : (y%2 ? [168,124,82] : [150,108,70]));
    const types = bk === "caribbean" ? ["panga","sailboat","rowboat","catamaranMoored"] : ["rowboat","panga"];
    for (let k=0;k<3;k++){ const side = k%2 ? 1 : -1, ty = pick(types), yy = y0 + 6 + k*12;
      if (yy < y1 - 10) boats.push({ type: ty === "catamaranMoored" ? "catamaran" : ty, x: side < 0 ? x0 - 7 : x0 + w + 6, y: yy, ang: -Math.PI/2, anchored: true, ph: R()*6 }); }
    villaLights.push({ x: x0, y: y0-6 }, { x: x0+w, y: y0-6 });
  }

  // overwater villas on a curving boardwalk
  if (R() < (S.villas || 0)){
    const x0 = range(W*0.3, W*0.7), dirX = R() < 0.5 ? -1 : 1;
    const len = Math.min(shoreAt(x0) - 10, range(H*0.35, H*0.5));
    const pts = [];
    for (let t=0;t<=1;t+=1/len){ pts.push([x0 + dirX*Math.sin(t*Math.PI*0.6)*W*0.22, shoreAt(x0) + 3 - t*len]); }
    for (const [px,py] of pts) for (let a=-1;a<=1;a++) for (let b=-1;b<=1;b++) shadeAt(px+a+SV[0]*0.5+1, py+b+SV[1]*0.5+1, amt);
    for (const [px,py] of pts) for (let a=-1;a<=1;a++) oset(px+a, py, ((Math.round(py))%2) ? [176,132,86] : [156,114,72]);
    let side = 1;
    for (let k=Math.round(len*0.25); k<pts.length-4; k+=Math.round(range(15,19))){
      const [px,py] = pts[k];
      const vx = Math.round(px + side*9), vy = Math.round(py);
      side = -side;
      const ii = clamp(vy,0,H-1)*W + clamp(vx,0,W-1);
      if (T[ii] !== 0) continue;
      for (let y=-5;y<=5;y++) for (let x=-6;x<=6;x++) shadeAt(vx+x+SV[0]*0.6+1, vy+y+SV[1]*0.6+2, amt);
      for (let a=Math.min(px,vx); a<=Math.max(px,vx); a++) oset(a, vy, [156,114,72]);
      for (let y=-5;y<=5;y++) for (let x=-6;x<=6;x++) oset(vx+x, vy+y, (y+x)%2 ? [184,140,92] : [168,126,82]);
      for (let y=1;y<=3;y++) for (let x=-4;x<=-1;x++) oset(vx+x*(-side)+(side>0?0:0), vy+y, [80,200,220]);
      for (let y=-5;y<=0;y++) for (let x=-3;x<=5;x++){ const xx = side > 0 ? x : -x; const c = (Math.abs(y+2.5) < 0.6) ? [150,110,60] : (y + x) % 2 ? [198,160,96] : [180,142,82]; oset(vx+xx, vy+y, c); }
      villaLights.push({ x: vx, y: vy+1 }, { x: vx + side*3, y: vy - 2 });
    }
    boats.push({ type: "seaplaneDock", x: pts[pts.length-1][0] + dirX*10, y: pts[pts.length-1][1] - 2, ang: Math.PI*(dirX>0?0:1), anchored: true, ph: 0, skip: R() > 0.5 });
  }

  // swim platform
  if (R() < (S.platform || 0)){
    for (let k=0;k<30;k++){ const x = Math.round(range(W*0.2,W*0.8)), y = Math.round(shoreAt(x) - range(14, 22)); const i = y*W+x; if (!inB(x,y) || T[i] !== 0 || nearRock[i]) continue;
      for (let yy=0;yy<6;yy++) for (let xx=0;xx<6;xx++) shadeAt(x+xx+SV[0]*0.3+1, y+yy+SV[1]*0.3+1, amt);
      for (let yy=0;yy<6;yy++) for (let xx=0;xx<6;xx++) oset(x+xx, y+yy, (xx===5||yy===5) ? [190,196,200] : [240,240,236]);
      if (!night){ oset(x+1, y+1, SKIN[1]); oset(x+3, y+2, SKIN[3]); oset(x+3, y+3, CLOTH[0]); }
      oset(x+2, y+6, [160,160,160]); break; }
  }

  // ocean rock pool carved into a headland
  let oceanPool = null;
  if (R() < (S.oceanPool || 0) && shapes.length){
    const pw = 22, ph = 10;
    for (let k=0;k<400 && !oceanPool;k++){
      const x = Math.floor(R()*(W-pw)), y = Math.floor(R()*(H-ph));
      let ok = true, nearW = false;
      for (let yy=-1;yy<=ph && ok;yy++) for (let xx=-1;xx<=pw;xx++){ const i=(y+yy)*W+x+xx; if (!inB(x+xx,y+yy) || T[i]!==2) { ok=false; break; } if (dist[i] === 0 && rd[i] < 5) nearW = true; }
      if (ok && nearW) oceanPool = { x, y, w: pw, h: ph };
    }
    if (oceanPool){ const { x, y, w, h } = oceanPool;
      for (let yy=-1;yy<=h;yy++) for (let xx=-1;xx<=w;xx++) bset(x+xx, y+yy, [222,216,204]);
      for (let yy=0;yy<h;yy++) for (let xx=0;xx<w;xx++) bset(x+xx, y+yy, (yy === 3 || yy === 6) && xx > 1 && xx < w-2 ? [60,140,170] : (hash2(xx,yy,3) < 0.08 ? [150,225,235] : [80,190,212]));
    }
  }

  // lighthouse on a headland
  let lighthouse = null;
  if (R() < (S.lighthouse || 0)){
    const heads = shapes.filter(s => s.kind === "head" || s.kind === "stack");
    if (heads.length){ const h = heads[0];
      for (let k=0;k<200;k++){ const x = Math.round(h.cx + (R()-0.5)*h.rx), y = Math.round(h.cy + (R()-0.5)*h.ry*0.8); if (inB(x,y) && T[y*W+x]===2 && rd[y*W+x] > 4){ lighthouse = { x, y }; break; } }
    }
    if (lighthouse){ const { x, y } = lighthouse;
      for (let k=0;k<14;k++) for (let a=-1;a<=1;a++) shadeAt(x + SV[0]*k/3.5 + a, y + SV[1]*k/3.5, amt);
      for (let yy=-3;yy<=3;yy++) for (let xx=-3;xx<=3;xx++){ const d = xx*xx+yy*yy; if (d > 10) continue; bset(x+xx, y+yy, d <= 2 ? [196,52,44] : d <= 5 ? [60,60,64] : [244,242,236]); }
    }
  }

  // lifeguard tower + flags
  let flags = [];
  if (R() < (S.lifeguard || 0)){
    const spot = placeOnSand(6, 6, 6, 4);
    if (spot){ const [x,y] = spot; shadowRect(x, y, 6, 6, 1.6);
      for (let yy=0;yy<6;yy++) for (let xx=0;xx<6;xx++) bset(x+xx, y+yy, yy < 3 ? [214,58,48] : [242,200,64]);
      bset(x+2, y+4, SKIN[2]); bset(x+3, y+4, [214,58,48]);
      const fx = x + 3; flags = [[fx - Math.round(range(24,40)), Math.round(shoreAt(fx-30) + 6)], [fx + Math.round(range(24,40)), Math.round(shoreAt(fx+30) + 6)]];
    }
  }

  // beach bar
  if (R() < (S.bar || 0)){
    const spot = placeOnSand(18, 11, 12, 1);
    if (spot){ const [x,y] = spot; shadowRect(x, y, 18, 11, 1.5);
      for (let yy=0;yy<11;yy++) for (let xx=0;xx<18;xx++){ const c = yy === 5 ? [150,110,60] : (xx + (yy<5?0:1)) % 2 ? [204,166,98] : [184,146,84]; bset(x+xx, y+yy, c); }
      for (let xx=1;xx<18;xx+=3){ bset(x+xx, y+12, [120,86,54]); villaLights.push({ x: x+xx, y: y-1, string: true }); }
    }
  }

  // research station on the snow
  if (R() < (S.station || 0)){
    const cx0 = range(W*0.2, W*0.8), n = 4 + Math.floor(R()*4);
    for (let k=0;k<n;k++){
      const w = Math.round(range(8, 15)*FQ), h = Math.round(range(6, 9)*FQ), c = pick([[200,62,44],[226,140,44],[60,92,140],[214,206,188]]);
      const x = Math.round(cx0 + range(-40, 40)*FQ), xi = clamp(x,0,W-1), y = Math.round(vegEnd[xi] + range(6, 40)*FQ);
      if (!freeRect(x, y, w, h, [4], 1)) continue;
      mark(x, y, w, h); shadowRect(x, y, w, h, 0.6);
      for (let yy=0;yy<h;yy++) for (let xx=0;xx<w;xx++) bset(x+xx, y+yy, (yy===0||xx===0) ? mix(c,WHITE,0.2) : (yy===h-1||xx===w-1) ? mix(c,BLACK,0.25) : c);
      villaLights.push({ x: x + (w>>1), y: y + h, window: true, on: true });
    }
  }

  // shipwreck rusting in the surf
  if (R() < (S.wreck || 0)){
    const x0 = range(W*0.25, W*0.75), L = range(44, 60)*FQ, Bw = range(9, 12)*FQ, ang = range(-0.6, 0.6) + (R() < 0.5 ? 0 : Math.PI);
    const y0 = shoreAt(x0) - range(4, 12)*FS, ca = Math.cos(ang), sa = Math.sin(ang), rad = L/2 + Bw + 4;
    for (let yy=-rad; yy<=rad; yy++) for (let xx=-rad; xx<=rad; xx++){
      const u = xx*ca + yy*sa, v = -xx*sa + yy*ca, un = u/(L/2);
      const X = Math.round(x0+xx), Y = Math.round(y0+yy); if (!inB(X,Y)) continue;
      const hw = Math.abs(un) > 1.05 ? -1 : Bw/2 * (un > 0.5 ? Math.sqrt(Math.max(0, 1 - ((un-0.5)/0.5)**2)) : 1);
      if (Math.abs(v) > hw){ if (T[Y*W+X] === 0 && Math.abs(v) < Math.max(hw,0) + 3 && Math.abs(un) < 1.15) extraFoam[Y*W+X] = 1; continue; }
      let c;
      if (Math.abs(v) > hw - 1.3) c = hash2(X,Y,sd+96) < 0.3 ? [168,96,56] : [118,64,42];
      else if ((un < -0.55 && hash2(X,Y,sd+95) < 0.55) || vnoise(X*0.25, Y*0.25, sd+97) > 0.68) continue;
      else if (Math.round(u) % Math.max(3, Math.round(4*FQ)) === 0) c = [96,56,38];
      else c = hash2(X,Y,sd+98) < 0.2 ? [150,90,58] : [132,80,52];
      over[Y*W+X] = pack(c);
    }
  }

  yield;
  // ================= PROPS =================
  const Pr = B.props || {};
  const An = B.animals || {};
  // a Hawaiian monk seal asleep on the sand inside a volunteers' rope ring
  const monks = [];
  if (An.monk && R() < An.monk){
    for (let j=0;j<120;j++){ const x = Math.round(range(W*0.1, W*0.9)), xi = clamp(x,0,W-1), span = sandEnd[xi] - shore[xi]; if (span < 10) { R(); continue; }
      const y = Math.round(shore[xi] + range(3, Math.max(4, span*0.5))), rr = 13;
      if (!freeRect(x-rr, y-rr, 2*rr, 2*rr, [0,1], 0)) { continue; }
      for (let yy=-rr;yy<=rr;yy++) for (let xx=-rr;xx<=rr;xx++) if (xx*xx+yy*yy <= rr*rr && inB(x+xx,y+yy)) occ[(y+yy)*W+x+xx] = 1;
      for (let a=0;a<6.283;a+=0.5/rr){ const X = Math.round(x + Math.cos(a)*rr), Y = Math.round(y + Math.sin(a)*rr*0.8); if (inB(X,Y) && T[Y*W+X] === 1) base[Y*W+X] = pack(Math.round(a*rr/0.5) % 14 === 0 ? [110,80,50] : [236,226,200]); }
      const sx = x - 4, sy = Math.round(y + rr*0.8) + 1; for (let xx=0;xx<4;xx++) for (let yy=0;yy<2;yy++) bset(sx+xx, sy+yy, yy === 0 ? [214,52,48] : [246,244,238]);
      monks.push([x, y]); break; }
  }
  // green sea turtles (honu) hauled out to bask, roped off, with a few people watching
  const baskers = [];
  for (let k=0, n=between(An.basking); k<n; k++){
    for (let j=0;j<60;j++){ const x = Math.round(range(W*0.06, W*0.94)), xi = clamp(x,0,W-1); if (sandEnd[xi] - shore[xi] < 8) continue; const y = Math.round(shore[xi] + range(2, 7));
      if (!freeRect(x-4, y-4, 9, 9, [1], 0)) continue; mark(x-5, y-5, 11, 12);
      baskers.push({ x, y, ang: -Math.PI/2 + range(-0.7, 0.7), ph: R()*6.28, fans: R() < 0.7 ? [pick(CLOTH), pick(SKIN), pick(HAIR), pick(CLOTH), pick(SKIN), R()] : null }); break; }
  }
  // beached catamaran
  if (R() < (Pr.beachedCat || 0)){
    const hl = 26, gap = 7, hw = 3;
    for (let k=0;k<40;k++){
      const x = Math.floor(W*0.15 + R()*W*0.7), y = Math.round(shore[x] + 1);
      if (freeRect(x,y,gap+hw*2,hl,[1])){ mark(x,y,gap+hw*2,hl);
        for (const hx of [x, x+gap+hw]) shadowRect(hx, y+2, hw, hl-2, 0.5);
        for (const hx of [x, x+gap+hw]) for (let yy=0;yy<hl;yy++) for (let xx=0;xx<hw;xx++){ if (yy < 2 && (xx===0 || xx===hw-1)) continue; bset(hx+xx, y+yy, xx===hw-1 ? [200,204,210] : [244,244,240]); }
        for (let yy=4; yy<14; yy++) for (let xx=x+hw; xx<x+hw+gap; xx++) bset(xx, y+yy, (xx+yy)%2 ? [70,82,92] : [104,118,128]);
        for (let yy=14; yy<21; yy++) for (let xx=x+hw; xx<x+hw+gap; xx++) bset(xx, y+yy, [233,230,223]);
        break; }
    }
  }
  // beached boats (longtails / pangas), bows into the water
  for (const [key, ty] of [["longtailsBeached","longtail"],["pangasBeached","panga"]]){
    const n = cnt(Pr[key]);
    for (let k=0;k<n;k++){ const x = Math.round(range(W*0.08, W*0.92)); const y = Math.round(shoreAt(x) + 2);
      if (!freeRect(x-3, y-4, 7, 14, [1,0], 0)) { R(); continue; }
      mark(x-3, y-4, 7, 14);
      boats.push({ type: ty, x, y: y + 2, ang: -Math.PI/2 + range(-0.25, 0.25), anchored: true, beached: true, ph: R()*6 }); }
  }
  // board rack
  if (R() < (Pr.rack || 0)){
    const nb = 4 + Math.floor(R()*4), bw = 3, bl = 15, spot = placeOnSand(nb*4, bl, 8, 2);
    if (spot) for (let b=0;b<nb;b++){ const c = pick(CLOTH); shadowRect(spot[0]+b*4, spot[1], bw, bl, 0.3);
      for (let yy=0;yy<bl;yy++) for (let xx=0;xx<bw;xx++){ if ((yy===0||yy===bl-1) && (xx===0||xx===bw-1)) continue; bset(spot[0]+b*4+xx, spot[1]+yy, xx===0 ? mix(c,WHITE,0.35) : c); } }
  }
  // umbrellas (random colourful) with towels
  for (let u=0, n=cnt(Pr.umbrellas); u<n; u++){
    const r = Math.round(range(5, 7)), spot = placeOnSand(r*2+1, r*2+1, 8, 2); if (!spot) continue;
    const cx = spot[0]+r, cy = spot[1]+r, f1 = pick(FABRIC), f2 = pick(FABRIC);
    const tx = cx + r - 2, ty = cy - 2;
    if (freeRect(tx, ty, 5, 11, [1])) { mark(tx,ty,5,11); towel(tx, ty, f2); }
    umbrella(cx, cy, r, f1, "stripe");
  }
  // palapas (straw umbrellas) in a loose row with loungers
  if (Pr.palapas){
    const n = cnt(Pr.palapas), rowLd = range(10, 16);
    let x = range(10, 40);
    for (let k=0;k<n*2 && x < W-12;k++){
      const r = 5, cy = Math.round(shoreAt(x) + rowLd + r + range(-2,2)), cx = Math.round(x);
      if (cy + 10 < sandEnd[clamp(cx,0,W-1)] && freeRect(cx-r, cy-r, 2*r+1, 2*r+9, [1], 0)){
        mark(cx-r, cy-r, 2*r+1, 2*r+9);
        const lc = pick(CLOTH); lounger(cx-4, cy+2, lc); lounger(cx+1, cy+2, lc);
        umbrella(cx, cy, r, null, "straw");
      } else { R(); }
      x += range(16, 30);
    }
  }
  // lido: neat rows of matching umbrellas and loungers
  if (Pr.lido){
    const blocks = [];
    let x = range(6, 20);
    while (x < W - 30){ const w = range(40, 90); blocks.push([x, Math.min(W-6, x+w), pick(FABRIC), pick(["solid","stripe"])]); x += w + range(10, 30); }
    for (const [x0, x1, fab, style] of blocks){
      for (let row=0; row<4; row++){
        for (let xx=x0; xx<x1; xx+=10){
          const cx = Math.round(xx), cy = Math.round(shoreAt(cx) + 9 + row*11);
          if (cy + 10 >= sandEnd[clamp(cx,0,W-1)]) continue;
          if (!freeRect(cx-4, cy-4, 9, 12, [1], 0)) continue;
          mark(cx-4, cy-4, 9, 12);
          lounger(cx-3, cy+1, fab[0]); lounger(cx+1, cy+1, fab[0]);
          umbrella(cx, cy, 4, fab, style);
        }
      }
    }
  }
  for (let k=0, n=cnt(Pr.towels); k<n; k++){ const spot = placeOnSand(5, 11, 7, 1); if (spot) towel(spot[0], spot[1], pick(FABRIC)); }
  for (let k=0, n=cnt(Pr.loungers); k<n; k++){ const spot = placeOnSand(8, 8, 8, 2); if (spot){ const c = pick(CLOTH); lounger(spot[0], spot[1], c); lounger(spot[0]+4, spot[1], c); } }
  for (let k=0, n=cnt(Pr.chairs); k<n; k++){ const spot = placeOnSand(4, 8, 8, 1); if (!spot) continue; const fab = pick(FABRIC); shadowRect(spot[0], spot[1], 4, 8, 0.5);
    for (let yy=0;yy<8;yy++) for (let xx=0;xx<4;xx++) bset(spot[0]+xx, spot[1]+yy, (xx===0||xx===3) ? [235,235,230] : (yy%2 ? fab[0] : fab[1])); }
  for (let k=0, n=cnt(Pr.castles); k<n; k++){ const w = 7, spot = placeOnSand(w, w, 4, 6); if (!spot) continue; const cx = spot[0]+3.5, cy = spot[1]+3.5;
    for (let y=-4;y<4;y++) for (let x=-4;x<4;x++){ const d = Math.hypot(x+0.5,y+0.5); if (d > 2.6 && d <= 3.6) bset(cx+x, cy+y, col.wet); else if (d < 1.8) bset(cx+x, cy+y, (Math.abs(x)+Math.abs(y)) < 1 ? col.sandLight : col.sandDark); } }
  for (let k=0, n=cnt(Pr.surfboards); k<n; k++){ const spot = placeOnSand(3, 9, 8, 2); if (!spot) continue; const c = pick(CLOTH); for (let yy=0;yy<9;yy++) for (let xx=0;xx<3;xx++){ if ((yy===0||yy===8)&&(xx!==1)) continue; bset(spot[0]+xx, spot[1]+yy, xx===1 && yy>1 && yy<7 ? mix(c,WHITE,0.4) : c); } }
  for (let k=0, n=cnt(Pr.hammocks); k<n; k++){ const spot = placeOnSand(10, 4, 12, 1); if (!spot) continue; const c = pick(FABRIC); for (let xx=0;xx<10;xx++) for (let yy=1;yy<3;yy++) bset(spot[0]+xx, spot[1]+yy, xx<2||xx>7 ? [120,90,60] : (xx%2 ? c[0] : c[1])); }
  // driftwood
  for (let k=0, n=cnt(Pr.driftwood); k<n; k++){
    const len = range(6, 18), w = range(1.2, 2.4), a = range(-0.6, 0.6) + (R()<0.5 ? 0 : Math.PI/2*0.3);
    const x = range(10, W-10), y = shoreAt(x) + range(H*0.08, H*B.sandFrac);
    const ca = Math.cos(a), sa = Math.sin(a);
    if (!inB(Math.round(x), Math.round(y)) || T[Math.round(y)*W+Math.round(x)] !== 1) continue;
    for (let u=-len/2; u<=len/2; u+=0.5) for (let v=-w/2; v<=w/2; v+=0.5) shadeAt(x+ca*u-sa*v+SV[0]*0.3, y+sa*u+ca*v+SV[1]*0.3, amt*0.8);
    for (let u=-len/2; u<=len/2; u+=0.5) for (let v=-w/2; v<=w/2; v+=0.5){ const end = Math.abs(u) > len/2-1; bset(x+ca*u-sa*v, y+sa*u+ca*v, end ? [150,140,124] : v > 0 ? [176,168,152] : [214,206,190]); }
  }
  // a row of beach huts along the back of the sand
  if (Pr.huts){
    const hw = Math.round(7*FQ), hh = Math.round(8*FQ), cols = [[214,86,80],[90,150,200],[240,200,80],[120,180,130],[236,236,230],[230,150,170],[80,110,170]];
    for (let x = range(8, 30); x < W - hw; x += hw + 2){
      const X = Math.round(x), xi = clamp(X,0,W-1), y = Math.round(sandEnd[xi] - hh - 3), c = cols[Math.floor(R()*cols.length)];
      if (vnoise(x*0.01, 3, sd+99) < 0.3 || !freeRect(X, y, hw, hh, [1], 0)) continue;
      mark(X, y, hw, hh); shadowRect(X, y, hw, hh, 0.5);
      for (let yy=0;yy<hh;yy++) for (let xx=0;xx<hw;xx++) bset(X+xx, y+yy, yy < hh/2 ? mix(c, WHITE, 0.15) : (yy === hh-1 ? mix(c, BLACK, 0.3) : mix(c, BLACK, 0.12)));
      for (let xx=0;xx<hw;xx++) bset(X+xx, y + Math.floor(hh/2), [240,240,236]);
    }
  }
  // 4x4 tracks running along the beach
  if (Pr.tracks){
    const off = H*B.sandFrac*range(0.35, 0.6), ph = R()*6.28;
    for (let x=0;x<W;x++){ const y = shore[x] + off + Math.sin(x*0.012/FQ + ph)*8*FQ;
      for (const d of [0, 4*FQ]){ const Y = Math.round(y + d); if (inB(x,Y) && T[Y*W+x] === 1 && bay(x,Y) < 0.8) base[Y*W+x] = pack(mix(unpack(base[Y*W+x]), col.sandDark, 0.6)); } }
  }
  // fire pits
  const firepits = [];
  for (let k=0, n=cnt(Pr.firepits); k<n; k++){ const spot = placeOnSand(9, 9, 14, 3); if (!spot) continue; const cx = spot[0]+4, cy = spot[1]+4; const r = roll();
    for (let y=-3;y<=3;y++) for (let x=-3;x<=3;x++){ const d = x*x+y*y; if (d >= 6 && d <= 10) bset(cx+x, cy+y, hash2(x,y,4) < 0.5 ? [120,116,110] : [150,146,140]); else if (d < 6) bset(cx+x, cy+y, [60,52,46]); }
    if (lightsOn){ for (let j=0;j<4;j++){ const a = j*1.57 + r[0]; bset(cx + Math.cos(a)*5.5, cy + Math.sin(a)*5.5, SKIN[j%5]); } } firepits.push([cx,cy]); }
  // starfish
  for (let k=0, n=cnt(Pr.starfish)*6; k<n; k++){ const x = Math.round(range(4,W-4)); const y = Math.round(shoreAt(x) + range(0.5, 3)); if (!inB(x,y) || T[y*W+x] !== 1) continue; const c = R() < 0.5 ? [214,96,52] : [150,70,140]; bset(x,y,c); bset(x-1,y,c); bset(x+1,y,c); bset(x,y-1,c); bset(x,y+1,c); }
  // flags
  for (const [fx,fy] of flags){ if (!inB(fx,fy)) continue; bset(fx, fy, [90,90,90]); bset(fx, fy+1, [90,90,90]); }
  // hibiscus
  for (let k=0, n=cnt(Pr.hibiscus); k<n; k++){
    const x = Math.floor(R()*W), r = Math.round(range(2.5, 4.5)), y = Math.round(vegEnd[x] + r + 2 + R()*Math.max(1, pathY - vegEnd[x] - 2*r - 4));
    if (y + r >= pathY) continue;
    if (SITE && (!inB(x,y) || occ[y*W+x] || (T[y*W+x] !== 3 && T[y*W+x] !== 4) || sub[y*W+x] === 3)) continue;
    const fl = pick([[226,62,74],[245,180,60],[242,120,170]]);
    for (let yy=-r;yy<=r;yy++) for (let xx=-r;xx<=r;xx++) if (xx*xx+yy*yy<=r*r) shadeAt(x+xx+SV[0]*0.5, y+yy+SV[1]*0.5, amt*0.8);
    for (let yy=-r;yy<=r;yy++) for (let xx=-r;xx<=r;xx++){ if (xx*xx+yy*yy>r*r) continue; const h = hash2(x+xx,y+yy,sd+40); bset(x+xx, y+yy, h < 0.12 ? fl : h < 0.55 ? vegC[0] : vegC[1]); }
  }
  // tiki torches along the path
  const torches = [];
  if (Pr.torches && SITE){ for (const wy of walkways){ let next = range(4, 24); walkLine(wy.pts, (x,y,nx,ny,a) => { if (a < next) return; next = a + 32; const X = Math.round(x + nx*2), Y = Math.round(y + ny*2); if (!inB(X,Y) || (T[Y*W+X] !== 4 && T[Y*W+X] !== 3 && T[Y*W+X] !== 5)) return; const se = sandEnd[X]; if (Y < se - 2 || Y - se > 26*FQ) return; torches.push([X,Y]); bset(X,Y,[90,60,34]); bset(X,Y-1,[90,60,34]); }); } }
  else if (Pr.torches){ for (let x = Math.round(range(10, 30)); x < W; x += 34){ const y = pathY - 2; if (inB(x,y) && T[y*W+x] === 4){ torches.push([x,y]); bset(x,y,[90,60,34]); bset(x,y-1,[90,60,34]); } } }

  // pop-up canopy tents: families camped out for the day, on the sand or the park lawn
  const camps = [];
  for (let k=0, n=cnt(Pr.tents); k<n; k++){
    let spot = R() < 0.6 ? placeOnSand(9, 9, 12, 2) : null;
    if (!spot && SITE) for (let j=0;j<120;j++){ const x = Math.floor(R()*(W-10)), y = Math.floor(R()*(H-10)); if (sub[(y+4)*W+x+4] === 1 && freeRect(x, y, 9, 9, [4], 1)){ mark(x, y, 9, 9); spot = [x, y]; break; } }
    if (!spot) continue;
    const [x, y] = spot, c = pick([[46,110,190],[230,232,228],[56,140,90],[214,70,60],[240,190,60],[40,60,110]]);
    shadowRect(x, y, 8, 8, 1.3);
    for (let yy=0;yy<8;yy++) for (let xx=0;xx<8;xx++) bset(x+xx, y+yy, (xx === yy || xx === 7-yy) ? mix(c, WHITE, 0.28) : (xx === 0 || yy === 0) ? mix(c, WHITE, 0.12) : (xx === 7 || yy === 7) ? mix(c, BLACK, 0.25) : c);
    camps.push({ x, y, ppl: [0,1,2].map(() => [pick(SKIN), pick(CLOTH), pick(HAIR), R()]), cooler: pick([[230,230,226],[60,110,190],[214,60,50]]) });
  }
  // food trucks parked by the road, with a queue and picnic tables
  const trucks = [];
  if (SITE) for (let k=0, n=cnt(Pr.trucks); k<n; k++){
    for (let j=0;j<400;j++){ const x = Math.floor(R()*(W-12)), y = Math.floor(R()*(H-16)); if (!freeRect(x, y, 12, 14, [4,5], 0)) continue;
      let road = false; for (let yy=0;yy<14 && !road;yy+=3) for (let xx=-5;xx<17;xx++){ const X = x+xx, Y = y+yy; if (inB(X,Y) && T[Y*W+X] === 6) { road = true; break; } } if (!road) continue;
      mark(x, y, 12, 14); const c = pick([[244,196,60],[226,90,64],[90,170,214],[248,248,244],[120,190,110],[236,120,170]]);
      shadowRect(x, y, 5, 13, 0.8);
      for (let yy=0;yy<13;yy++) for (let xx=0;xx<5;xx++) bset(x+xx, y+yy, yy < 3 ? (yy === 1 && xx > 0 && xx < 4 ? [44,54,68] : [236,236,232]) : (xx === 0 || xx === 4) ? mix(c, BLACK, 0.2) : (yy % 4 === 0 ? mix(c, WHITE, 0.3) : c));
      for (let yy=4;yy<12;yy++) bset(x+5, y+yy, yy % 2 ? [214,52,48] : [246,244,238]);
      for (let yy=0;yy<3;yy++) for (let xx=0;xx<4;xx++) bset(x+8+xx, y+9+yy, yy === 1 ? [140,100,62] : [118,84,52]);
      trucks.push({ x, y, q: [0,1,2,3].map(() => [pick(SKIN), pick(CLOTH), pick(HAIR), R()]) }); break; }
  }
  // feral chickens scratching about the lawns
  const chickens = [];
  if (SITE) for (let k=0, n=cnt(Pr.chickens); k<n; k++){ for (let j=0;j<80;j++){ const x = Math.floor(R()*W), y = Math.floor(R()*H), i = y*W+x; if (T[i] === 4 && sub[i] !== 3 && !occ[i]){ const flock = 1 + Math.floor(R()*3); for (let f=0;f<flock;f++) chickens.push({ x: x + range(-4,4), y: y + range(-3,3), ph: R()*6.28, c: pick([[150,74,40],[110,60,36],[236,232,220],[60,46,40]]) }); break; } } }
  // skydivers drifting down from the airfield
  const chutes = [];
  for (let k=0, n=cnt(Pr.skydivers); k<n; k++) chutes.push({ x0: range(W*0.1, W*0.9), ph: R()*60, per: range(50, 80), c: pick(FABRIC), drift: range(-3, 3) });

  yield;
  // ================= VILLAGES =================
  if (B.back.style === "village"){
    const style = B.back.house;
    const vx0 = R() < 0.5 ? -8 : W*0.28, vx1 = vx0 + W*0.8;
    const houses = [];
    for (let row=0; row<40; row++){
      let x = vx0 + range(0, 6), any = false;
      while (x < vx1){
        const w = Math.round(range(6, 13)*FQ), h = Math.round(range(6, 9)*FQ);
        const hx = Math.round(x), xi = clamp(hx,0,W-1);
        const y = Math.round(vegEnd[xi] + 3 + row*11*FQ + range(-1, 1));
        x += w + range(1, 4)*FQ;
        if (y < H) any = true;
        if (vnoise(xi*0.025, y*0.025, sd+60) < 0.3) continue;
        houses.push([hx, y, w, h]);
      }
      if (!any) break;
    }
    for (const [x, y, w, h] of houses){
      if (!freeRect(x, y, w, h, [4], 0)) continue;
      mark(x, y, w, h);
      shadowRect(x, y, w, h, 0.45);
      const r = roll();
      for (let yy=0;yy<h;yy++) for (let xx=0;xx<w;xx++){
        let c;
        if (style === "cyclades"){ c = (yy === h-1 || xx === w-1) ? [208,204,196] : [248,246,240]; if ((yy === 0 || xx === 0) && r[0] < 0.5) c = [232,230,224]; }
        else { if (r[0] < 0.65){ const ridge = w >= h ? Math.abs(yy - (h-1)/2) < 0.6 : Math.abs(xx - (w-1)/2) < 0.6; const half = w >= h ? yy < h/2 : xx < w/2; c = ridge ? [226,140,96] : half ? ((w>=h ? xx : yy) % 2 ? [196,98,64] : [182,88,58]) : ((w>=h ? xx : yy) % 2 ? [168,80,52] : [156,72,48]); }
          else c = (yy === h-1 || xx === w-1) ? mix(pick2(r[1]), BLACK, 0.15) : pick2(r[1]); }
        bset(x+xx, y+yy, c);
      }
      if (style === "cyclades" && r[1] < 0.25){ const dr = Math.min(w,h)/2 - 0.5, dcx = x + w/2 - 0.5, dcy = y + h/2 - 0.5;
        for (let yy=-dr;yy<=dr;yy++) for (let xx=-dr;xx<=dr;xx++){ const d = xx*xx+yy*yy; if (d <= dr*dr) bset(dcx+xx, dcy+yy, (xx+yy < -dr*0.4) ? [96,150,224] : [44,96,182]); } }
      if (style === "cyclades" && r[2] < 0.4){ bset(x + Math.floor(r[3]*w), y + h, [44,96,182]); }
      if (r[2] > 0.7) for (let j=0;j<3;j++) bset(x - 1 + j, y + h + 1, [214,60,140]);
      villaLights.push({ x: x + Math.floor(w/2), y: y + h, window: true, on: r[3] < 0.6 });
    }
    function pick2(v){ return [[240,212,150],[236,186,160],[250,238,214],[214,160,120]][Math.floor(v*4)]; }
  }

  yield;
  // ================= TREES =================
  const palms = [];
  const TB = B.trees || {};
  const TS = Math.min(1.5, FQ);
  function treeShadow(pix, h){ const seen = new Set(); for (const [x,y] of pix){ const X = Math.round(x+SV[0]*h), Y = Math.round(y+SV[1]*h), k = Y*W+X; if (seen.has(k)) continue; seen.add(k); shadeAt(X, Y, amt); } }
  function broadTree(cx, cy, r, cols){
    const pix = []; const ph = R()*6.28;
    for (let y=-r-1;y<=r+1;y++) for (let x=-r-1;x<=r+1;x++){ const a = Math.atan2(y,x), d = Math.hypot(x,y); if (d < r*(0.82 + 0.22*Math.sin(a*5+ph)*Math.cos(a*3))) pix.push([cx+x, cy+y, x, y]); }
    treeShadow(pix, 1.3 + r*0.12);
    for (const [X,Y,x,y] of pix){ const l = (x+y)/r; let c = l < -0.5 ? cols[2] : l > 0.55 ? cols[0] : cols[1]; if (vnoise(X*0.5, Y*0.5, sd+70) > 0.68) c = mix(c, cols[2], 0.6); if (vnoise(X*0.5, Y*0.5, sd+71) < 0.2) c = mix(c, cols[0], 0.6); cset(X, Y, c); }
  }
  function conifer(cx, cy, r, cols){
    const pix = [], k = 9 + Math.floor(R()*4), ph = R()*6.28;
    for (let y=-r-1;y<=r+1;y++) for (let x=-r-1;x<=r+1;x++){ const a = Math.atan2(y,x), d = Math.hypot(x,y); const spike = Math.pow(Math.abs(Math.cos((a+ph)*k/2)), 3); if (d < r*(0.5 + 0.5*spike) || d < 1.5) pix.push([cx+x, cy+y, x, y, d]); }
    treeShadow(pix, 2 + r*0.25);
    for (const [X,Y,x,y,d] of pix){ const l = (x+y)/r; let c = d < r*0.3 ? cols[0] : l < -0.3 ? cols[2] : l > 0.4 ? cols[0] : cols[1]; if ((Math.round(d) % 3 === 0) && d > 1) c = mix(c, cols[0], 0.5); cset(X, Y, c); }
  }
  function upine(cx, cy, r){
    const cols = [[38,66,40],[54,90,52],[78,118,66]], pix = [];
    for (let y=-r-1;y<=r+1;y++) for (let x=-r-1;x<=r+1;x++){ const a = Math.atan2(y,x), d = Math.hypot(x,y); if (d < r*(0.88 + 0.12*vnoise(a*3+cx, 0, sd+72))) pix.push([cx+x, cy+y, x, y]); }
    treeShadow(pix, 2.2);
    for (const [X,Y,x,y] of pix){ const n = vnoise(X*0.6, Y*0.6, sd+73); let c = n > 0.62 ? cols[2] : n < 0.3 ? cols[0] : cols[1]; if ((x+y)/r > 0.6) c = mix(c, cols[0], 0.5); cset(X, Y, c); }
  }
  function cypress(cx, cy){ const pix = []; for (let y=-2;y<=2;y++) for (let x=-2;x<=2;x++) if (x*x+y*y <= 5) pix.push([cx+x, cy+y, x, y]); treeShadow(pix, 4);
    for (const [X,Y,x,y] of pix) cset(X, Y, x+y < 0 ? [60,92,52] : [34,60,36]); }
  function cactus(cx, cy){
    const arms = 2 + Math.floor(R()*3), pix = [[cx,cy],[cx+1,cy],[cx,cy+1],[cx+1,cy+1]];
    for (let j=0;j<arms;j++){ const a = R()*6.28, l = 3 + Math.floor(R()*3); for (let k=1;k<=l;k++) pix.push([Math.round(cx + Math.cos(a)*k), Math.round(cy + Math.sin(a)*k)]); }
    const sh = []; for (const [x,y] of pix) for (let a=-1;a<=0;a++) sh.push([x+a,y]); treeShadow(sh, 3.5);
    for (const [x,y] of pix){ cset(x, y, [92,132,72]); cset(x-1, y, [70,108,60]); }
    cset(cx, cy, [130,170,96]);
  }
  function addPalm(x, y, big=1){ const n = 7 + Math.floor(R()*4), L = range(9, 14)*big*TS, rot = R()*6.28;
    const fr = []; for (let f=0; f<n; f++) fr.push({ a: rot + f/n*6.28 + (R()-0.5)*0.4, L: L*(0.8+R()*0.35), dead: R() < 0.1 });
    palms.push({ x, y, fr, ph: R()*6.28, h: 1.4 + R()*0.8 }); }
  function plantTree(type, x, y){
    const i = clamp(Math.round(y),0,H-1)*W + clamp(Math.round(x),0,W-1);
    if (T[i] === 0 || T[i] === 5 || occ[i]) { R(); R(); return; }
    if (type === "palm") addPalm(Math.round(x), Math.round(y));
    else if (type === "broad") broadTree(Math.round(x), Math.round(y), Math.round(range(4, 8)*TS), (TB.broad || ["#2f6a3a","#3f8a48","#64a858"]).map(hex));
    else if (type === "conifer") conifer(Math.round(x), Math.round(y), Math.round(range(4, 8)*TS), (TB.conifer || ["#1f3a28","#2b4d32","#3d6440"]).map(hex));
    else if (type === "upine") upine(Math.round(x), Math.round(y), Math.round(range(6, 10)*TS));
    else if (type === "cypress") cypress(Math.round(x), Math.round(y));
    else if (type === "bush") broadTree(Math.round(x), Math.round(y), Math.round(range(2, 3.6)*TS), (TB.bush || ["#56603a","#6c7848","#8e9660"]).map(hex));
    else if (type === "cactus") cactus(Math.round(x), Math.round(y));
  }
  if (river){ for (let k=0, n=Math.round(H/4); k<n; k++){ const y = vegEnd[clamp(Math.round(river.mouthX),0,W-1)] + R()*(H - vegEnd[clamp(Math.round(river.mouthX),0,W-1)]); const side = R() < 0.5 ? -1 : 1, x = river.cxAt(y) + side*(river.wAt(y)/2 + range(1, 5)*FQ); const i = clamp(Math.round(y),0,H-1)*W + clamp(Math.round(x),0,W-1); if (T[i] === 3 || T[i] === 4) broadTree(Math.round(x), Math.round(y), Math.round(range(3, 6)*TS), ["#1f4a2a","#2c6034","#467a44"].map(hex)); else { R(); R(); } } }
  if (TB.edge){ const [type, dens] = TB.edge; for (let k=0, n=cnt(dens); k<n; k++){ const x = R()*W; plantTree(type, x, sandEnd[clamp(Math.round(x),0,W-1)] + (R()-0.6)*14); } }
  if (TB.back){
    const area = (W*H)/(320*180);
    const backTop = x => vegEnd[clamp(Math.round(x),0,W-1)];
    const items = [];
    for (const [type, dens] of TB.back){ const n = Math.round(dens*area*(0.7+R()*0.6)); for (let k=0;k<n;k++){ const x = R()*W; const top = backTop(x); items.push([type, x, top + R()*(H - top + 6)]); } }
    items.sort((a,b) => a[2]-b[2]);
    for (let k=0;k<items.length;k++){ const [type,x,y] = items[k]; plantTree(type, x, y); if ((k & 15) === 15) yield; }
  }
  // real sites: mapped trees, then planting by ground type (lawn, other land, scrub, back of the beach)
  if (SITE){
    for (let k=0;k<SITE.trees.length;k+=2){ const [x,y] = toPx(SITE.trees[k], SITE.trees[k+1]); plantTree((B.siteTrees && B.siteTrees.mapped) || "palm", x, y); }
    const area = (W*H)/(320*180), SG = B.siteTrees || {};
    const ok = { lawn: i => T[i] === 4 && sub[i] === 1, land: i => T[i] === 4 && sub[i] === 2, veg: i => T[i] === 3, rock: i => T[i] === 2 && rd[i] > 3, park: i => T[i] === 4 && sub[i] === 3 };
    const items = [];
    for (const key in SG){ if (!ok[key]) continue; for (const [type, dens] of SG[key]){ const n = Math.round(dens*area); for (let k=0;k<n;k++){ for (let j=0;j<12;j++){ const x = Math.floor(R()*W), y = Math.floor(R()*H), i = y*W+x; if (ok[key](i) && !occ[i]){ items.push([type, x, y]); break; } } } } }
    items.sort((a,b) => a[2]-b[2]);
    for (let k=0;k<items.length;k++){ plantTree(items[k][0], items[k][1], items[k][2]); if ((k & 15) === 15) yield; }
  }
  // rock vegetation trees (karst towers & headlands get a few)
  if (bk === "krabi" || bk === "caribbean" || bk === "seychelles") for (const sh of shapes) if (sh.rx > 9) for (let k=0;k<Math.round(sh.rx/5);k++){ const x = sh.cx + (R()-0.5)*sh.rx, y = sh.cy + (R()-0.5)*sh.ry; const i = clamp(Math.round(y),0,H-1)*W+clamp(Math.round(x),0,W-1); if (T[i]===2 && rd[i] > 3) broadTree(Math.round(x), Math.round(y), Math.round(range(3,6)), (TB.broad || ["#2f6a3a","#3f8a48","#64a858"]).map(hex)); else { R(); R(); } }

  function palmPixels(pl, sway, fn){
    for (const f of pl.fr){
      const a = f.a + sway, ca = Math.cos(a), sa = Math.sin(a);
      for (let r=0; r<=f.L; r+=0.5){
        const w = Math.sin(Math.PI*Math.min(1, r/f.L))*f.L*0.17 + 0.4, bend = (r/f.L)*(r/f.L)*1.5;
        for (let q=-w; q<=w; q+=0.7) fn(Math.round(pl.x + ca*r - sa*q), Math.round(pl.y + sa*r*0.92 + ca*q + bend), r/f.L, q, f.dead, r);
      }
    }
  }
  for (const pl of palms){
    const ox = SV[0]*pl.h*2.2, oy = SV[1]*pl.h*2.2, steps = Math.round(Math.hypot(ox,oy));
    for (let k=0;k<steps;k++) shadeAt(pl.x + ox*k/steps, pl.y + oy*k/steps, amt);
    const seen = new Set();
    palmPixels(pl, 0, (x,y) => { const X = x+Math.round(ox), Y = y+Math.round(oy), key = Y*W+X; if (seen.has(key)) return; seen.add(key); shadeAt(X, Y, amt); });
  }

  yield;
  // ================= MOVING THINGS =================
  function findWater(dmin, dmax, near, tries=300){
    for (let k=0;k<tries;k++){
      let x, y;
      if (near){ x = near[0] + (R()-0.5)*near[2]*2; y = near[1] + (R()-0.5)*near[2]*1.6; } else { x = R()*W; y = R()*H; }
      x = Math.floor(x); y = Math.floor(y);
      if (x<2||y<2||x>=W-2||y>=H-2) continue;
      const i = y*W+x; if (T[i] !== 0) continue;
      if (dist[i] >= dmin && dist[i] <= dmax) return [x,y];
    }
    return null;
  }
  const rockNear = shapes.length ? (() => { const sh = shapes[Math.floor(R()*shapes.length)]; return [sh.cx, sh.cy, sh.rx*1.6 + 6]; })() : null;
  const A = B.animals || {}, Bo = B.boats || {}, Pe = B.people || {};

  yield;
  // boats
  const MOVING = { canoe:[1,[6,10],[24,40]], catamaran:[.85,[4,7],[40,70]], sup:[1,[1.5,3.5],[10,30]], kayak:[1,[2,4],[8,30]], yacht:[.3,[5,8],[30,70]], sailboat:[.5,[3,6],[24,70]], rowboat:[.4,[1.5,2.5],[8,26]], jetski:[1,[16,24],[16,50]], longtail:[.8,[6,10],[14,50]], seaplane:[.4,[6,9],[30,60]], dhoni:[.7,[4,7],[24,60]], trawler:[.8,[3,5],[40,80]], rib:[1,[8,12],[10,30]], panga:[.7,[6,10],[14,50]], caique:[.6,[3,6],[14,50]], ship:[.6,[2.5,4],[50,90]], zodiac:[1,[7,11],[10,40]], windsurf:[1,[9,15],[6,34]], kitesurf:[1,[11,17],[6,30]] };
  for (const ty in Bo){
    const n = cnt(Bo[ty]);
    for (let k=0;k<n;k++){
      const spec = MOVING[ty]; if (!spec) continue;
      const moving = R() < spec[0];
      const d = Math.min(deepCap, range(spec[2][0], spec[2][1])*FS);
      const dir = R() < 0.5 ? -1 : 1, x0 = R()*W;
      const b = { type: ty, d, ph: R()*6.28, c1: pick(CLOTH), c2: pick(CLOTH), c3: pick(CLOTH), people: [pick(CLOTH),pick(CLOTH),pick(CLOTH),pick(CLOTH),pick(CLOTH),pick(CLOTH)], skin: pick(SKIN) };
      if (moving){ b.x0 = x0; b.vx = dir*range(spec[1][0], spec[1][1]); b.ang = dir > 0 ? 0 : Math.PI; }
      else { const pt = findWater(spec[2][0]*FS, Math.min(deepCap, spec[2][1]*FS)); if (!pt) continue; b.x = pt[0]; b.y = pt[1]; b.anchored = true; b.ang = range(-0.4,0.4) + (R()<0.5 ? 0 : Math.PI); }
      boats.push(b);
    }
  }
  for (const b of boats){ if (!b.c1){ b.c1 = pick(CLOTH); b.c2 = pick(CLOTH); b.c3 = pick(CLOTH); b.people = [pick(CLOTH),pick(CLOTH),pick(CLOTH)]; b.skin = pick(SKIN); } }

  yield;
  // whales
  const whales = [];
  const WHALE_KINDS = {
    humpback: { L:22, B:6.5, c:[38,49,59], hi:[70,84,96], fin:9, finC:[205,214,216], fluke:true, period:[15,23], blow:"bush" },
    gray:     { L:20, B:6, c:[112,118,122], hi:[150,156,160], fin:3, finC:[112,118,122], fluke:true, period:[12,18], blow:"heart", mottle:true },
    right:    { L:22, B:8, c:[26,28,34], hi:[52,56,64], fin:4, finC:[26,28,34], fluke:true, period:[16,24], blow:"v", callus:true },
    orca:     { L:14, B:4.5, c:[18,20,26], hi:[40,44,52], fin:3, finC:[18,20,26], fluke:false, period:[6,9], blow:"small", orca:true },
  };
  const addWhale = (kind, n, calfP=0.4) => {
    const K = WHALE_KINDS[kind];
    for (let k=0;k<n;k++){
      const d = Math.min(deepCap, range(kind === "orca" ? 28 : 40, kind === "orca" ? 60 : 78)*FS);
      const w = { K, kind, x0: R()*W*2, vx: (R()<0.5?-1:1)*range(2, 4.5)*(kind === "orca" ? 2 : 1), d, size: range(0.9, 1.2), period: range(K.period[0], K.period[1]), ph: R()*20, breacher: kind === "humpback" && R() < 0.35, still: pick([0.1, 0.2, 0.45, 0.45]) };
      whales.push(w);
      if (kind === "orca"){ const pod = 2 + Math.floor(R()*3); for (let j=0;j<pod;j++) whales.push(Object.assign({}, w, { x0: w.x0 + range(-20,20), d: w.d + range(-6,6), size: range(0.6, 1.1), ph: w.ph + range(0,1.5), still: pick([0.1, 0.2, 0.25]) })); }
      else if (R() < calfP) whales.push(Object.assign({}, w, { x0: w.x0 - 18*Math.sign(w.vx), d: Math.max(16, d - 7), size: w.size*0.55, ph: w.ph + 1.2, breacher: false, calf: true, still: 0.15 }));
    }
  };
  if (opts.whales !== false){
    if (A.whale){ const [kind, lo, hi] = A.whale; addWhale(kind, lo + Math.floor(R()*(hi-lo+1))); }
    if (A.grayWhale && R() < A.grayWhale) addWhale("gray", 1 + Math.floor(R()*2), 0.7);
  } else { R(); R(); }
  const pod = R() < (A.dolphins || 0) ? { x0: R()*W, vx: (R()<0.5?-1:1)*range(9,14), d: Math.min(deepCap, range(30, 50)*FS), n: 3 + Math.floor(R()*4), ph: R()*5 } : null;
  yield;
  const critters = [];
  const addCritter = (kind, n, dmin, dmax, near) => { for (let k=0;k<n;k++){ const pt = (near && findWater(dmin, dmax, near)) || findWater(dmin, dmax); if (pt) critters.push({ kind, x: pt[0], y: pt[1], r: range(3, 9), w: (R()<0.5?-1:1)*range(0.12, 0.3), ph: R()*6.28 }); } };
  addCritter("turtle", between(A.turtles), 5, 26*FS, rockNear);
  addCritter("manta", between(A.mantas), 12*FS, 60*FS);
  addCritter("shark", between(A.sharks), 4, 22*FS);
  addCritter("ray", between(A.rays), 3, 14*FQ);
  for (let k=0, n=between(A.crocs); k<n && river; k++){ for (let j=0;j<400;j++){ const x = Math.floor(R()*W), y = Math.floor(R()*H), i = y*W+x; if (isRiv[i] && dist[i] > 2){ critters.push({ kind:"croc", x, y, r: range(2, 5), w: (R()<0.5?-1:1)*range(0.05, 0.12), ph: R()*6.28 }); break; } } }
  for (let k=0, n=cnt(A.fish); k<n; k++){ const pt = findWater(6, 40, rockNear); if (pt) critters.push({ kind:"school", x: pt[0], y: pt[1], r: range(4, 10), w: range(0.3, 0.6)*(R()<0.5?-1:1), ph: R()*6.28, n: 10 + Math.floor(R()*12) }); }
  yield;
  // hauled-out seals / sea lions on rocks or sand
  const pinnipeds = [];
  for (const [key, kind] of [["seals","seal"],["sealions","sealion"]]){
    const n = between(A[key]);
    for (let k=0;k<n;k++){
      let spot = null;
      if (B.sealBeach && R() < 0.85){ const x = range(W*0.05, W*0.95); spot = [Math.round(x), Math.round(shoreAt(x) + range(2, H*B.sandFrac*0.5)), "sand"]; }
      for (let j=0;j<200 && !spot;j++){ const x = Math.floor(R()*W), y = Math.floor(R()*H), i = y*W+x; if (T[i] === 2 && rd[i] > 1.5 && rd[i] < 6) { spot = [x,y,"rock"]; break; } }
      if (!spot || R() < 0.3){ const pt = findWater(4, 30); if (pt) spot = [pt[0], pt[1], "water"]; }
      if (spot) pinnipeds.push({ kind, x: spot[0], y: spot[1], on: spot[2], ph: R()*6.28, dir: R()<0.5?-1:1 });
    }
  }
  yield;
  // penguins on sand and rocks, some swimming
  const penguins = [];
  for (let k=0, n=cnt(Pr.penguins); k<n; k++){
    const g = R(); let x, y;
    if (g < 0.75){ x = range(W*0.1, W*0.9); y = shoreAt(x) + range(-1, H*0.12); } else { const pt = findWater(3, 25); if (!pt) continue; [x,y] = pt; }
    penguins.push({ x, y, ph: R()*6.28, vx: (R()-0.5)*1.2, swim: g >= 0.75 });
  }
  const tortoises = [];
  for (let k=0, n=cnt(Pr.tortoises); k<n; k++){ const x = range(W*0.1,W*0.9); tortoises.push({ x, y: sandEnd[clamp(Math.round(x),0,W-1)] - range(3, 12), vx: (R()-0.5)*0.4, ph: R()*6 }); }
  const crabs = [];
  for (let k=0, n=cnt(3); k<n; k++){ const x = range(5, W-5); crabs.push({ x, off: range(4, 10), ph: R()*6.28, c: R()<0.5 ? [214,90,52] : [230,150,70] }); }

  yield;
  // people
  const swimmers = [], snorkelers = [], surfers = [], walkers = [];
  for (let k=0, n=cnt(Pe.swimmers); k<n; k++){ const pt = findWater(2, 16*FQ); if (pt) swimmers.push({ x: pt[0], y: pt[1], ph: R()*6.28, hair: pick(HAIR), skin: pick(SKIN), board: R() < 0.3 ? pick(CLOTH) : null, vis: R() }); }
  for (let k=0, n=cnt(Pe.snorkelers); k<n; k++){ const pt = findWater(4, 22, rockNear) || findWater(6, 20); if (pt) snorkelers.push({ x: pt[0], y: pt[1], ph: R()*6.28, drift: (R()-0.5)*0.8, suit: pick(CLOTH), skin: pick(SKIN), vis: R() }); }
  for (let k=0, n=cnt(Pe.surfers); k<n; k++) surfers.push({ x0: R()*W, ph: R()*30, board: pick(CLOTH), suit: R() < 0.7 ? [24,26,32] : pick(CLOTH), skin: pick(SKIN), hair: pick(HAIR), ride: R() < 0.55, speed: range(6, 11)*(R()<0.5?-1:1), vis: R() });
  for (let k=0, n=cnt(Pe.walkers); k<n; k++){ const onPath = B.path && R() < 0.5; walkers.push({ path: onPath, x0: R()*W, vx: (R()<0.5?-1:1)*range(2.5, 6), y: onPath ? pathY + 1 + Math.floor(R()*3) : 0, off: range(3, 7), shirt: pick(CLOTH), skin: pick(SKIN), hair: pick(HAIR), dog: R() < (Pe.dogs || 0) ? pick([[150,100,60],[230,220,200],[40,36,32],[200,150,80]]) : null, vis: R() }); }
  // traffic on the real roads; every car on a lane keeps the same speed so none overtake through each other
  const cars = [];
  for (const ln of lanes){
    const outside = q => q[0] < 2 || q[1] < 2 || q[0] > W-3 || q[1] > H-3;
    if (ln.kind === "service" || ln.L < 30 || !outside(ln.pts[0]) || !outside(ln.pts[ln.pts.length-1])) continue;
    const v = (ln.kind === "minor" ? range(4.5, 7) : range(8, 12))/mpp*0.8, n = Math.round(ln.L/(ln.kind === "minor" ? 150 : 50)*(ST.traffic ?? 1)*(0.7 + R()*0.6));
    for (let k=0;k<n;k++) cars.push({ lane: ln, s0: (k + R()*0.6)/Math.max(1,n)*ln.L, v, c: CARC[Math.floor(R()*CARC.length)], vis: R() });
  }
  const strollers = [];
  for (const wy of walkways){ const n = Math.round(wy.L/80*(ST.strollers ?? 1)*(0.5 + R())); for (let k=0;k<n;k++) strollers.push({ way: wy, s0: R()*wy.L*2, v: range(2.5, 5), shirt: pick(CLOTH), skin: pick(SKIN), hair: pick(HAIR), vis: R() }); }
  const kites = [];
  for (let k=0, n=cnt(Pr.kites); k<n; k++){ const x = range(W*0.1, W*0.9); kites.push({ x, y: shoreAt(x) + range(10, 22), c: pick(FABRIC), ph: R()*6, len: range(18, 30) }); }
  let volley = null;
  if (R() < (Pr.volleyball || 0)){ const spot = placeOnSand(26, 12, 12, 3); if (spot) volley = { x: spot[0], y: spot[1], cols: [pick(CLOTH), pick(CLOTH)] }; }
  const birds = [];
  for (const bs of [A.birds, A.birds2]) if (bs){ const [kind, dens] = bs; for (let k=0, n=cnt(dens); k<n; k++) birds.push({ kind, x0: R()*W, y0: range(H*0.05, H*0.7), vx: (R()<0.5?-1:1)*range(8, 16), vy: range(-2, 2), ph: R()*6.28, circle: R() < 0.4, r: range(10, 24) }); }
  const poolSwimmers = oceanPool ? [0,1,2].map(k => ({ lane: k, speed: range(3, 6), ph: R()*20, cap: pick(CLOTH) })) : [];
  let diver = null;
  if (SITE && B.diver){ let best = null; for (let y=12;y<H && !best;y++) for (let x=Math.round(W*0.08);x<W*0.92;x++){ const i = y*W+x; if (T[i] === 2 && T[(y-10)*W+x] === 0 && T[(y-5)*W+x] === 0){ best = [x,y]; break; } } if (best) diver = { x: best[0], y: best[1] + 1 }; }
  else if (shapes.length && bk === "maui"){ let best = null; for (let y=0;y<H && !best;y++) for (let x=0;x<W;x++) if (T[y*W+x]===2){ best=[x,y]; break; } if (best) diver = { x: best[0], y: best[1] + 3 }; }
  const rockTorches = [];
  if (diver && SITE) for (let k=0;k<200 && rockTorches.length<3;k++){ const x = Math.round(diver.x + range(-14, 14)), y = Math.round(diver.y + range(2, 16)); if (inB(x,y) && (T[y*W+x] === 2 || T[y*W+x] === 4) && !occ[y*W+x]) rockTorches.push([x,y]); }
  if (diver && shapes.length) for (let k=0;k<60 && rockTorches.length<4;k++){ const sh = shapes[0]; const x = Math.floor(sh.cx + (R()-0.5)*sh.rx), y = Math.floor(sh.cy + (R()-0.5)*sh.ry); if (inB(x,y) && T[y*W+x]===2 && rd[y*W+x] > 3) rockTorches.push([x,y]); }

  yield;
  // caustics
  const g = 9, gw = Math.ceil(W/g)+2, gh = Math.ceil(H/g)+2;
  const cox = new Float32Array(gw*gh), coy = new Float32Array(gw*gh), cph = new Float32Array(gw*gh);
  for (let i=0;i<gw*gh;i++){ cox[i]=R()*g; coy[i]=R()*g; cph[i]=R()*6.28; }
  const ptX = new Float32Array(gw*gh), ptY = new Float32Array(gw*gh);
  const breakN = new Float32Array(W*4); for (let i=0;i<breakN.length;i++) breakN[i] = vnoise(i*0.08, 1.3, sd+50);
  yield;
  const swashS = new Float32Array(W);
  let overList = null, canopyList = null;
  // caustic network: the shallow pixels, and a mask of which ones sit on a bright caustic line
  const shallowOf = new Int32Array(waterIdx.length).fill(-1), shallowList = [];
  for (let n=0;n<waterIdx.length;n++) if (waterDn[n] < 22){ shallowOf[n] = shallowList.length; shallowList.push(n); }
  const CFRAMES = 48, CPER = Math.PI*2/0.8, ctmp = new Uint8Array(shallowList.length);
  // the caustic animation depends only on the place, so every time of day shares one set of frames
  const ckey = sd + ":" + W + ":" + H + ":" + bk + ":" + shallowList.length;
  let cframes = CAUSTCACHE.get(ckey);
  if (!cframes){ if (CAUSTCACHE.size > 6) CAUSTCACHE.clear(); cframes = new Array(CFRAMES); CAUSTCACHE.set(ckey, cframes); }
  function causticMaskAt(tt, dst){
    for (let j=0;j<gh;j++) for (let i=0;i<gw;i++){ const k=j*gw+i, ph=cph[k]+tt*0.8; ptX[k]=(i-1)*g+cox[k]+Math.cos(ph)*g*0.3; ptY[k]=(j-1)*g+coy[k]+Math.sin(ph*2)*g*0.3; }
    for (let s=0;s<shallowList.length;s++){
      const idx = waterIdx[shallowList[s]], x = idx % W, y = (idx / W) | 0, ci = Math.floor(x/g)+1, cj = Math.floor(y/g)+1;
      let d1=1e9, d2=1e9;
      for (let dj=-1;dj<=1;dj++) for (let di=-1;di<=1;di++){ const k=(cj+dj)*gw+ci+di; const dx=ptX[k]-x, dy=ptY[k]-y, d=dx*dx+dy*dy; if (d<d1){d2=d1;d1=d;} else if (d<d2) d2=d; }
      dst[s] = Math.sqrt(d2)-Math.sqrt(d1) < 1.05 ? 1 : 0;
    }
    return dst;
  }
  function causticMask(tt){
    if (!opts.live) return causticMaskAt(tt, ctmp);
    const k = Math.floor((((tt % CPER) + CPER) % CPER)/CPER*CFRAMES) % CFRAMES;
    return cframes[k] || (cframes[k] = causticMaskAt(k/CFRAMES*CPER, new Uint8Array(shallowList.length)));
  }
  // scrolling cloud and fog fields, built once from tileable noise
  let cloudTex = null, fogTex = null;
  const TEXP = 16, TSTEP = 2;
  function* makeTexG(scaleX, scaleY, seedOff){
    const key = sd + ":" + W + ":" + H + ":" + seedOff;
    if (TEXCACHE.has(key)) return TEXCACHE.get(key);
    const TW = Math.round(TEXP/scaleX), tw = Math.ceil(TW/TSTEP), pad = Math.ceil(40*FQ), th = Math.ceil((H + 2*pad)/TSTEP), sx = TEXP/TW, a = new Float32Array(tw*th);
    for (let ty=0; ty<th; ty++){ for (let tx=0; tx<tw; tx++) a[ty*tw+tx] = fbmP(tx*TSTEP*sx, (ty*TSTEP - pad)*scaleY, sd+seedOff, TEXP); if ((ty & 7) === 7) yield; }
    const tex = { a, TW, tw, th, pad, at(u, y){ const uu = ((u % TW) + TW) % TW, tx = Math.min(tw-1, Math.floor(uu/TSTEP)), ty = clamp(Math.floor((y + pad)/TSTEP), 0, th-1); return a[ty*tw+tx]; } };
    if (TEXCACHE.size > 12) TEXCACHE.clear();
    TEXCACHE.set(key, tex);
    return tex;
  }
  function makeTex(scaleX, scaleY, seedOff){ const g = makeTexG(scaleX, scaleY, seedOff); let r; while (!(r = g.next()).done); return r.value; }
  const surfAmp = B.surf*(WX.surf || 1), waveP = (11 + surfAmp*3)*FQ, waveV = (4.5 + surfAmp*1.5)*FQ, surfZone = (18 + surfAmp*16)*FS;

  // a palm's crown at one of seven sway angles, as a list of pixels
  function palmSprite(pl, st){
    if (!pl.cache) pl.cache = [];
    if (pl.cache[st]) return pl.cache[st];
    const ids = [], cols = [];
    palmPixels(pl, (st-3)/3*0.045, (x,y,r,q,dead,rr) => {
      if (x<0||y<0||x>=W||y>=H) return;
      let c;
      if (dead) c = r > 0.7 ? [168,132,72] : [140,108,60];
      else if (Math.abs(q) < 0.55) c = [170,190,90];
      else if (r > 0.86) c = [148,176,70];
      else c = (Math.floor(rr*1.6) + (q > 0 ? 0 : 1)) % 2 ? [46,112,52] : [62,140,62];
      ids.push(y*W+x); cols.push(pack(c));
    });
    return (pl.cache[st] = [Int32Array.from(ids), Uint32Array.from(cols)]);
  }
  // live wallpapers draw for hours: prepare caustic frames and palm sprites now, in small steps
  if (opts.live){
    for (let k=0;k<CFRAMES;k++) if (!cframes[k]){ cframes[k] = causticMaskAt(k/CFRAMES*CPER, new Uint8Array(shallowList.length)); yield; }
    for (let k=0;k<palms.length;k++){ for (let st=0; st<7; st++) palmSprite(palms[k], st); if ((k & 7) === 7) yield; }
  }
  // live wallpapers can turn on cloud or fog at any hour: build those fields now, in small steps
  if (opts.live){ const cs = 0.010/FQ; cloudTex = yield* makeTexG(cs, cs*1.5, 90); fogTex = yield* makeTexG(cs*1.3, cs*2.2, 92); }

  // ================= DRAW =================
  // live: optional per-frame overrides from the live wallpaper (blended base, light grade, crowd, tide, weather, clock hour)
  function draw(t, out, still, live){
    // a live wallpaper draws with one scene all day and passes in the shadows of the current light
    const WSH = (live && live.wshade) || wshade, AMT = live && live.amt !== undefined ? live.amt : amt, SVd = (live && live.sv) || SV;
    for (let x=0;x<W;x++) swashS[x] = Math.sin(t*0.9 + x*0.035);
    const night = live ? live.lights > 0.8 : NIGHT0, lightsOn = live ? live.lights > 0.35 : LIGHTS0;
    const cloudAmt = live && live.clouds !== undefined ? live.clouds : ((WX.clouds && !WX.cloudsFlat) ? 1 : 0);
    const fogAmt = live && live.fog !== undefined ? live.fog : (WX.fog || 0);
    const rainAmt = live && live.rain !== undefined ? live.rain : (WX.rain || 0);
    out.set(live && live.base || base);
    if (live) for (const tw of towelsLive){
      if (tw.vis > live.crowd) continue;
      const { x, y, fab, r } = tw, set = (X,Y,c) => { X = Math.round(X); Y = Math.round(Y); if (X>=0 && Y>=0 && X<W && Y<H) out[Y*W+X] = pack(c); };
      for (let yy=0;yy<11;yy++) for (let xx=0;xx<5;xx++) set(x+xx, y+yy, xx%2 ? fab[0] : fab[1]);
      if (r[0] < 0.8 && tw.vis < live.crowd*0.85){ const sk = SKIN[Math.floor(r[1]*SKIN.length)], suit = CLOTH[Math.floor(r[2]*CLOTH.length)];
        stamp(LYING, x, y+1, { H: HAIR[Math.floor(r[3]*HAIR.length)], K: sk, U: r[3] < 0.5 ? suit : sk, B: suit }, set); }
    }
    const crest = [];
    const plot = (x,y,c,a=1) => { x=Math.round(x); y=Math.round(y); if (x<0||y<0||x>=W||y>=H) return; const i=y*W+x; out[i] = a>=1 ? pack(c) : pack(mix(unpack(out[i]), c, a)); };
    const plotW = (x,y,c,a=1) => { x=Math.round(x); y=Math.round(y); if (x<0||y<0||x>=W||y>=H) return; const i=y*W+x; if (T[i]!==0) return; out[i] = a>=1 ? pack(c) : pack(mix(unpack(out[i]), c, a)); };
    const span = W + 90, wrapX = x => ((x % span) + span) % span - 45;

    // --- water surface ---
    const FR = col.foam[0], FG = col.foam[1], FB = col.foam[2], CR = col.caustic[0], CG = col.caustic[1], CB = col.caustic[2];
    const cmask = causticMask(t);
    const swT = live ? live.tide*1.6 : 0, wcOn = WX.whitecaps || (live && live.wind > 0.6), wcP = WX.whitecaps ? 0.012 : (live ? (live.wind - 0.6)*0.02 : 0), tf2 = Math.floor(t*2), tSin1 = t*2.1, tSin2 = t*2.6;
    for (let n=0;n<waterIdx.length;n++){
      const idx = waterIdx[n], dn = waterDn[n], x = idx % W, y = (idx / W) | 0;
      let v = out[idx];
      if (isRiv[idx]){ if (hash2(x, y, tf2) < 0.004) out[idx] = mixP(v, 255,255,255, 0.3); continue; }
      let ch = false;
      if (dn < 22 && cmask[shallowOf[n]]){ v = mixP(v, CR,CG,CB, 0.38*(1-dn/22)); ch = true; }
      const dvert = shore[x] - y, dw = dvert > 0 && !nearRock[idx] ? dvert : (dvert > 0 ? Math.max(dn, dvert) : 1e9);
      if (dw < surfZone){
        const pos = dw + t*waveV + breakN[x]*6;
        const ph = ((pos % waveP) + waveP) % waveP, set = Math.floor(pos/waveP);
        const br = breakN[(x + set*37) % breakN.length];
        if (br > 0.45 - (surfZone-dw)/surfZone*0.3*Math.min(1.4,surfAmp)){
          const strength = (0.3 + (1 - dw/surfZone)*0.5) * Math.min(1.25, 0.6 + surfAmp*0.4);
          if (ph < 1.0 + surfAmp*0.3){ v = mixP(v, FR,FG,FB, Math.min(1, strength)); ch = true; if (B.bio) crest.push(idx); }
          else if (ph < 2.4 + surfAmp*1.2 && bay(x,y) < 0.35 + surfAmp*0.1){ v = mixP(v, FR,FG,FB, strength*0.5); ch = true; }
        }
      }
      const swash = 2.2 + 1.6*swashS[x] + swT;
      if (dn < swash){ v = mixP(v, FR,FG,FB, dn < swash - 1 ? (bay(x,y) < 0.5 ? 0.55 : 0.2) : 0.75); ch = true; }
      if (nearRock[idx] && dn < 3 && Math.sin(tSin1 + x*0.35 + y*0.25) > 0.1){ v = mixP(v, FR,FG,FB, 0.7); ch = true; }
      if (wcOn && dn > surfZone && hash2(x>>1, y>>1, tf2 + sd) < wcP){ v = mixP(v, FR,FG,FB, 0.8); ch = true; }
      if (extraFoam[idx] && Math.sin(tSin2 + x*0.4 + y*0.3) > 0){ v = mixP(v, FR,FG,FB, 0.75); ch = true; }
      if (WSH[idx]){ v = mixP(v, SHADOW[0],SHADOW[1],SHADOW[2], AMT*0.9); ch = true; }
      if (ch) out[idx] = v;
    }
    for (let x=0;x<W;x++){
      const run = 1.5 + 1.8*swashS[x] + (live ? live.tide*2.2 : 0);
      if (run <= 0) continue;
      for (let y=Math.ceil(shore[x]); y < shore[x]+run; y++){ const i=y*W+x; if (T[i]!==1 || over[i]) continue; out[i] = y >= shore[x]+run-1 ? pack(col.foam) : mixP(out[i], WC[0][0],WC[0][1],WC[0][2], 0.5); }
    }

    // --- underwater life ---
    for (const cr of critters){
      const th = cr.ph + t*cr.w;
      if (cr.kind === "school"){
        for (let k=0;k<cr.n;k++){ const a = th*1.5 + k*2.399, rr = cr.r*(0.4 + 0.6*((k*0.618)%1)); plotW(cr.x + Math.cos(a)*rr, cr.y + Math.sin(a)*rr*0.6, [200,215,225], 0.55); }
        continue;
      }
      const x = cr.x + Math.cos(th)*cr.r, y = cr.y + Math.sin(th)*cr.r*0.6;
      let hx = -Math.sin(th)*Math.sign(cr.w), hy = Math.cos(th)*0.6*Math.sign(cr.w); const hl = Math.hypot(hx,hy)||1; hx/=hl; hy/=hl;
      const rr = cr.kind === "manta" ? 9 : cr.kind === "shark" || cr.kind === "croc" ? 7 : 5;
      for (let yy=-rr; yy<=rr; yy++) for (let xx=-rr; xx<=rr; xx++){
        const a = xx*hx + yy*hy, b = -xx*hy + yy*hx;
        let c = null, al = 0.82;
        if (cr.kind === "turtle"){
          const stroke = Math.sin(t*2.5 + cr.ph)*0.8, sh = (a/2.6)**2 + (b/2)**2;
          if (sh < 1) c = sh < 0.3 ? [150,128,70] : (Math.abs(a)+Math.abs(b)) % 2 < 1 ? [112,92,50] : [92,76,42];
          else if (a > 2.4 && a < 3.8 && Math.abs(b) < 0.9) c = [140,132,96];
          else if (Math.abs(a - 1.2 - stroke) < 0.8 && Math.abs(b) > 1.8 && Math.abs(b) < 3.8) c = [130,122,88];
          else if (Math.abs(a + 2.2) < 0.6 && Math.abs(b) > 1.2 && Math.abs(b) < 2.4) c = [130,122,88];
        } else if (cr.kind === "manta"){
          const flap = 0.85 + 0.15*Math.sin(t*2 + cr.ph), span = 8*flap;
          if (Math.abs(b) <= span && a <= 3 - Math.abs(b)*0.55 && a >= -2 - (span-Math.abs(b))*0.1 && a >= -1.5 + Math.abs(b)*0.15 - 2) c = (Math.abs(b) > span-1.2 && a > 0) ? [210,214,220] : [36,42,56];
          if (a < -2 && a > -7 && Math.abs(b) < 0.5) c = [36,42,56];
          if (a > 2.5 && a < 4 && Math.abs(Math.abs(b) - 1.5) < 0.6) c = [36,42,56];
          al = 0.7;
        } else if (cr.kind === "shark"){
          const wig = Math.sin(t*4 + a*0.5 + cr.ph)*0.6*(a < 0 ? -a/4 : 0);
          const bb = b - wig, hw = a > 0 ? 1.2*(1 - a/6) : 1.2*(1 + a/7);
          if (a > -6 && a < 6 && Math.abs(bb) < Math.max(0.4, hw)) c = (a > 4.6 || a < -5) ? [40,44,50] : [104,114,124];
          if (Math.abs(a) < 1 && Math.abs(bb) < 3.5 && Math.abs(bb) > 1) c = [90,100,110];
          al = 0.55;
        } else if (cr.kind === "croc"){
          const tw = Math.sin(t*1.5 + a*0.6 + cr.ph)*0.4*(a < 0 ? -a/5 : 0), bb = b - tw, hw = a > 3 ? 0.8 : a > -2 ? 1.3 : Math.max(0.3, 1.3 + (a+2)*0.25);
          if (a > -7 && a < 5 && Math.abs(bb) < hw) c = (Math.abs(bb) < 0.5 && Math.round(a) % 2 === 0) ? [44,52,32] : [70,82,50];
          if (a > -1 && a < 1.5 && Math.abs(bb) > 1 && Math.abs(bb) < 2.4) c = [62,72,44];
          al = 0.9;
        } else if (cr.kind === "ray"){
          if (a*a + b*b < 10) c = (Math.abs(a) + Math.abs(b)) < 1.5 ? [150,130,100] : [118,98,78];
          else if (a < -2.5 && a > -8 && Math.abs(b) < 0.5) c = [100,84,66];
          al = 0.6;
        }
        if (c) plotW(x+xx, y+yy, c, al);
      }
    }
    // whales: submerged bodies first
    const whaleState = w => {
      const cyc = still ? w.still : ((t + w.ph) % w.period)/w.period;
      let alpha = 0.22, fluke = false, spout = 0;
      if (cyc < 0.3){ alpha = 1; if (cyc > 0.04 && cyc < 0.2) spout = (cyc-0.04)/0.16; }
      else if (cyc < 0.4) alpha = 1 - (cyc-0.3)/0.1*0.6;
      else if (cyc < 0.52){ alpha = 0.22; fluke = w.K.fluke; }
      return { cyc, alpha, fluke, spout };
    };
    for (const w of whales){
      const K = w.K, st = whaleState(w);
      const x = wrapX(w.x0 + w.vx*t), cy = shoreAt(x) - w.d + Math.sin(t*0.2 + w.ph)*2;
      const dir = w.vx > 0 ? 1 : -1, L = K.L*w.size, Wd = K.B*w.size;
      w._x = x; w._y = cy; w._st = st;
      for (let yy=Math.floor(cy-Wd); yy<=cy+Wd; yy++) for (let xx=Math.floor(x-L/2-1); xx<=x+L/2+1; xx++){
        const u = (xx-x)*dir, un = u/(L/2); if (un < -1 || un > 1) continue;
        const hw = Wd/2 * (un > 0 ? Math.sqrt(Math.max(0, 1-un*un)) : Math.max(0.15, 1 - un*un*0.85));
        const v = yy - cy; if (Math.abs(v) > hw) continue;
        let c = v < -hw*0.35 && st.alpha > 0.5 ? K.hi : K.c;
        if (st.alpha > 0.5){
          if (K.mottle && hash2(xx, yy, 5) < 0.18) c = [196,200,198];
          if (K.callus && un > 0.6 && hash2(xx, yy, 6) < 0.35) c = [220,214,196];
          if (K.orca){ if (un > 0.25 && un < 0.55 && Math.abs(v) > hw*0.45) c = [236,238,240]; if (un < 0 && un > -0.35 && Math.abs(v) < hw*0.5) c = [110,116,124]; if (Math.abs(un - 0.05) < 0.08 && Math.abs(v) < 0.6) c = [8,8,10]; }
        }
        plotW(xx, yy, c, st.alpha);
        if (st.alpha === 1 && Math.abs(Math.abs(v)-hw) < 0.8 && hash2(xx, yy, Math.floor(t*8)) < 0.25) plotW(xx, yy + Math.sign(v)*1.5, col.foam, 0.7);
      }
      if (st.alpha > 0.15){
        for (let k=0;k<K.fin*w.size;k+=0.5) for (const sg of [-1,1]) plotW(x + (L*0.12 - k*0.55)*dir, cy + sg*(Wd*0.4 + k*0.75), st.alpha > 0.5 ? K.finC : K.c, st.alpha > 0.5 ? 1 : st.alpha);
        for (let k=0;k<4*w.size;k+=0.5) for (const sg of [-1,1]) plotW(x - (L/2 + k*0.25)*dir, cy + sg*k, K.c, st.alpha);
      }
      if (st.fluke){
        const f = (st.cyc-0.4)/0.12, size = 7*w.size*(f < 0.5 ? 0.6 + f*0.8 : 1), fx = x - L*0.2*dir, fy = cy;
        for (let k=0;k<size;k+=0.5) for (const sg of [-1,1]) for (let th=0; th<2; th+=0.7) plotW(fx - (k*0.35 + th)*dir, fy + sg*k, th < 0.7 ? K.hi : (k > size*0.6 && w.kind === "humpback" ? K.finC : K.c));
        for (let k=0;k<3;k++) plotW(fx + k*dir, fy, K.c);
        for (let k=0;k<14;k++){ const a = hash2(k,Math.floor(t*10),w.d|0)*6.28, r = (2 + hash2(Math.floor(t*10),k,3)*size*0.9); plotW(fx + Math.cos(a)*r, fy + Math.sin(a)*r, col.foam, 0.8); }
      }
      if (st.spout > 0){
        const puffs = K.blow === "v" || K.blow === "heart" ? [-1, 1] : [0];
        const rr0 = K.blow === "small" ? 2 : 4;
        for (const pv of puffs){
          const rr = (1 + st.spout*rr0)*w.size*(puffs.length > 1 ? 0.7 : 1), sx = x + L*0.3*dir + st.spout*4, sy = cy - st.spout*2 + pv*rr*0.9;
          for (let yy=-rr; yy<=rr; yy++) for (let xx=-rr; xx<=rr; xx++){ if (xx*xx+yy*yy > rr*rr) continue; if (bay(Math.round(sx+xx), Math.round(sy+yy)) < (1-st.spout)*0.85 + 0.1) plot(sx+xx, sy+yy, col.foam, 0.85); }
        }
      }
      if (w.breacher && st.cyc > 0.7 && st.cyc < 0.82 && !still){
        const f = (st.cyc-0.7)/0.12, rr = 3 + f*12, bx = x + L*0.6*dir;
        for (let a=0; a<6.28; a+=0.6/rr) { const j = hash2(Math.round(a*20), Math.floor(t*8), 9)*2; plotW(bx + Math.cos(a)*(rr+j), cy + Math.sin(a)*(rr+j)*0.8, col.foam, 0.9 - f*0.5); }
        if (f < 0.4) for (let k=0;k<30;k++){ const a = hash2(k,1,Math.floor(t*12))*6.28, r = hash2(1,k,Math.floor(t*12))*rr*0.8; plotW(bx+Math.cos(a)*r, cy+Math.sin(a)*r*0.8, col.foam); }
      }
    }

    // --- structures ---
    if (!overList){ overList = []; for (let i=0;i<N;i++) if (over[i]) overList.push(i); }
    for (const i of overList) out[i] = over[i];
    if (oceanPool){
      for (const sw of poolSwimmers){ const run = oceanPool.w - 6, pp = (t*sw.speed + sw.ph) % (2*run), xx = oceanPool.x + 3 + (pp < run ? pp : 2*run - pp), yy = oceanPool.y + 1 + sw.lane*3 + 1;
        plot(xx, yy, sw.cap); plot(xx + (pp < run ? -1 : 1), yy, SKIN[1]); if (Math.floor(t*4) % 2) plot(xx + (pp < run ? -2 : 2), yy, WHITE, 0.8); }
    }

    // --- dolphins ---
    if (pod){
      const cx = wrapX(pod.x0 + pod.vx*t), dir = Math.sign(pod.vx);
      for (let k=0;k<pod.n;k++){
        const ox = (hash2(k,1,sd)-0.5)*22, oy = (hash2(k,2,sd)-0.5)*10;
        const cyc = still ? (k%2 ? 0.2 : 0.6) : ((t*0.9 + k*0.37 + pod.ph) % 1.6)/1.6;
        const x = cx + ox, y = shoreAt(x) - pod.d + oy;
        if (cyc < 0.35){ for (let u=-2.5; u<=2.5; u+=0.5) plotW(x + u*dir, y, [92,108,122]); plotW(x, y-0.5, [60,72,84]); plotW(x - 3*dir - dir, y, col.foam, 0.8); }
        else if (cyc < 0.45) plotW(x, y, col.foam, 0.7); else plotW(x, y, [40,60,80], 0.15);
      }
    }

    // --- pinnipeds ---
    for (const [mx, my] of monks){ const lift = Math.sin(t*0.4) > 0.9 ? -1 : 0;
      for (let u=-5;u<=5;u++){ const w = Math.abs(u) < 3 ? 1.5 : Math.abs(u) < 5 ? 1 : 0; for (let v=-w; v<=w; v+=1) plot(mx + u, my + v, v < 0 ? [150,148,146] : Math.abs(u) < 2 && v > 0 ? [176,170,160] : [102,102,108]); }
      plot(mx + 6, my + lift, [92,92,98]); plot(mx + 6, my + lift - 0, [92,92,98]); plot(mx - 6, my - 1, [80,80,86]); plot(mx - 6, my + 1, [80,80,86]); plot(mx - 1, my + 2, [90,90,96]); plot(mx + 2, my - 2, [90,90,96]); }
    for (const pn of pinnipeds){
      const c = pn.kind === "seal" ? [118,110,100] : [96,70,48], hi = pn.kind === "seal" ? [160,152,140] : [140,104,72];
      if (pn.on === "water"){ const x = pn.x + Math.sin(t*0.3 + pn.ph)*4, y = pn.y + Math.cos(t*0.4 + pn.ph)*2; if (Math.sin(t*0.7 + pn.ph) > -0.3){ plotW(x, y, c); plotW(x+1, y, hi); plotW(x-1, y+1, col.foam, 0.6); plotW(x+1, y+1, col.foam, 0.6); } continue; }
      const lift = Math.sin(t*0.5 + pn.ph) > 0.85 ? -1 : 0;
      for (let u=-3;u<=3;u++){ const w = Math.abs(u) < 2 ? 1 : 0; for (let v=-w; v<=w; v++) plot(pn.x + u*pn.dir, pn.y + v, v < 0 ? hi : c); }
      plot(pn.x + 4*pn.dir, pn.y + lift, c); plot(pn.x - 4*pn.dir, pn.y - 1, mix(c,BLACK,0.2)); plot(pn.x - 4*pn.dir, pn.y + 1, mix(c,BLACK,0.2));
    }

    // --- swimmers, snorkelers, surfers ---
    const crowdV = live ? live.crowd : (night ? 0.12 : 1) * (WX.people ?? 1), visible = v => v < crowdV;
    for (const sn of snorkelers){ if (!visible(sn.vis)) continue;
      const x = sn.x + Math.sin(t*0.15 + sn.ph)*4 + t*sn.drift*0.05, y = sn.y + Math.cos(t*0.12 + sn.ph)*2, kick = Math.sin(t*6 + sn.ph) > 0 ? 1 : 0;
      plotW(x, y+1, sn.suit, 0.75); plotW(x, y+2, sn.suit, 0.75); plotW(x-1, y+1, sn.skin, 0.6); plotW(x+1, y+1, sn.skin, 0.6);
      plotW(x-kick, y+3, sn.skin, 0.6); plotW(x+1-kick, y+3, sn.skin, 0.6); plotW(x-kick, y+4, [20,22,30], 0.8); plotW(x+1-kick, y+4, [20,22,30], 0.8);
      plotW(x, y, [52,120,200]); plotW(x+1, y-1, [250,210,40]); if (Math.sin(t*6 + sn.ph) > 0.7) plotW(x, y+5, col.foam, 0.7); }
    for (const sw of swimmers){ if (!visible(sw.vis)) continue;
      const x = sw.x + Math.sin(t*0.3 + sw.ph)*3, y = sw.y + Math.sin(t*0.9 + sw.ph)*1.2;
      if (sw.board){ for (let yy=0;yy<4;yy++) for (let xx=0;xx<3;xx++) plotW(x-1+xx, y+yy, sw.board); plotW(x, y+1, sw.skin); plotW(x, y+2, sw.skin, 0.8); }
      else { plotW(x, y+1, sw.skin, 0.35); plotW(x, y+2, sw.skin, 0.2); }
      plotW(x, y, sw.hair);
      const fr = Math.floor(t*2 + sw.ph) % 2;
      if (!sw.board){ plotW(x + (fr ? -1 : 1), y-1, sw.skin); plotW(x + (fr ? -2 : 2), y-1, col.foam, 0.8); }
    }
    for (const sf of surfers){ if (live ? sf.vis > live.surfers : !visible(sf.vis)) continue;
      if (sf.ride){
        const cyc = still ? 3 : (t + sf.ph) % 9;
        const x = wrapX(sf.x0 + sf.speed*(still ? 0 : (t + sf.ph)));
        const xi = clamp(Math.round(x),0,W-1);
        const pos0 = t*waveV + breakN[xi]*6;
        let dc = (( -pos0 % waveP) + waveP) % waveP; while (dc < surfZone*0.45) dc += waveP;
        if (dc > surfZone) continue;
        const y = shore[xi] - dc + 0.5, dir = Math.sign(sf.speed);
        for (let u=-3;u<=3;u++) plotW(x+u*dir, y, u === 3 ? mix(sf.board,WHITE,0.4) : sf.board);
        plotW(x, y-1, sf.suit); plotW(x+dir, y-1, sf.skin); plotW(x-dir, y-1, sf.skin); plotW(x, y-2, sf.hair);
        for (let k=1;k<6;k++) plotW(x - (3+k)*dir, y + (hash2(k,Math.floor(t*10),2)-0.5)*2, col.foam, 0.9);
        void cyc;
      } else {
        const x = sf.x0 + Math.sin(t*0.2 + sf.ph)*6, d = surfZone + 4 + Math.sin(t*0.13 + sf.ph)*4, xi = clamp(Math.round(x),0,W-1), y = shore[xi] - d;
        for (let v=0;v<6;v++) plotW(x, y+v, v === 0 ? mix(sf.board,WHITE,0.4) : sf.board);
        plotW(x, y+1, sf.hair); plotW(x, y+2, sf.suit); plotW(x, y+3, sf.suit);
        const arm = Math.floor(t*3 + sf.ph) % 2; plotW(x + (arm ? -1 : 1), y+2, sf.skin); plotW(x + (arm ? -2 : 2), y+3, col.foam, 0.6);
      }
    }
    for (const pg of penguins){ if (!pg.swim) continue; const x = pg.x + Math.sin(t*0.6 + pg.ph)*10, y = pg.y + Math.cos(t*0.5 + pg.ph)*3; plotW(x, y, [20,22,28]); plotW(x+1, y, [230,230,226]); plotW(x-1, y, col.foam, 0.6); plotW(x-2, y, col.foam, 0.4); }

    // --- boats ---
    const drawShape = (cx, cy, ang, rad, colorAt, onWater) => {
      const ca = Math.cos(ang), sa = Math.sin(ang), set = onWater ? plotW : plot;
      for (let yy=Math.floor(cy-rad); yy<=cy+rad; yy++) for (let xx=Math.floor(cx-rad); xx<=cx+rad; xx++){
        const dx = xx-cx, dy = yy-cy, u = dx*ca + dy*sa, v = -dx*sa + dy*ca;
        const c = colorAt(u, v); if (c) set(xx, yy, c);
      }
    };
    const hullW = (u, L, Bm, bow=0.45) => { const un = u/(L/2); if (un < -1 || un > 1) return -1; return Bm/2 * (un > bow ? Math.sqrt(Math.max(0, 1 - ((un-bow)/(1-bow))**2)) : (un < -0.9 ? 0.85 : 1)); };
    const wake = (x, y, ang, L, spread=0.28, len=26) => {
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (const sg of [-1,1]) for (let k=0;k<len;k+=0.7){ if (hash2(Math.round(k*3), Math.floor(t*6), sg+7) < 0.55){ const u = -L/2 - k, v = sg*(1.5 + k*spread); plotW(x + u*ca - v*sa, y + u*sa + v*ca, col.foam, 0.8*(1 - k/len)); } }
      for (let k=0;k<8;k++){ const u = -L/2 - hash2(k,Math.floor(t*8),5)*6, v = (hash2(Math.floor(t*8),k,6)-0.5)*2; plotW(x + u*ca - v*sa, y + u*sa + v*ca, col.foam, 0.7); }
    };
    const navLights = [];
    for (const b of boats){
      if (b.skip) continue;
      if (live && !b.anchored){
        // boats keep a daily schedule; they only appear or leave while off screen
        const bx = wrapX(b.x0 + b.vx*t), offscreen = bx < -30 || bx > W + 30, want = boatActive(b.type, live.hour);
        if (b._on === undefined || offscreen) b._on = want;
        if (!b._on) continue;
      }
      let x, y, ang = b.ang, moving = false;
      if (b.anchored){ x = b.x; y = b.y + (b.beached ? 0 : Math.sin(t*1.2 + b.ph)*0.3); if (!b.beached) ang = b.ang + Math.sin(t*0.3 + b.ph)*0.05; }
      else { x = wrapX(b.x0 + b.vx*t); y = shoreAt(x) - b.d; moving = true; }
      const ty = b.type, onW = !b.beached;
      if (moving && ty !== "seaplane") wake(x, y, ang, BOATLEN[ty] || 10, ty === "jetski" || ty === "rib" ? 0.4 : 0.28, ty === "yacht" || ty === "ship" ? 34 : ty === "jetski" ? 18 : 22);
      if (!moving && !b.beached && hash2(Math.floor(t*2), b.ph*100|0, 1) < 0.3) plotW(x + Math.cos(ang)*(BOATLEN[ty]||10)/2, y + Math.sin(ang)*(BOATLEN[ty]||10)/2, col.foam, 0.5);
      const rad = (BOATLEN[ty] || 12)/2 + 8;
      const people = b.people;
      let fn;
      if (ty === "sailboat"){ const L=18, Bm=5;
        fn = (u,v) => { if (moving && u < L*0.15 && u > L*0.15 - L*0.6 && v >= -0.3 && v <= (L*0.15-u)*0.2 + 0.4) return v > (L*0.15-u)*0.2 - 0.6 ? [212,206,194] : [252,250,242];
          const hw = hullW(u,L,Bm); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return v > 0 ? [206,210,216] : [246,246,242];
          if (u > -L*0.42 && u < -L*0.2) return [120,92,64]; if (u > -L*0.18 && u < L*0.1 && Math.abs(v) < hw-1.4) return Math.abs(u) < 0.6 ? [70,90,110] : [238,238,234];
          if (Math.abs(u - L*0.15) < 0.6 && Math.abs(v) < 0.6) return [80,80,80]; return [198,158,108]; };
      } else if (ty === "yacht"){ const L=30, Bm=8;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.35); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return v > 0 ? [200,204,212] : [248,248,246];
          if (u > -L*0.38 && u < L*0.18 && Math.abs(v) < hw-1.5){ if (u > L*0.08) return [40,52,66]; if (u < -L*0.25) return Math.abs(v) < 1 ? [60,120,180] : [236,236,232]; return Math.abs(v) < hw-2.5 ? [228,230,232] : [190,196,204]; }
          if (u <= -L*0.38) return [190,150,104]; return [206,168,118]; };
      } else if (ty === "catamaran"){ const L=32, off=4;
        fn = (u,v) => { if (moving && u < 0 && u > -L*0.55 && v <= 0.3 && v >= -((-u)*0.16) - 0.4) return v < -((-u)*0.16) + 0.6 ? [214,208,196] : [252,250,242];
          for (const sg of [-1,1]){ const hw = hullW(u, L, 2.6, 0.6); if (hw >= 0 && Math.abs(v - sg*off) <= hw) return (v - sg*off) > hw*0.3 ? [200,204,210] : [246,246,242]; }
          if (Math.abs(u) > L/2 || Math.abs(v) >= off) return null;
          if (u > 0 && u < L*0.38) return (Math.round(u)+Math.round(v))%2 ? [70,82,92] : [110,124,134];
          if (u <= 0 && u > -L*0.42){ const k = Math.round(u*0.8)+Math.round(v); return (Math.abs(v) < off-1 && Math.abs(u+L*0.2) < L*0.18 && k % 5 === 0) ? people[Math.abs(k)%people.length] : [234,230,222]; } return null; };
      } else if (ty === "canoe"){ const L=28, ama=-6;
        fn = (u,v) => { const un = u/(L/2); if (Math.abs(un) <= 1){ const tp = 1 - un**4; if (Math.abs(v) <= tp*1.2){ for (let k=0;k<6;k++){ const pu = -L*0.36 + k*L*0.144; if (Math.abs(u-pu) < 0.6 && Math.abs(v) < 0.6) return HAIR[k%HAIR.length]; if (Math.abs(u-pu+1) < 0.6 && Math.abs(v) < 0.6) return people[k%people.length]; } return v < -0.4*tp ? [201,162,90] : [138,58,38]; } }
          if (Math.abs(v - ama) < 0.6 && Math.abs(u) < L*0.3) return [233,217,176]; if ((Math.abs(u - L*0.18) < 0.5 || Math.abs(u + L*0.18) < 0.5) && v >= ama && v <= 0) return [107,74,46]; return null; };
        if (moving && Math.sin(t*5) > 0.4) for (let k=0;k<6;k++){ const pu = -L*0.36 + k*L*0.144 - Math.sin(t*5)*2; plotW(x + pu*Math.cos(ang) - 2*Math.sin(ang), y + pu*Math.sin(ang) + 2*Math.cos(ang), col.foam, 0.85); }
      } else if (ty === "longtail"){ const L=24, Bm=3.6;
        fn = (u,v) => { if (u < -L/2 && u > -L/2-6 && Math.abs(v) < 0.6) return [60,60,60]; const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw) { if (u > L/2-1 && u < L/2+2 && Math.abs(v) < 1.5 && hash2(Math.round(u),Math.round(v),Math.floor(t*6)) < 0.6) return [b.c1,b.c2,[250,220,60]][Math.floor(hash2(Math.round(u),Math.round(v),2)*3)]; return null; }
          if (u > -L*0.25 && u < L*0.15) return (Math.round(u) % 3 === 0) ? mix(b.c3, BLACK, 0.2) : b.c3; return Math.abs(v) > hw-1 ? [120,82,50] : [160,116,72]; };
        if (moving) for (let k=0;k<6;k++) plotW(x - (L/2+6+k)*Math.cos(ang) + (hash2(k,Math.floor(t*10),1)-0.5)*2, y - (L/2+6+k)*Math.sin(ang), col.foam, 0.8);
      } else if (ty === "panga"){ const L=16, Bm=5;
        fn = (u,v) => { if (u < -L/2 && u > -L/2-2 && Math.abs(v) < 1) return [40,40,44]; const hw = hullW(u,L,Bm,0.4); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return [60,110,180]; if (Math.abs(u) % 4 < 0.7) return [230,230,226];
          if (Math.abs(u + L*0.3) < 0.8 && Math.abs(v) < 0.8) return b.skin; if (Math.abs(u + L*0.3 + 1) < 0.8 && Math.abs(v) < 0.8) return people[0]; return [180,214,226]; };
      } else if (ty === "caique"){ const L=14, Bm=5;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.35); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return [b.c1, [44,96,182], [200,50,40]][Math.floor((b.ph*10)%3)]; if (u < -L*0.15 && u > -L*0.45 && Math.abs(v) < hw-1.2) return [244,242,236]; return [196,150,96]; };
      } else if (ty === "dhoni"){ const L=26, Bm=6;
        fn = (u,v) => { if (u > L/2 && u < L/2+4 && Math.abs(v) < 0.5) return [130,90,50]; const hw = hullW(u,L,Bm,0.4); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return [118,80,46];
          if (u > -L*0.4 && u < L*0.25) return Math.abs(v) < 0.6 ? [220,216,206] : [246,244,238]; return [168,124,78]; };
      } else if (ty === "rowboat"){ const L=9, Bm=4;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw){ if (Math.abs(u) < 0.6 && Math.abs(v) < hw+4 && Math.abs(v) > hw && Math.sin(t*2+b.ph) > 0) return [150,110,70]; return null; }
          if (Math.abs(v) > hw-1) return [b.c1[0]*0.8, b.c1[1]*0.8, b.c1[2]*0.8]; if (Math.abs(u) < 0.6 && Math.abs(v) < 0.6) return b.skin; return [176,132,86]; };
      } else if (ty === "kayak"){ const L=9, Bm=2.2;
        const pside = Math.floor(t*1.2 + b.ph) % 2 ? 1 : -1;
        fn = (u,v) => { if (Math.abs(u) < 0.7 && v*pside > 1 && v*pside < 4) return [50,50,50]; const hw = hullW(u,L,Bm,0.2); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(u) < 0.7) return b.skin; if (Math.abs(u+1) < 0.7) return people[0]; return b.c1; };
        if (moving) plotW(x - pside*3.5*Math.sin(ang), y + pside*3.5*Math.cos(ang), col.foam, 0.8);
      } else if (ty === "sup"){ const L=12, Bm=2.6;
        const side = Math.floor(t*0.9 + b.ph) % 2 ? 1 : -1;
        fn = (u,v) => { if (Math.abs(u-0.5) < 0.6 && v*side > 1 && v*side < 4) return [60,50,40]; const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(u) < 0.8 && Math.abs(v) < 1) return Math.abs(v) < 0.5 && u > 0 ? [40,30,25] : people[0]; return Math.abs(v) < 0.5 ? b.c1 : [246,246,240]; };
      } else if (ty === "jetski"){ const L=6, Bm=3;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(u) < 0.8 && Math.abs(v) < 0.8) return people[0]; return u > 1 ? b.c1 : [240,240,236]; };
        if (moving) for (let k=0;k<14;k++) plotW(x - (4+k)*Math.cos(ang) + (hash2(k,Math.floor(t*12),3)-0.5)*k*0.3, y - (4+k)*Math.sin(ang) + (hash2(Math.floor(t*12),k,4)-0.5)*k*0.3, col.foam, 0.9);
      } else if (ty === "rib"){ const L=8, Bm=4;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1 || u > L/2-1.5) return [232,90,40]; if (Math.abs(u) < 0.8 && Math.abs(v) < 0.8) return [242,200,64]; return [50,52,58]; };
      } else if (ty === "trawler"){ const L=22, Bm=7;
        fn = (u,v) => { if (Math.abs(u) < 0.6 && Math.abs(v) < 10 && Math.abs(v) > Bm/2) return [70,70,70]; const hw = hullW(u,L,Bm,0.4); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1) return [40,70,120];
          if (u > -L*0.05 && u < L*0.25 && Math.abs(v) < hw-1.2) return u > L*0.18 ? [40,50,60] : [240,240,236]; return [150,150,140]; };
      } else if (ty === "ship"){ const L=60, Bm=13;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.55); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1.2) return [150,40,34];
          if (u > -L*0.42 && u < L*0.05 && Math.abs(v) < hw-2){ if (u > -L*0.02) return [40,50,62]; return (Math.round(u) % 4 === 0 && Math.abs(v) > hw-3.5) ? [60,70,84] : [238,238,234]; }
          if (u > L*0.05 && u < L*0.4 && Math.abs(v) < 1) return [200,200,196]; return [74,84,96]; };
      } else if (ty === "zodiac"){ const L=8, Bm=4;
        fn = (u,v) => { const hw = hullW(u,L,Bm,0.3); if (hw < 0 || Math.abs(v) > hw) return null; if (Math.abs(v) > hw-1 || u > L/2-1.5) return [70,72,78]; if (Math.abs(u) < 2.5 && Math.abs(v) < 1) return Math.round(u) % 2 ? [240,110,40] : [230,90,30]; return [40,42,46]; };
      } else if (ty === "seaplane" || ty === "seaplaneDock"){ const L=20;
        fn = (u,v) => { if (Math.abs(u - L*0.1) < 1.6 && Math.abs(v) < 13) return Math.abs(v) > 11 ? [200,50,40] : [244,244,240]; if (Math.abs(u + L*0.42) < 1 && Math.abs(v) < 4) return [244,244,240];
          if (Math.abs(u) <= L/2 && Math.abs(v) < 1.3*(u > L*0.4 ? (L/2-u)/(L*0.1) : 1)) return Math.abs(v) < 0.5 ? [44,96,182] : [240,240,236];
          if (Math.abs(u) < L*0.4 && Math.abs(Math.abs(v) - 4) < 0.8) return [200,204,210];
          if (u > L/2 && u < L/2+1.5 && Math.abs(v) < 3 && moving) return bay(Math.round(u*3), Math.round(v*3)+Math.floor(t*20)) < 0.4 ? [160,160,160] : null; return null; };
      }
      else if (ty === "windsurf"){ const L=8, lean = 2.5 + Math.sin(t*1.3 + b.ph)*0.6;
        fn = (u,v) => { const sv = v*Math.sign(b.vx || 1);
          if (u > -2.5 && u < 2.5 && sv < -0.4 && sv > -lean - 3 + Math.abs(u)*0.9) return Math.abs(u) < 0.6 ? [40,40,44] : (u > 0 ? b.c1 : mix(b.c1, WHITE, 0.4));
          if (Math.abs(u+0.5) < 0.7 && Math.abs(sv) < 0.6) return b.skin; if (Math.abs(u-0.5) < 0.6 && Math.abs(sv) < 0.6) return b.people[0];
          const hw = hullW(u, L, 2, 0.3); if (hw < 0 || Math.abs(v) > hw) return null; return [246,246,242]; };
        if (moving) for (let k=0;k<8;k++) plotW(x - (4+k)*Math.cos(ang) + (hash2(k,Math.floor(t*10),5)-0.5)*1.5, y - (4+k)*Math.sin(ang), col.foam, 0.8);
      } else if (ty === "kitesurf"){ const L=5;
        fn = (u,v) => { if (Math.abs(u) < 0.7 && Math.abs(v) < 0.7) return b.skin; if (Math.abs(u+1) < 0.6 && Math.abs(v) < 0.6) return b.people[0]; const hw = hullW(u, L, 1.6, 0.3); if (hw < 0 || Math.abs(v) > hw) return null; return b.c2; };
        if (moving) for (let k=0;k<10;k++) plotW(x - (3+k)*Math.cos(ang) + (hash2(k,Math.floor(t*12),6)-0.5)*k*0.25, y - (3+k)*Math.sin(ang), col.foam, 0.85);
        // the kite flies up-wind and ahead, on two lines
        const kx = x + Math.cos(ang)*10 + Math.sin(t*0.8 + b.ph)*3, ky = y - 22 + Math.cos(t*0.6 + b.ph)*2;
        for (let j=1;j<14;j++) plot(x + (kx-x)*j/14, y + (ky-y)*j/14, [230,230,230], 0.35);
        for (let a=-4;a<=4;a++){ const yy = ky + (a*a)*0.18; plot(kx + a, yy, Math.abs(a) > 2 ? b.c1 : mix(b.c1, WHITE, 0.3)); plot(kx + a, yy - 1, mix(b.c1, BLACK, 0.2)); }
        plot(kx + SVd[0]*8, ky + SVd[1]*8 + 22, SHADOW, 0.2);
      }
      if (!fn) continue;
      drawShape(x, y, ang, rad, fn, onW);
      if (lightsOn && !b.beached){ const L = BOATLEN[ty] || 10; navLights.push([x + Math.cos(ang)*L*0.35, y + Math.sin(ang)*L*0.35, ty]); }
    }

    // --- land life ---
    const carVis = live ? clamp(0.2 + live.crowd, 0.15, 1) : night ? 0.25 : 1;
    for (const car of cars){ car._on = false; if (car.vis > carVis) continue;
      const ln = car.lane, s = (((car.s0 + car.v*t) % ln.L) + ln.L) % ln.L; let k = 1; while (k < ln.cum.length-1 && ln.cum[k] < s) k++;
      const a = ln.pts[k-1], b2 = ln.pts[k], sl = (ln.cum[k] - ln.cum[k-1]) || 1, f = (s - ln.cum[k-1])/sl, x = a[0] + (b2[0]-a[0])*f, y = a[1] + (b2[1]-a[1])*f, ux = (b2[0]-a[0])/sl, uy = (b2[1]-a[1])/sl;
      if (x < -6 || y < -6 || x > W+6 || y > H+6) continue;
      for (let u=-3; u<=3; u+=0.5) plot(x + ux*u + 1, y + uy*u + 1, SHADOW, 0.25*AMT/0.4);
      for (let u=-3; u<=3; u+=0.5) for (let v=-1.2; v<=1.2; v+=0.6){ let c = car.c; if (u > 0.8 && u < 1.9) c = [44,54,68]; else if (u < -1.7 && u > -2.6) c = [58,68,82]; else if (Math.abs(v) < 0.4 && u > -1.7 && u <= 0.8) c = mix(car.c, WHITE, 0.14); plot(x + ux*u - uy*v, y + uy*u + ux*v, c); }
      car._on = true; car._x = x; car._y = y; car._ux = ux; car._uy = uy; }
    for (const sp of strollers){ if (live ? sp.vis > live.walkers : !visible(sp.vis*0.6)) continue;
      const wy = sp.way, s0 = (sp.s0 + sp.v*t) % (2*wy.L), s = s0 < wy.L ? s0 : 2*wy.L - s0; let k = 1; while (k < wy.cum.length-1 && wy.cum[k] < s) k++;
      const a = wy.pts[k-1], b2 = wy.pts[k], sl = (wy.cum[k] - wy.cum[k-1]) || 1, f = (s - wy.cum[k-1])/sl, x = a[0] + (b2[0]-a[0])*f, y = a[1] + (b2[1]-a[1])*f;
      if (x < 0 || y < 0 || x >= W || y >= H) continue; const step = Math.floor(t*4 + sp.s0) % 2;
      plot(x, y-1, sp.hair); plot(x, y, sp.shirt); plot(x + (step ? -1 : 1), y, sp.skin, 0.8); plot(x, y+1, sp.skin, step ? 1 : 0.6); }
    for (const tb of baskers){ const ca = Math.cos(tb.ang), sa = Math.sin(tb.ang), breath = Math.sin(t*0.25 + tb.ph) > 0.92 ? 0.6 : 0;
      for (let yy=-5;yy<=5;yy++) for (let xx=-5;xx<=5;xx++){ const a = xx*ca + yy*sa, b2 = -xx*sa + yy*ca, sh = (a/2.8)**2 + (b2/2.2)**2; let c = null;
        if (sh < 1) c = sh < 0.25 ? [150,128,78] : (Math.round(a) + Math.round(b2)) % 2 ? [116,96,58] : [96,80,48];
        else if (a > 2.5 && a < 4.2 + breath && Math.abs(b2) < 0.9) c = [150,142,108];
        else if (a > 0.3 && a < 1.8 && Math.abs(b2) > 2 && Math.abs(b2) < 3.8) c = [128,120,90];
        else if (a > -3.2 && a < -2 && Math.abs(b2) > 1 && Math.abs(b2) < 2.3) c = [128,120,90];
        if (c) plot(tb.x + xx, tb.y + yy, c); }
      if (tb.fans && visible(tb.fans[5])){ const fx = tb.x + 7, fy = tb.y + 4; plot(fx, fy, tb.fans[2]); plot(fx, fy+1, tb.fans[0]); plot(fx+3, fy+1, HAIR[0]); plot(fx+3, fy+2, tb.fans[3]); } }
    for (const cp of camps){ cp.ppl.forEach(([sk, cl, hr, v], k) => { if (!visible(v)) return; const px = cp.x + [-2, 9, 3][k], py = cp.y + [3, 5, 9][k]; plot(px, py, hr); plot(px, py+1, cl); plot(px, py+2, sk); });
      if (visible(0.3)){ plot(cp.x + 9, cp.y + 1, cp.cooler); plot(cp.x + 10, cp.y + 1, cp.cooler); plot(cp.x + 9, cp.y + 2, mix(cp.cooler, BLACK, 0.2)); plot(cp.x + 10, cp.y + 2, mix(cp.cooler, BLACK, 0.2)); } }
    for (const tr of trucks){ tr.q.forEach(([sk, cl, hr, v], k) => { if (!visible(v) || night) return; const px = tr.x + 7, py = tr.y + 4 + k*2 + (k > 1 ? 1 : 0); plot(px, py, hr); plot(px+1, py, cl); });
      if (visible(0.4)){ plot(tr.x + 8, tr.y + 8, tr.q[0][0]); plot(tr.x + 11, tr.y + 12, tr.q[1][1]); } }
    for (const ck of chickens){ if (night) continue; const peck = Math.sin(t*3 + ck.ph) > 0.6 ? 1 : 0, x = ck.x + Math.sin(t*0.25 + ck.ph)*3, y = ck.y + Math.cos(t*0.2 + ck.ph)*2;
      plot(x, y, ck.c); plot(x+1, y, ck.c); plot(x - 1, y - 1, mix(ck.c, BLACK, 0.4)); plot(x + 2, y + peck, [214,40,36]); }
    for (const wk of walkers){ if (live ? wk.vis > live.walkers : !visible(wk.vis*0.5)) continue;
      const x = wrapX(wk.x0 + wk.vx*t), xi = Math.round(x);
      if (xi<0||xi>=W) continue;
      const y = wk.path ? wk.y : shore[xi] + wk.off, yi = Math.round(y);
      if (yi<0||yi>=H) continue;
      if (!wk.path && T[yi*W+xi] !== 1) continue;
      const step = Math.floor(t*4 + wk.x0) % 2;
      plot(x, y, wk.hair); plot(x-1, y+1, wk.skin); plot(x, y+1, wk.shirt); plot(x+1, y+1, wk.skin); plot(x + (step ? -0.5 : 0.5), y+2, wk.skin);
      if (wk.dog){ const dx = x - Math.sign(wk.vx)*5 + Math.sin(t*3 + wk.x0)*1.5; plot(dx, y+2, wk.dog); plot(dx+1, y+2, wk.dog); plot(dx + Math.sign(wk.vx), y+1, wk.dog); }
    }
    for (const cb of crabs){ const x = cb.x + Math.sin(t*0.8 + cb.ph)*3, xi = clamp(Math.round(x),0,W-1), y = shore[xi] + cb.off; if (T[Math.round(y)*W+xi] !== 1) continue; if (Math.sin(t*0.3 + cb.ph) > -0.2){ plot(x, y, cb.c); plot(x+1, y, cb.c); } }
    for (const pg of penguins){ if (pg.swim) continue; const x = pg.x + Math.sin(t*0.2 + pg.ph)*3*pg.vx, y = pg.y, w = Math.floor(t*5 + pg.ph) % 2;
      const xi = clamp(Math.round(x),0,W-1), yi = clamp(Math.round(y),0,H-1); if (T[yi*W+xi] === 0) continue;
      plot(x, y, [20,22,28]); plot(x, y+1, [20,22,28]); plot(x+1, y, [236,236,232]); plot(x + (w ? 1 : 0), y+2, [60,60,60]); }
    for (const tt of tortoises){ const x = tt.x + Math.sin(t*0.05 + tt.ph)*6, y = tt.y; for (let yy=-2;yy<=2;yy++) for (let xx=-3;xx<=3;xx++){ if (xx*xx/9 + yy*yy/4 > 1.1) continue; plot(x+xx, y+yy, (Math.abs(xx)+Math.abs(yy)) % 2 ? [92,80,60] : [120,104,78]); } plot(x+4, y, [130,124,108]); }
    if (volley){ const { x, y, cols } = volley; for (let yy=0;yy<12;yy++) plot(x+13, y+yy, [240,240,236]); plot(x+13, y-1, [80,80,80]); plot(x+13, y+12, [80,80,80]);
      const pos = [[4,3],[6,8],[20,4],[22,9]]; pos.forEach(([px,py],k) => { const hop = Math.sin(t*4 + k) > 0.7 ? -1 : 0; plot(x+px, y+py+hop, k < 2 ? cols[0] : cols[1]); plot(x+px, y+py-1+hop, HAIR[k]); });
      const bp = (Math.sin(t*1.5)+1)/2, bx = x + 5 + bp*16, by = y + 6 - Math.sin(bp*Math.PI)*5; plot(bx, by, [250,250,240]); plot(bx+2, by+6, SHADOW, 0.3); }
    for (const [fx,fy] of flags){ const fl = Math.floor(t*6) % 2; plot(fx+1, fy-1+fl*0, [214,58,48]); plot(fx+2, fy-1, [214,58,48]); plot(fx+1, fy, [242,200,64]); plot(fx+2+fl, fy, [242,200,64]); }

    // --- canopy ---
    if (!canopyList){ canopyList = []; for (let i=0;i<N;i++) if (canopy[i]) canopyList.push(i); }
    for (const i of canopyList) out[i] = canopy[i];
    for (const pl of palms){
      const st = Math.round(Math.sin(t*1.1 + pl.ph)*3) + 3;
      const [ids, cols] = palmSprite(pl, st); for (let k=0;k<ids.length;k++) out[ids[k]] = cols[k];
      plot(pl.x, pl.y, [120,86,46]); plot(pl.x+1, pl.y, [96,70,40]);
    }

    // --- air: canopies & kites & birds ---
    if (!night) for (const ch of chutes){ const f = ((t + ch.ph) % ch.per)/ch.per; if (f > 0.85) continue; const x = ch.x0 + ch.drift*f*20 + Math.sin(t*0.3 + ch.ph)*2, y = -6 + f*H*0.7;
      for (let a=-4;a<=4;a++) for (let r=0;r<2;r++) plot(x + a, y + r + Math.abs(a)*0.1, (a + 4) % 3 === 0 ? ch.c[1] : ch.c[0]);
      for (let j=1;j<4;j++){ plot(x - 3 + j*0.8, y + 2 + j, [220,220,220], 0.4); plot(x + 3 - j*0.8, y + 2 + j, [220,220,220], 0.4); }
      plot(x, y + 6, [30,30,34]); plot(x + SVd[0]*10, y + SVd[1]*10 + 40, SHADOW, 0.2); }
    // --- air: kites & birds ---
    for (const k of kites){ if (night) continue; const kx = k.x + Math.sin(t*0.7 + k.ph)*4, ky = k.y - k.len + Math.cos(t*0.9 + k.ph)*2;
      plot(k.x, k.y, [40,40,40]); plot(k.x, k.y+1, k.c[0]);
      for (let j=1;j<10;j++) plot(k.x + (kx-k.x)*j/10, k.y + (ky-k.y)*j/10, [240,240,240], 0.5);
      plot(kx, ky-1, k.c[0]); plot(kx-1, ky, k.c[0]); plot(kx+1, ky, k.c[1]); plot(kx, ky+1, k.c[1]); plot(kx, ky, k.c[0]);
      for (let j=2;j<6;j++) plot(kx + Math.sin(t*4 + j)*1, ky + j, j%2 ? k.c[0] : k.c[1]);
      plot(kx + SVd[0]*6, ky + SVd[1]*6 + 10, SHADOW, 0.25); }
    for (const bd of birds){
      let x, y;
      if (bd.circle){ x = bd.x0 + Math.cos(t*0.4 + bd.ph)*bd.r; y = bd.y0 + Math.sin(t*0.4 + bd.ph)*bd.r*0.6; }
      else { x = wrapX(bd.x0 + bd.vx*t); y = bd.y0 + Math.sin(t*0.5 + bd.ph)*4 + bd.vy*t*0.05; }
      if (y < 0 || y >= H) continue;
      const flap = Math.floor(t*(bd.kind === "pelican" ? 3 : 6) + bd.ph) % 2;
      const BC = BIRDC[bd.kind], c = BC ? BC[0] : night ? [200,200,210] : [250,250,250], tip = BC ? BC[1] : [70,70,76];
      plot(x + SVd[0]*3 + 8, y + SVd[1]*3 + 12, SHADOW, 0.22);
      plot(x, y, c); plot(x-1, y - flap, c); plot(x+1, y - flap, c); plot(x-2, y - flap*0 + (flap ? -1 : 1)*0, tip); plot(x+2, y, tip);
      if (bd.kind === "pelican"){ plot(x-3, y, tip); plot(x+3, y, tip); plot(x, y-1, [230,200,120]); }
      if (bd.kind === "frigate"){ plot(x-3, y-1, c); plot(x+3, y-1, c); plot(x-4, y, tip); plot(x+4, y, tip); plot(x, y+1, tip); plot(x-1, y+2, tip); plot(x+1, y+2, tip); }
    }

    // --- weather (drawn before the light grade, so fog and cloud take on the time of day) ---
    if (cloudAmt > 0.01 || fogAmt > 0.01){
      const step = 2, cw = Math.ceil(W/step), ch = Math.ceil(H/step), wind = 5*FQ, cs = 0.010/FQ;
      for (let by=0; by<ch; by++) for (let bx=0; bx<cw; bx++){
        const X = bx*step, Y = by*step;
        let shade = 0, cloud = 0, fog = 0;
        if (cloudAmt > 0.01){ const ct = (1 - cloudAmt)*0.22;
          if (!cloudTex) cloudTex = makeTex(cs, cs*1.5, 90);
          const n = cloudTex.at(X - t*wind, Y), ns = cloudTex.at(X - SVd[0]*9*FQ - t*wind, Y - SVd[1]*9*FQ);
          shade = ns > 0.57 + ct ? Math.min(1, (ns-0.57-ct)*8) : 0;
          cloud = n > 0.63 + ct ? Math.min(0.9, (n-0.63-ct)*5) : 0;
        }
        if (fogAmt > 0.01){ if (!fogTex) fogTex = makeTex(cs*1.3, cs*2.2, 92); const n = fogTex.at(X - t*wind*0.4, Y); fog = clamp(fogAmt*0.55 + (n - 0.45)*1.4*Math.min(1, fogAmt*1.8), 0, 0.92); }
        if (shade <= 0 && cloud <= 0 && fog <= 0) continue;
        const sa = AMT*0.85 + 0.1;
        for (let yy=0; yy<step; yy++) for (let xx=0; xx<step; xx++){
          const x = X+xx, y = Y+yy; if (x >= W || y >= H) continue;
          const i = y*W+x, bz = BAYER[(y&3)*4+(x&3)]; let v = out[i], ch = false;
          if (shade > 0 && shade*0.9 > bz){ v = mixP(v, SHADOW[0],SHADOW[1],SHADOW[2], sa); ch = true; }
          if (fog > 0){ const f = Math.floor(fog*(T[i] !== 0 ? 0.75 : 1)*6 + bz)/6; if (f > 0){ v = mixP(v, FOGC[0],FOGC[1],FOGC[2], f); ch = true; } }
          if (cloud > 0){ if (cloud > bz*0.9){ v = mixP(v, 250,250,252, 0.85); ch = true; } else if (cloud*1.6 > bz){ v = mixP(v, 250,250,252, 0.4); ch = true; } }
          if (ch) out[i] = v;
        }
      }
    }
    const fr = still ? 3 : t;
    if (rainAmt > 0.01){
      const nR = Math.round(W*H/260*rainAmt), len = rainAmt > 1.5 ? 4 : 3;
      for (let k=0;k<nR;k++){
        const sp = 90 + hash2(k,3,sd)*60, x = ((hash2(k,1,sd)*W - fr*sp*0.25) % W + W) % W, y = ((hash2(k,2,sd)*H + fr*sp) % H + H) % H;
        for (let j=0;j<len;j++) plot(x - j*0.35, y - j, [210,220,228], 0.45);
      }
      const slot = Math.floor(fr*3), ph = (fr*3) % 1, rr = 1 + Math.floor(ph*2);
      for (let k=0;k<Math.round(W*H/500*rainAmt);k++){
        const x = Math.floor(hash2(k,slot,sd+5)*W), y = Math.floor(hash2(slot,k,sd+6)*H), i = y*W+x;
        if (T[i] === 0){ for (const [dx,dy] of [[rr,0],[-rr,0],[0,rr],[0,-rr]]) plotW(x+dx, y+dy, [200,215,225], 0.5*(1-ph)); }
        else plot(x, y, [190,200,208], 0.35);
      }
    }
    if (WX.snow){
      for (let k=0, n=Math.round(W*H/170); k<n; k++){
        const big = hash2(k,4,sd) < 0.2, sp = big ? 14 : 8;
        const x = ((hash2(k,1,sd)*W + Math.sin(fr*0.8 + k)*3 + fr*3) % W + W) % W, y = ((hash2(k,2,sd)*H + fr*sp) % H + H) % H;
        plot(x, y, [250,252,255], big ? 1 : 0.8); if (big){ plot(x+1, y, [250,252,255], 0.7); plot(x, y+1, [250,252,255], 0.7); }
      }
    }

    // --- lighting grade ---
    const G = (live && live.grade) || TOD, M = G.mul, Ad = G.add, gr = live && live.grey !== undefined ? live.grey : (WX.grey || 0), dk = live && live.dark !== undefined ? live.dark : (WX.dark || 1);
    if (gr || dk !== 1 || M[0] !== 1 || M[1] !== 1 || M[2] !== 1 || Ad[0] || Ad[1] || Ad[2]){
      for (let i=0;i<N;i++){ const v = out[i]; let r = v&255, gg = v>>8&255, bb = v>>16&255;
        if (gr){ const l = 0.3*r + 0.59*gg + 0.11*bb; r += (l-r)*gr; gg += (l-gg)*gr; bb += (l-bb)*gr; }
        r = r*dk*M[0]+Ad[0]; gg = gg*dk*M[1]+Ad[1]; bb = bb*dk*M[2]+Ad[2];
        r = r > 255 ? 255 : r; gg = gg > 255 ? 255 : gg; bb = bb > 255 ? 255 : bb; out[i] = ((255<<24)|((bb|0)<<16)|((gg|0)<<8)|(r|0))>>>0; }
    }

    if (WX.lightning && !still && (t % 7.3) < 0.14){
      for (let i=0;i<N;i++){ const v = out[i]; const r = Math.min(255, (v&255)*1.3+70), gg = Math.min(255, (v>>8&255)*1.3+72), bb = Math.min(255, (v>>16&255)*1.3+80); out[i] = ((255<<24)|((bb|0)<<16)|((gg|0)<<8)|(r|0))>>>0; }
    }

    // --- emissive light ---
    const tg = Math.floor(t*6);
    for (let k=0;k<Math.round((live ? live.glint : TOD.glint*(WX.glint ?? 1))*W*H/57600);k++){ const n = Math.floor(hash2(k,tg,sd)*waterIdx.length); if (waterDn[n] < 14 || WSH[waterIdx[n]]) continue; out[waterIdx[n]] = pack(live ? live.glintC : TOD.glintC); }
    const glow = (x, y, c, r, a) => { if (fogAmt > 0.2 || rainAmt > 0.2) r = Math.round(r*1.8); for (let dy=-r; dy<=r; dy++) for (let dx=-r; dx<=r; dx++){ const d = dx*dx+dy*dy; if (d > r*r) continue; if (bay(x+dx, y+dy) < a*(1 - d/(r*r+1))) plot(x+dx, y+dy, c, 0.35); } };
    const flame = (x, y, big=1) => { const f = hash2(x, y, Math.floor(t*10)); glow(x, y-1, [255,170,80], 2+big, 0.9); plot(x, y-1, f < 0.5 ? [255,210,90] : [255,140,50]); plot(x, y-2, f < 0.3 ? [255,240,170] : [255,170,70], f < 0.7 ? 1 : 0.5); if (big > 1){ plot(x-1, y-1, [255,150,60]); plot(x+1, y-1, [255,180,70]); } };
    if (lightsOn){
      for (const [x,y] of torches) flame(x, y);
      for (const [x,y] of rockTorches){ plot(x, y, [90,60,34]); flame(x, y); }
      for (const [x,y] of firepits) flame(x, y, 2);
      for (const l of villaLights){
        if (l.window && !l.on) continue;
        if (l.string){ plot(l.x, l.y, [[255,200,90],[255,120,120],[140,220,255]][(l.x>>1)%3]); continue; }
        glow(l.x, l.y, [255,200,120], 3, night ? 0.9 : 0.5); plot(l.x, l.y, [255,226,150]);
      }
      if (night) for (const [x,y,ty] of navLights){ plot(x, y, [255,250,230]); if (ty === "yacht" || ty === "trawler" || ty === "ship"){ glow(Math.round(x), Math.round(y), [255,230,170], 4, 0.6); } }
      if (lighthouse){ const ang = t*0.8, { x, y } = lighthouse;
        const BL = 70*FS; for (let r=3; r<BL; r++) for (let w=-r*0.12; w<=r*0.12; w+=0.7){ const px = x + Math.cos(ang)*r - Math.sin(ang)*w, py = y + Math.sin(ang)*r + Math.cos(ang)*w; if (bay(Math.round(px),Math.round(py)) < 0.55*(1 - r/BL)) plot(px, py, [255,240,190], 0.45); }
        plot(x, y, [255,250,210]); glow(x, y, [255,240,190], 4, 1); }
      if (diver && lightsOn){ const cyc = t % 12;
        if (cyc < 7){ plot(diver.x, diver.y, [120,70,45]); plot(diver.x, diver.y-1, [30,24,20]); }
        else if (cyc < 8) plot(diver.x, diver.y - (cyc-7)*10, [120,70,45]);
        else if (cyc < 10.5){ const f = (cyc-8)/2.5, rr = 1 + f*6; for (let a=0;a<6.28;a+=0.5/rr) plotW(diver.x + Math.cos(a)*rr, diver.y - 10 + Math.sin(a)*rr*0.8, [230,220,210], 1-f*0.7); } }
      for (const car of cars){ if (!car._on) continue; const fx = car._x + car._ux*3.5, fy = car._y + car._uy*3.5;
        if (night){ for (let k=1;k<6;k++) plot(fx + car._ux*k, fy + car._uy*k, [255,240,190], 0.35*(1 - k/6)); }
        plot(fx, fy, [255,250,220]); plot(car._x - car._ux*3.4, car._y - car._uy*3.4, [230,40,40]); }
      if (night && B.bio) for (const i of crest) out[i] = pack(mix(unpack(out[i]), [90,240,255], 0.85));
    }
  }

  return { W, H, draw, base, wshade, shore, terrain: T, biome: bk, biomeName: B.name, place: B.place, tod: opts.tod || "midday", todName: TOD.name, weather: wxKey, weatherName: WX.name,
    stats: { whales: whales.filter(w => !w.calf && (whales.indexOf(w) === 0 || w.kind !== "orca" || w.K !== whales[whales.indexOf(w)-1]?.K)).length, kinds: [...new Set(whales.map(w => w.kind))] } };
}
// daily boat schedules for the live wallpaper (hours, local time)
function boatActive(type, h){
  const inR = (a,b) => h >= a && h < b;
  switch (type){
    case "trawler": return true;
    case "panga": case "longtail": case "caique": case "dhoni": return inR(5, 9.5) || inR(15, 19.5);
    case "catamaran": case "ship": case "canoe": case "zodiac": case "seaplane": return inR(8.5, 18.5);
    case "kayak": case "sup": return inR(6.5, 18);
    case "windsurf": case "kitesurf": return inR(10.5, 18.3);
    case "jetski": case "rib": return inR(10, 17.5);
    default: return inR(8, 19.5);
  }
}
const BIRDC = { pelican:[[120,100,80],[60,50,40]], puffin:[[30,30,34],[240,120,40]], macaw:[[222,46,40],[40,92,210]], cormorant:[[38,38,42],[20,20,24]], frigate:[[30,30,36],[16,16,20]], tern:[[252,252,250],[40,40,44]] };
const BOATLEN = { sailboat:18, yacht:30, catamaran:32, canoe:28, longtail:24, panga:16, caique:14, dhoni:26, rowboat:9, kayak:9, sup:12, jetski:6, rib:8, trawler:22, seaplane:20, seaplaneDock:20, ship:60, zodiac:8, windsurf:8, kitesurf:5 };

if (typeof window !== "undefined") window.PixelShores = { makeScene, sceneBuilder, BIOMES, BIOME_KEYS, TODS, TOD_KEYS, biomeFor, WEATHER, WEATHER_KEYS, weatherFor };
if (typeof module !== "undefined") module.exports = { makeScene, sceneBuilder, BIOMES, BIOME_KEYS, TODS, TOD_KEYS, biomeFor, WEATHER, WEATHER_KEYS, weatherFor };
