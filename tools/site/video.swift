// Joins a directory of PNG frames (0000.png on) into an H.264 MP4 for the site's beach worlds.
//   video <frames-dir> <out.mp4> [fps] [scale]        BITRATE=1500000 or QUALITY=0.8, KEYFRAME_S=1 in the environment
// One art pixel per video pixel (scale 1) holds the dithering best for the size: doubling the pixels to line
// the 4:2:0 colour samples up with the art costs more bits than it saves. A keyframe every second (KEYFRAME_S) keeps
// seeking quick; a clip that's only ever played through can space them out, which saves most of its size. Tagged BT.709, which browsers decode back to the frames' own colours.

import Foundation
import AVFoundation
import ImageIO

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: video <frames-dir> <out.mp4> [fps] [scale]"); exit(1) }
let dir = URL(fileURLWithPath: args[1]), out = URL(fileURLWithPath: args[2])
let fps = args.count > 3 ? Int32(args[3])! : 12, k = args.count > 4 ? Int(args[4])! : 1

let files = try FileManager.default.contentsOfDirectory(atPath: dir.path).filter { $0.hasSuffix(".png") }.sorted()
guard !files.isEmpty else { print("no frames in \(dir.path)"); exit(1) }
func load(_ f: String) -> CGImage {
    guard let src = CGImageSourceCreateWithURL(dir.appendingPathComponent(f) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("can't read \(f)"); exit(1) }
    return img
}
let first = load(files[0]), W = first.width * k, H = first.height * k

let env = ProcessInfo.processInfo.environment
var compression: [String: Any] = [AVVideoMaxKeyFrameIntervalKey: Int(fps) * Int(env["KEYFRAME_S"] ?? "1")!, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                                  AVVideoAllowFrameReorderingKey: false, AVVideoAverageBitRateKey: Int(env["BITRATE"] ?? "1500000")!]
if let q = env["QUALITY"].flatMap(Double.init) { compression[AVVideoQualityKey] = q; compression.removeValue(forKey: AVVideoAverageBitRateKey) }
try? FileManager.default.removeItem(at: out)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
    AVVideoCompressionPropertiesKey: compression,
    AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
writer.add(input)
writer.startWriting(); writer.startSession(atSourceTime: .zero)

for (n, f) in files.enumerated() {
    let img = n == 0 ? first : load(f)
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    guard let buf = pb else { print("no pixel buffer"); exit(1) }
    CVPixelBufferLockBaseAddress(buf, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buf), width: W, height: H, bitsPerComponent: 8,
                        bytesPerRow: CVPixelBufferGetBytesPerRow(buf), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.interpolationQuality = .none
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: W, height: H))
    CVPixelBufferUnlockBaseAddress(buf, [])
    while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.005) }
    adaptor.append(buf, withPresentationTime: CMTime(value: Int64(n), timescale: fps))
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
guard writer.status == .completed else { print("couldn't write \(out.path): \(writer.error?.localizedDescription ?? "")"); exit(1) }
print("\(out.path): \(files.count) frames at \(fps) fps, \(W)×\(H)")
