// Checks that nothing solid passes through anything else: builds coasts the way the live wallpaper does,
// runs their animation for a while and reports every pixel where two things (or a thing and a pier,
// the land, or something put down on the sand) were drawn over each other. No GPU needed.
//
//   tools/physics/run.sh                                     every coast, seeds 1-3, 10 minutes each
//   tools/physics/run.sh --coasts waikiki,maui --seeds 1-8 --minutes 30 --crowd 1
//
// It exits non-zero if anything overlapped.

import Foundation

var opt: [String: String] = ["coasts": "all", "seeds": "1-3", "minutes": "10", "size": "864x559", "step": "0.25", "hour": "12", "crowd": "cycle"]
var args = CommandLine.arguments.dropFirst()
let data = URL(fileURLWithPath: args.popFirst() ?? "macos/PixelShores/Data")
while let k = args.popFirst() {
    guard k.hasPrefix("--"), let v = args.popFirst() else { print("usage: physics <data> [--coasts a,b|all] [--seeds 1-3] [--minutes m] [--size WxH] [--step s] [--hour h] [--crowd cycle|0-1]"); exit(1) }
    opt[String(k.dropFirst(2))] = v
}
EngineData.directory = data
let dims = opt["size"]!.split(separator: "x").compactMap { Int($0) }
let (W, H) = (dims[0], dims[1]), N = W * H
let coasts = opt["coasts"] == "all" ? EngineData.biomeKeys : opt["coasts"]!.split(separator: ",").map(String.init)
let sr = opt["seeds"]!.split(separator: "-").compactMap { Int($0) }
let seeds = sr.count == 2 ? Array(sr[0]...sr[1]) : sr
let seconds = (Double(opt["minutes"]!) ?? 10) * 60, step = Double(opt["step"]!) ?? 0.25

// the frame's buffers, as the GPU would have them
func layer() -> SpriteLayer { SpriteLayer(UnsafeMutablePointer<UInt32>.allocate(capacity: N).initialized(0, N), count: N) }
extension UnsafeMutablePointer where Pointee == UInt32 { func initialized(_ v: UInt32, _ n: Int) -> Self { initialize(repeating: v, count: n); return self } }
let U = UnsafeMutablePointer<Float>.allocate(capacity: GU.allCases.count)
let palms = UnsafeMutablePointer<UInt8>.allocate(capacity: Scene.GPU_PALMS)
let rain = UnsafeMutablePointer<Float>.allocate(capacity: 65_536 * 4)
let gp = GPUFrame(U: U, towels: layer(), under: layer(), mid: layer(), top: layer(), rain: layer(), lights: layer(),
                  palms: palms, palmCapacity: Scene.GPU_PALMS, rainRecords: rain, rainCapacity: 65_536)

var bad = 0
for coast in coasts {
    for seed in seeds {
        var o = SceneOptions(); o.biome = coast; o.tod = "midday"; o.weather = "clear"; o.live = true; o.whales = true
        let t0 = Date()
        let s = Scene(seed: Double(seed), W: W, H: H, opts: o)
        s.build()
        let built = Date().timeIntervalSince(t0)
        s.overlaps = Overlaps(W: W, H: H)
        // the beach fills and empties every two minutes (people and cars coming and going), or stays as busy as asked
        var live = LiveInputs(); live.hour = Double(opt["hour"]!) ?? 12; live.wshade = s.wshade
        let fixed = Double(opt["crowd"]!)
        var t = 0.0, stillest = 0.0
        while t < seconds {
            let c = fixed ?? 0.55 + 0.45 * sin(t / 120 * 2 * Double.pi)
            live.crowd = c; live.walkers = c; live.surfers = c
            s.draw(t, live, gp)
            if let tr = s.traffic { for a in tr.agents where a.active { stillest = max(stillest, t - a.movedAt) } }
            t += step
        }
        let hits = s.overlaps!.hits
        let n = s.boats.count, travellers = s.courses.count
        print(String(format: "%-14@ seed %-3d %4.0f ms build  %3d boats %3d courses %3d cars %3d strollers  ", coast as NSString, seed, built * 1000, n, travellers, s.cars.count, s.strollers.count)
              + (hits.isEmpty ? "ok" : "OVERLAPS"))
        for (k, v) in hits.sorted(by: { $0.value > $1.value }) { print("    \(v) px  \(k)   e.g. \(s.overlaps!.examples[k] ?? "")"); bad += 1 }
        // waiting at a junction is fine; standing there for long means the traffic has locked up
        if stillest > 30 { print(String(format: "    someone in traffic stood still for %.0f s", stillest)); bad += 1 }
    }
}
exit(bad == 0 ? 0 : 1)
