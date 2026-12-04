// How big things are on each beach, against the real thing: builds each coast the way the live wallpaper does
// and reports the scale (metres per art pixel), the sand, how much of it what's put down there takes up, how
// many people come at the busiest, and how big each of the beach's sprites would be in real life at that scale.
//
//   tools/sizes/run.sh                         every beach, at a 16" MacBook Pro's art size (864×559)
//   tools/sizes/run.sh --size 640x400          at the site's size
//   tools/sizes/run.sh --coasts waikiki --zoom 0.35   as if the beach were shown that much closer (a quick what-if)

import Foundation

var opt: [String: String] = ["coasts": "all", "seed": "1", "size": "864x559"]
var args = CommandLine.arguments.dropFirst()
let data = URL(fileURLWithPath: args.popFirst() ?? "macos/Windward/Data")
while let k = args.popFirst() {
    guard k.hasPrefix("--"), let v = args.popFirst() else { print("usage: sizes <data> [--coasts a,b|all] [--seed n] [--size WxH] [--zoom z]"); exit(1) }
    opt[String(k.dropFirst(2))] = v
}
EngineData.directory = data
let dims = opt["size"]!.split(separator: "x").compactMap { Int($0) }
let (W, H) = (dims[0], dims[1])
let coasts = opt["coasts"] == "all" ? EngineData.biomeKeys : opt["coasts"]!.split(separator: ",").map(String.init)

/// each sprite: its size in art pixels, and the real thing's size in metres (width × length, seen from above)
let sprites: [(String, Double, Double, Double, Double)] = [
    ("person standing / walking", 3, 3, 0.5, 0.3),
    ("person lying on a towel", 5, 9, 0.5, 1.75),
    ("beach towel", 5, 11, 0.9, 1.8),
    ("beach umbrella (across)", 13, 13, 2.0, 2.0),
    ("beach chair", 4, 8, 0.6, 1.0),
    ("surfboard", 3, 9, 0.55, 2.1),
    ("sun lounger", 3, 7, 0.7, 2.0),
    ("pop-up tent", 8, 8, 3.0, 3.0),
    ("sandcastle (with moat)", 9, 5, 0.8, 0.5),
    ("car", 5, 9, 1.8, 4.5),
]

print(String(format: "art grid %d×%d%@\n", W, H, opt["zoom"].map { ", zoom \($0)" } ?? ""))
print("BEACHES")
print("beach            m/px   view m   sand m²   sand deep m  towels umb chr brd tent loung  people@full  sand m²/person  sand taken")
var mppAll: [Double] = []
for coast in coasts {
    var o = SceneOptions(); o.biome = coast; o.tod = "midday"; o.weather = "clear"; o.live = true; o.whales = true
    if let z = opt["zoom"].flatMap(Double.init) { EngineData.zoomOverride = z }
    let s = Scene(seed: Double(opt["seed"]!) ?? 1, W: W, H: H, opts: o)
    s.build()
    let m = s.mpp
    mppAll.append(m)
    var sand = 0, taken = 0
    for i in 0..<(W * H) where s.T[i] == 1 { sand += 1; if s.occ[i] != 0 { taken += 1 } }
    // how far it is from the water to the back of the sand, on average across the columns that have sand
    var deep = 0.0, cols = 0.0
    for x in 0..<W { let d = Double(s.sandEnd[x]) - Double(s.shore[x]); if d > 0 { deep += d; cols += 1 } }
    let tw = s.towelsLive
    let umb = tw.filter { $0.umb != nil }.count, chr = tw.filter { $0.chair != nil }.count, brd = tw.filter { $0.board != nil }.count
    // at the busiest: a sunbather on every towel and the one in three who came with someone, everyone on a
    // lounger or at a tent, and those in the sea
    let people = Double(tw.count) * 1.6 + Double(s.seats.count) + Double(s.camps.reduce(0) { $0 + $1.ppl.count })
        + Double(s.swimmers.count + s.snorkelers.count + s.surfers.count)
    let sandM2 = Double(sand) * m * m
    print(String(format: "%-15@ %5.2f  %6.0f  %8.0f  %8.0f     %4d  %3d %3d %3d %4d %5d     %6.0f       %8.0f       %4.0f%%",
                 coast as NSString, m, Double(W) * m, sandM2, cols > 0 ? deep / cols * m : 0, tw.count, umb, chr, brd, s.camps.count, s.seats.count,
                 people, people > 0 ? sandM2 / people : 0, sand > 0 ? Double(taken) / Double(sand) * 100 : 0))
}
let mid = mppAll.sorted()[mppAll.count / 2]
print(String(format: "\nSPRITES at %.2f m/px (the middle beach)", mid))
print("sprite                        px        as drawn, m      real, m        too big by")
for (name, pw, pl, rw, rl) in sprites {
    let dw = pw * mid, dl = pl * mid
    print(String(format: "%-28@ %3.0f×%-3.0f   %4.1f × %-4.1f      %4.1f × %-4.1f      %4.1f× area", name as NSString, pw, pl, dw, dl, rw, rl, (dw * dl) / (rw * rl)))
}
