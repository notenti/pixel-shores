// Renders a frame of a coast to a PNG with the app's own engine, for the README's pictures and for a look
// at a place without running the app.
//
//   tools/snapshot/run.sh --coast waikiki --hour 16.5 --out waikiki.png
//   tools/snapshot/run.sh --coast cornwall --seed 12 --weather storm --hour 15 --size 864x559 --scale 2 --out storm.png
//
// --size is the art grid (a 16" MacBook Pro's screen is 864×559 at the app's standard pixel size),
// --scale enlarges each art pixel to a block of that many pixels.

import Foundation
import Metal
import ImageIO
import UniformTypeIdentifiers

var opt: [String: String] = ["coast": "auto", "seed": "1", "weather": "auto", "hour": "13", "size": "864x559", "scale": "1", "out": "snapshot.png", "settle": "3"]
var args = CommandLine.arguments.dropFirst()
let resources = URL(fileURLWithPath: args.popFirst() ?? ".")
while let k = args.popFirst() {
    guard k.hasPrefix("--"), let v = args.popFirst() else { print("usage: snapshot <resources> [--coast id] [--seed n] [--weather w] [--hour h] [--size WxH] [--scale k] [--out file.png]"); exit(1) }
    opt[String(k.dropFirst(2))] = v
}
let dims = opt["size"]!.split(separator: "x").compactMap { Int($0) }
guard dims.count == 2, let hour = Double(opt["hour"]!), let k = Int(opt["scale"]!), k >= 1 else { print("bad --size, --hour or --scale"); exit(1) }
let (W, H) = (dims[0], dims[1])

guard let engine = Engine.queue.sync(execute: { Engine(resources: resources) }) else { print("couldn't load the engine from \(resources.path)"); exit(1) }
let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .bgra8Unorm, width: W, height: H, mipmapped: false)
desc.usage = [.shaderWrite, .shaderRead]; desc.storageMode = .shared
let tex = Shader.current!.device.makeTexture(descriptor: desc)!
Engine.queue.sync {
    engine.set(["W": W, "H": H, "coast": opt["coast"]!, "seed": opt["seed"]!, "weather": opt["weather"]!, "hour": hour, "speed": 1])
}
// draw for a few seconds of animation, leaving the engine's queue free so the times of day the light blends
// between can finish building in the background
var now = 0.0, frame: Engine.Frame?
for _ in 0..<Int((Double(opt["settle"]!) ?? 3) * 10) {
    now += 100
    frame = Engine.queue.sync { _ = engine.work(budgetMs: 12); return engine.frame(nowMs: now, wantHud: true, into: tex) }
    Thread.sleep(forTimeInterval: 0.05)
}

var px = [UInt8](repeating: 0, count: W * H * 4)
tex.getBytes(&px, bytesPerRow: W * 4, from: MTLRegionMake2D(0, 0, W, H), mipmapLevel: 0)
// B, G, R, A to R, G, B, A, each art pixel a k×k block
let OW = W * k, OH = H * k
var big = [UInt8](repeating: 255, count: OW * OH * 4)
for y in 0..<OH { for x in 0..<OW {
    let s = ((y / k) * W + x / k) * 4, d = (y * OW + x) * 4
    big[d] = px[s + 2]; big[d + 1] = px[s + 1]; big[d + 2] = px[s]
} }
let ctx = CGContext(data: &big, width: OW, height: OH, bitsPerComponent: 8, bytesPerRow: OW * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
let url = URL(fileURLWithPath: opt["out"]!)
guard let dst = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { print("can't write \(url.path)"); exit(1) }
CGImageDestinationAddImage(dst, ctx.makeImage()!, nil)
CGImageDestinationFinalize(dst)
print("\(url.path): \(frame?.hud?.replacingOccurrences(of: "\n", with: " · ") ?? "")")
