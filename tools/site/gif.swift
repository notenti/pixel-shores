// Joins a directory of PNG frames (0000.png on) into a looping GIF, for the site's beach worlds.
//   gif <frames-dir> <out.gif> [delay-seconds]

import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 3 else { print("usage: gif <frames-dir> <out.gif> [delay]"); exit(1) }
let dir = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[2])
let delay = args.count > 3 ? Double(args[3])! : 0.1

let files = try FileManager.default.contentsOfDirectory(atPath: dir.path)
    .filter { $0.hasSuffix(".png") }.sorted()
guard !files.isEmpty else { print("no frames in \(dir.path)"); exit(1) }

guard let dest = CGImageDestinationCreateWithURL(out as CFURL, UTType.gif.identifier as CFString, files.count, nil) else { exit(1) }
CGImageDestinationSetProperties(dest, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
let frameProps = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: delay, kCGImagePropertyGIFUnclampedDelayTime: delay]] as CFDictionary
for f in files {
    guard let src = CGImageSourceCreateWithURL(dir.appendingPathComponent(f) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else { print("can't read \(f)"); exit(1) }
    CGImageDestinationAddImage(dest, img, frameProps)
}
guard CGImageDestinationFinalize(dest) else { print("couldn't write \(out.path)"); exit(1) }
print("\(out.path): \(files.count) frames")
