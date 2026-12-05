// Surfers seen from above: a board with a shaped nose and tail, and on it someone standing sideways with their
// arms out, sitting astride it with their legs in the water, or lying on it paddling. Like the birds (see
// SceneBirds), the shape is worked out in the board's own frame (u toward the nose, v to its right) and every
// art pixel near it asks which part it falls in, so a board reads the same at any heading. Colours are the
// caller's: this only says which part each pixel is.

import Foundation

enum SurferPart: Int { case board, nose, suit, skin, hair, leg }
enum SurferPose: Int { case ride, sit, paddle }

struct SurferBoard {
    /// length and widest width, in art pixels, and whether the nose comes to a point (a shortboard) or is round
    var len: Double, width: Double, pointed: Bool

    static let short = SurferBoard(len: 8, width: 2.5, pointed: true)
    static let long = SurferBoard(len: 10.5, width: 2.9, pointed: false)

    /// half the board's width at u (0 off the board)
    func half(_ u: Double) -> Double {
        let n = u / (len / 2)
        if n <= -1 || n >= 1 { return 0 }
        var f = 1.0
        if n > 0.15 {
            let q = (n - 0.15) / 0.85
            f = pointed ? max(0, 1 - pow(q, 1.5)) : max(0, 1 - q * q * q).squareRoot()
        } else if n < -0.45 {
            f = 1 - 0.38 * (-n - 0.45) / 0.55      // narrowing to a squared-off tail
        }
        return width / 2 * f
    }
}

enum SurferSprite {
    /// The pixels of a surfer and board centred on the middle of the board, facing `heading` (radians, screen axes,
    /// y down). `frame` is a step (0..3) through the pose's motion: a pump of the arms, or a paddle stroke.
    /// `lean` is which side a rider leans and reaches to (-1 left of the board, 1 right).
    static func pixels(_ b: SurferBoard, heading: Double, pose: SurferPose, frame: Int, lean: Double) -> [(Int, Int, SurferPart)] {
        let c = cos(heading), sn = sin(heading), n = Int((b.len / 2 + 3).rounded(.up))
        var out: [(Int, Int, SurferPart)] = []
        var votes = [Int](repeating: 0, count: 6)
        for dy in -n...n {
            for dx in -n...n {
                for k in 0..<6 { votes[k] = 0 }
                var hit = 0
                for sy in 0..<4 {
                    for sx in 0..<4 {
                        let X = Double(dx) + (Double(sx) - 1.5) / 4, Y = Double(dy) + (Double(sy) - 1.5) / 4
                        let u = X * c + Y * sn, v = -X * sn + Y * c
                        if let p = part(b, u, v, pose, frame, lean) { votes[p.rawValue] += 1; hit += 1 }
                    }
                }
                if hit < 6 { continue }
                // the small parts that make it a person win any pixel they're much of
                let p: SurferPart = votes[SurferPart.hair.rawValue] >= 6 ? .hair
                    : votes[SurferPart.skin.rawValue] >= 5 ? .skin
                    : votes[SurferPart.leg.rawValue] >= 5 ? .leg
                    : votes[SurferPart.suit.rawValue] >= 5 ? .suit
                    : SurferPart(rawValue: votes.indices.max(by: { votes[$0] < votes[$1] })!)!
                out.append((dx, dy, p))
            }
        }
        return out
    }

    private static func part(_ b: SurferBoard, _ u: Double, _ v: Double, _ pose: SurferPose, _ frame: Int, _ lean: Double) -> SurferPart? {
        let L = b.len / 2
        switch pose {
        case .ride:
            // standing sideways in the middle of the board, knees bent, leaning into the wave: the head over the
            // body, the leading arm reaching forward and out, the trailing arm back and out the other way
            let pump = [0.0, 0.35, 0.5, 0.2][frame & 3], o = lean * 0.3
            if hypot(u - 0.35, v - lean * 0.75) < 0.58 { return .hair }
            if seg(u, v, (-0.95, o), (0.95, o)) < 0.6 { return .suit }
            if seg(u, v, (0.8, o), (2.6 + pump * 0.4, lean * (1.95 - pump))) < 0.45 { return .skin }
            if seg(u, v, (-0.8, o), (-2.5 - pump * 0.3, -lean * (1.3 + pump * 0.6))) < 0.45 { return .skin }
        case .sit:
            // astride the board, back toward the tail, legs hanging in the water either side
            let at = -L + 3.4, swing = [0.0, 0.25, 0.0, -0.25][frame & 3]
            if hypot(u - at, v) < 0.58 { return .hair }
            if hypot(u - at + 0.15, v) < 0.95 { return .suit }
            for s in [-1.0, 1.0] {
                if seg(u, v, (at + 0.4, s * 0.7), (at + 1.2, s * 1.35)) < 0.42 { return .suit }
                if seg(u, v, (at + 1.2, s * 1.55), (at + 1.6 + swing * s, s * 2.4)) < 0.45 { return .leg }
            }
        case .paddle:
            // lying flat, head up toward the nose, arms taking turns to reach forward and pull back alongside
            let head = L * 0.15 + 0.8
            if hypot(u - head, v) < 0.58 { return .hair }
            if seg(u, v, (-1.9, 0), (head - 0.6, 0)) < 0.66 { return .suit }
            if seg(u, v, (-L + 0.6, 0), (-1.9, 0)) < 0.45 { return .skin }
            let a = Double(frame & 3) / 4 * 2 * .pi
            for (s, ph) in [(-1.0, 0.0), (1.0, Double.pi)] {
                let reach = head - 0.2 + 1.6 * cos(a + ph)
                if seg(u, v, (head - 0.5, s * 0.6), (reach, s * 1.75)) < 0.42 { return .skin }
            }
        }
        // the board under it all: a lighter nose
        let w = b.half(u)
        if w > 0 && abs(v) < w { return u > L * 0.62 ? .nose : .board }
        return nil
    }

    /// distance from (u, v) to the segment a–b
    private static func seg(_ u: Double, _ v: Double, _ a: (Double, Double), _ b: (Double, Double)) -> Double {
        let ex = b.0 - a.0, ey = b.1 - a.1, l2 = ex * ex + ey * ey
        let t = l2 > 0 ? max(0, min(1, ((u - a.0) * ex + (v - a.1) * ey) / l2)) : 0
        return hypot(u - a.0 - ex * t, v - a.1 - ey * t)
    }
}

/// Each scene's surfers, worked out once per board, heading (to 32nds of a turn), pose and step, and kept.
final class SurferLooks {
    private var seen: [Int: [(Int, Int, SurferPart)]] = [:]

    func pixels(long: Bool, heading: Double, pose: SurferPose, frame: Int, lean: Double) -> [(Int, Int, SurferPart)] {
        let dir = Int((heading / (2 * .pi) * 32).rounded()) & 31, l = lean < 0 ? 0 : 1
        let key = (((long ? 1 : 0) * 32 + dir) * 3 + pose.rawValue) * 8 + (frame & 3) * 2 + l
        if let p = seen[key] { return p }
        let p = SurferSprite.pixels(long ? .long : .short, heading: Double(dir) * .pi / 16, pose: pose, frame: frame, lean: l == 0 ? -1 : 1)
        seen[key] = p
        return p
    }
}
