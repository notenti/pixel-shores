// The scene builder, continued: everything that moves, the caustic grid and
// the wave noise, palm sprites, the cloud and fog fields, and the GPU's fixed data for the place.

import Foundation

struct WhaleKind { var L, B: Double; var c, hi: RGB; var fin: Double; var finC: RGB; var fluke: Bool; var period: (Double, Double); var blow: String; var mottle = false, callus = false, orca = false }
struct Whale { var K: WhaleKind; var kind: String; var x0, vx, d, size, period, ph: Double; var breacher: Bool; var still: Double; var calf = false }
struct Pod { var x0, vx, d: Double; var n: Int; var ph: Double }
struct Critter { var kind: String; var x, y, r, w, ph: Double; var n = 0 }
struct Pinniped { var kind: String; var x, y: Double; var on: String; var ph, dir: Double }
struct Penguin { var x, y, ph, vx: Double; var swim: Bool }
struct Tortoise { var x, y, vx, ph: Double }
struct Crab { var x, off, ph: Double; var c: RGB }
struct Swimmer { var x, y, ph: Double; var hair, skin: RGB; var board: RGB?; var vis: Double }
struct Snorkeler { var x, y, ph, drift: Double; var suit, skin: RGB; var vis: Double }
struct Surfer { var x0, ph: Double; var board, suit, skin, hair: RGB; var ride: Bool; var speed, vis: Double }
struct Walker { var path: Bool; var x0, vx, y, off: Double; var shirt, skin, hair: RGB; var dog: RGB?; var vis: Double }
struct Car { var lane: Int; var s0, v: Double; var c: RGB; var vis: Double }
struct Stroller { var way: Int; var s0, v: Double; var shirt, skin, hair: RGB; var vis: Double }
struct Kite { var x, y: Double; var c: [RGB]; var ph, len: Double }
struct Volley { var x, y: Double; var cols: [RGB] }
struct Bird { var kind: String; var x0, y0, vx, vy, ph: Double; var circle: Bool; var r: Double }
struct PoolSwimmer { var lane: Int; var speed, ph: Double; var cap: RGB }
/// A tileable noise field the clouds or fog scroll across
struct NoiseTex { var a: [Float]; var TW: Double; var tw, th: Int; var pad: Double }

extension Scene {
    static let MOVING: [String: (Double, (Double, Double), (Double, Double))] = [
        "canoe": (1, (6, 10), (24, 40)), "catamaran": (0.85, (4, 7), (40, 70)), "sup": (1, (1.5, 3.5), (10, 30)), "kayak": (1, (2, 4), (8, 30)),
        "yacht": (0.3, (5, 8), (30, 70)), "sailboat": (0.5, (3, 6), (24, 70)), "rowboat": (0.4, (1.5, 2.5), (8, 26)), "jetski": (1, (16, 24), (16, 50)),
        "longtail": (0.8, (6, 10), (14, 50)), "seaplane": (0.4, (6, 9), (30, 60)), "dhoni": (0.7, (4, 7), (24, 60)), "trawler": (0.8, (3, 5), (40, 80)),
        "rib": (1, (8, 12), (10, 30)), "panga": (0.7, (6, 10), (14, 50)), "caique": (0.6, (3, 6), (14, 50)), "ship": (0.6, (2.5, 4), (50, 90)),
        "zodiac": (1, (7, 11), (10, 40)), "windsurf": (1, (9, 15), (6, 34)), "kitesurf": (1, (11, 17), (6, 30))]
    static let WHALE_KINDS: [String: WhaleKind] = [
        "humpback": WhaleKind(L: 22, B: 6.5, c: RGB(38, 49, 59), hi: RGB(70, 84, 96), fin: 9, finC: RGB(205, 214, 216), fluke: true, period: (15, 23), blow: "bush"),
        "gray": WhaleKind(L: 20, B: 6, c: RGB(112, 118, 122), hi: RGB(150, 156, 160), fin: 3, finC: RGB(112, 118, 122), fluke: true, period: (12, 18), blow: "heart", mottle: true),
        "right": WhaleKind(L: 22, B: 8, c: RGB(26, 28, 34), hi: RGB(52, 56, 64), fin: 4, finC: RGB(26, 28, 34), fluke: true, period: (16, 24), blow: "v", callus: true),
        "orca": WhaleKind(L: 14, B: 4.5, c: RGB(18, 20, 26), hi: RGB(40, 44, 52), fin: 3, finC: RGB(18, 20, 26), fluke: false, period: (6, 9), blow: "small", orca: true)]

    func findWater(_ dmin: Double, _ dmax: Double, _ near: (Double, Double, Double)? = nil, tries: Int = 300) -> P2? {
        for _ in 0..<tries {
            var x: Double, y: Double
            if let n = near { x = n.0 + (R() - 0.5) * n.2 * 2; y = n.1 + (R() - 0.5) * n.2 * 1.6 } else { x = R() * Double(W); y = R() * Double(H) }
            x = x.rounded(.down); y = y.rounded(.down)
            if x < 2 || y < 2 || x >= Double(W) - 2 || y >= Double(H) - 2 { continue }
            let i = Int(y) * W + Int(x)
            if T[i] != 0 { continue }
            if Double(dist[i]) >= dmin && Double(dist[i]) <= dmax { return P2(x, y) }
        }
        return nil
    }

    func buildMoving() {
        let Wd = Double(W), Hd = Double(H), A = B["animals"], Bo = B["boats"], Pe = B["people"], Pr = B["props"], ST = B["siteLife"]
        let rockNear: (Double, Double, Double)? = shapes.isEmpty ? nil : { let sh = shapes[pickI(shapes.count)]; return (sh.cx, sh.cy, sh.rx * 1.6 + 6) }()
        // boats
        for ty in Bo.keys {
            let n = cnt(Bo[ty].num ?? 0)
            for _ in 0..<n {
                guard let spec = Scene.MOVING[ty] else { continue }
                let moving = R() < spec.0
                let d = min(deepCap, range(spec.2.0, spec.2.1) * FS)
                let dir: Double = R() < 0.5 ? -1 : 1, x0 = R() * Wd
                let b = Boat(type: ty, x: 0, y: 0, ang: 0)
                b.d = d; b.ph = R() * 6.28; b.coloured = true
                b.c1 = pick(CLOTH); b.c2 = pick(CLOTH); b.c3 = pick(CLOTH)
                b.people = (0..<6).map { _ in pick(CLOTH) }
                b.skin = pick(SKIN)
                if moving { b.moving = true; b.x0 = x0; b.vx = dir * range(spec.1.0, spec.1.1); b.ang = dir > 0 ? 0 : Double.pi }
                else {
                    guard let pt = findWater(spec.2.0 * FS, min(deepCap, spec.2.1 * FS)) else { continue }
                    b.x = pt.x; b.y = pt.y; b.anchored = true; b.ang = range(-0.4, 0.4) + (R() < 0.5 ? 0 : Double.pi)
                }
                boats.append(b)
            }
        }
        for b in boats where !b.coloured {
            b.coloured = true; b.c1 = pick(CLOTH); b.c2 = pick(CLOTH); b.c3 = pick(CLOTH)
            b.people = [pick(CLOTH), pick(CLOTH), pick(CLOTH)]; b.skin = pick(SKIN)
        }
        // whales
        func addWhale(_ kind: String, _ n: Int, _ calfP: Double = 0.4) {
            let K = Scene.WHALE_KINDS[kind]!
            for _ in 0..<n {
                let d = min(deepCap, range(kind == "orca" ? 28 : 40, kind == "orca" ? 60 : 78) * FS)
                let x0 = R() * Wd * 2
                let vx = (R() < 0.5 ? -1.0 : 1.0) * range(2, 4.5) * (kind == "orca" ? 2 : 1)
                let size = range(0.9, 1.2), period = range(K.period.0, K.period.1), ph = R() * 20
                let breacher = kind == "humpback" && R() < 0.35
                let still = pick([0.1, 0.2, 0.45, 0.45])
                let w = Whale(K: K, kind: kind, x0: x0, vx: vx, d: d, size: size, period: period, ph: ph, breacher: breacher, still: still)
                whales.append(w)
                if kind == "orca" {
                    let pod = 2 + pickI(3)
                    for _ in 0..<pod {
                        var o = w
                        o.x0 = w.x0 + range(-20, 20); o.d = w.d + range(-6, 6); o.size = range(0.6, 1.1); o.ph = w.ph + range(0, 1.5); o.still = pick([0.1, 0.2, 0.25])
                        whales.append(o)
                    }
                } else if R() < calfP {
                    var c = w
                    c.x0 = w.x0 - 18 * (w.vx > 0 ? 1 : w.vx < 0 ? -1 : 0); c.d = max(16, d - 7); c.size = w.size * 0.55; c.ph = w.ph + 1.2
                    c.breacher = false; c.calf = true; c.still = 0.15
                    whales.append(c)
                }
            }
        }
        if opts.whales {
            if A["whale"].truthy { let kind = A["whale"][0].str ?? "humpback", lo = A["whale"][1].num ?? 0, hi = A["whale"][2].num ?? 0; addWhale(kind, Int(lo + (R() * (hi - lo + 1)).rounded(.down))) }
            if A["grayWhale"].truthy && R() < A["grayWhale"].or(0) { addWhale("gray", 1 + pickI(2), 0.7) }
        } else { _ = R(); _ = R() }
        if R() < A["dolphins"].or(0) {
            let x0 = R() * Wd, vx = (R() < 0.5 ? -1.0 : 1.0) * range(9, 14), d = min(deepCap, range(30, 50) * FS), n = 3 + pickI(4), ph = R() * 5
            dolphinPod = Pod(x0: x0, vx: vx, d: d, n: n, ph: ph)
        }
        func addCritter(_ kind: String, _ n: Int, _ dmin: Double, _ dmax: Double, _ near: (Double, Double, Double)? = nil) {
            for _ in 0..<max(0, n) {
                let pt = (near != nil ? findWater(dmin, dmax, near) : nil) ?? findWater(dmin, dmax)
                if let pt { let r = range(3, 9), w = (R() < 0.5 ? -1.0 : 1.0) * range(0.12, 0.3), ph = R() * 6.28; critters.append(Critter(kind: kind, x: pt.x, y: pt.y, r: r, w: w, ph: ph)) }
            }
        }
        addCritter("turtle", between(A["turtles"]), 5, 26 * FS, rockNear)
        addCritter("manta", between(A["mantas"]), 12 * FS, 60 * FS)
        addCritter("shark", between(A["sharks"]), 4, 22 * FS)
        addCritter("ray", between(A["rays"]), 3, 14 * FQ)
        let nc = between(A["crocs"])
        var k = 0
        while k < nc && river != nil {
            for _ in 0..<400 {
                let x = (R() * Wd).rounded(.down), y = (R() * Hd).rounded(.down), i = Int(y) * W + Int(x)
                if isRiv[i] != 0 && dist[i] > 2 { let r = range(2, 5), w = (R() < 0.5 ? -1.0 : 1.0) * range(0.05, 0.12), ph = R() * 6.28; critters.append(Critter(kind: "croc", x: x, y: y, r: r, w: w, ph: ph)); break }
            }
            k += 1
        }
        for _ in 0..<cnt(A["fish"].num ?? 0) {
            if let pt = findWater(6, 40, rockNear) {
                let r = range(4, 10), w = range(0.3, 0.6) * (R() < 0.5 ? -1 : 1), ph = R() * 6.28, n = 10 + pickI(12)
                critters.append(Critter(kind: "school", x: pt.x, y: pt.y, r: r, w: w, ph: ph, n: n))
            }
        }
        // hauled-out seals / sea lions on rocks or sand
        for (key, kind) in [("seals", "seal"), ("sealions", "sealion")] {
            for _ in 0..<max(0, between(A[key])) {
                var spot: (Double, Double, String)? = nil
                if B["sealBeach"].truthy && R() < 0.85 { let x = range(Wd * 0.05, Wd * 0.95); spot = (Num.round(x), Num.round(shoreAt(x) + range(2, Hd * (B["sandFrac"].num ?? 0) * 0.5)), "sand") }
                var j = 0
                while j < 200 && spot == nil {
                    let x = (R() * Wd).rounded(.down), y = (R() * Hd).rounded(.down), i = Int(y) * W + Int(x)
                    if T[i] == 2 && rd[i] > 1.5 && rd[i] < 6 { spot = (x, y, "rock"); break }
                    j += 1
                }
                if spot == nil || R() < 0.3 { if let pt = findWater(4, 30) { spot = (pt.x, pt.y, "water") } }
                if let s = spot { let ph = R() * 6.28, dir: Double = R() < 0.5 ? -1 : 1; pinnipeds.append(Pinniped(kind: kind, x: s.0, y: s.1, on: s.2, ph: ph, dir: dir)) }
            }
        }
        // penguins on sand and rocks, some swimming
        for _ in 0..<cnt(Pr["penguins"].num ?? 0) {
            let g = R()
            var x: Double, y: Double
            if g < 0.75 { x = range(Wd * 0.1, Wd * 0.9); y = shoreAt(x) + range(-1, Hd * 0.12) }
            else { guard let pt = findWater(3, 25) else { continue }; x = pt.x; y = pt.y }
            let ph = R() * 6.28, vx = (R() - 0.5) * 1.2
            penguins.append(Penguin(x: x, y: y, ph: ph, vx: vx, swim: g >= 0.75))
        }
        for _ in 0..<cnt(Pr["tortoises"].num ?? 0) {
            let x = range(Wd * 0.1, Wd * 0.9), y = Double(sandEnd[Int(Colour.clamp(Num.round(x), 0, Wd - 1))]) - range(3, 12), vx = (R() - 0.5) * 0.4, ph = R() * 6
            tortoises.append(Tortoise(x: x, y: y, vx: vx, ph: ph))
        }
        for _ in 0..<cnt(3) {
            let x = range(5, Wd - 5), off = range(4, 10), ph = R() * 6.28, c = R() < 0.5 ? RGB(214, 90, 52) : RGB(230, 150, 70)
            crabs.append(Crab(x: x, off: off, ph: ph, c: c))
        }
        // people
        for _ in 0..<cnt(Pe["swimmers"].num ?? 0) {
            if let pt = findWater(2, 16 * FQ) {
                let ph = R() * 6.28, hair = pick(HAIR), skin = pick(SKIN), board: RGB? = R() < 0.3 ? pick(CLOTH) : nil, vis = R()
                swimmers.append(Swimmer(x: pt.x, y: pt.y, ph: ph, hair: hair, skin: skin, board: board, vis: vis))
            }
        }
        for _ in 0..<cnt(Pe["snorkelers"].num ?? 0) {
            if let pt = (rockNear != nil ? findWater(4, 22, rockNear) : findWater(4, 22)) ?? findWater(6, 20) {
                let ph = R() * 6.28, drift = (R() - 0.5) * 0.8, suit = pick(CLOTH), skin = pick(SKIN), vis = R()
                snorkelers.append(Snorkeler(x: pt.x, y: pt.y, ph: ph, drift: drift, suit: suit, skin: skin, vis: vis))
            }
        }
        for _ in 0..<cnt(Pe["surfers"].num ?? 0) {
            let x0 = R() * Wd, ph = R() * 30, board = pick(CLOTH), suit = R() < 0.7 ? RGB(24, 26, 32) : pick(CLOTH)
            let skin = pick(SKIN), hair = pick(HAIR), ride = R() < 0.55, speed = range(6, 11) * (R() < 0.5 ? -1 : 1), vis = R()
            surfers.append(Surfer(x0: x0, ph: ph, board: board, suit: suit, skin: skin, hair: hair, ride: ride, speed: speed, vis: vis))
        }
        for _ in 0..<cnt(Pe["walkers"].num ?? 0) {
            let onPath = B["path"].truthy && R() < 0.5
            let x0 = R() * Wd, vx = (R() < 0.5 ? -1.0 : 1.0) * range(2.5, 6)
            let y = onPath ? pathY + 1 + Double(pickI(3)) : 0
            let off = range(3, 7), shirt = pick(CLOTH), skin = pick(SKIN), hair = pick(HAIR)
            let dog: RGB? = R() < Pe["dogs"].or(0) ? pick([RGB(150, 100, 60), RGB(230, 220, 200), RGB(40, 36, 32), RGB(200, 150, 80)]) : nil
            let vis = R()
            walkers.append(Walker(path: onPath, x0: x0, vx: vx, y: y, off: off, shirt: shirt, skin: skin, hair: hair, dog: dog, vis: vis))
        }
        // traffic on the real roads; every car on a lane keeps the same speed so none overtake through each other
        for (li, ln) in lanes.enumerated() {
            func outside(_ q: P2) -> Bool { q.x < 2 || q.y < 2 || q.x > Wd - 3 || q.y > Hd - 3 }
            if ln.kind == "service" || ln.L < 30 || !outside(ln.pts[0]) || !outside(ln.pts[ln.pts.count - 1]) { continue }
            let v = (ln.kind == "minor" ? range(4.5, 7) : range(8, 12)) / mpp * 0.8
            let n = Int(Num.round(ln.L / (ln.kind == "minor" ? 150 : 50) * (ST["traffic"].num ?? 1) * (0.7 + R() * 0.6)))
            for k in 0..<max(0, n) {
                let s0 = (Double(k) + R() * 0.6) / Double(max(1, n)) * ln.L, c = CARC[pickI(CARC.count)], vis = R()
                cars.append(Car(lane: li, s0: s0, v: v, c: c, vis: vis))
            }
        }
        for (wi, wy) in walkways.enumerated() {
            let n = Int(Num.round(wy.L / 80 * (ST["strollers"].num ?? 1) * (0.5 + R())))
            for _ in 0..<max(0, n) {
                let s0 = R() * wy.L * 2, v = range(2.5, 5), shirt = pick(CLOTH), skin = pick(SKIN), hair = pick(HAIR), vis = R()
                strollers.append(Stroller(way: wi, s0: s0, v: v, shirt: shirt, skin: skin, hair: hair, vis: vis))
            }
        }
        for _ in 0..<cnt(Pr["kites"].num ?? 0) {
            let x = range(Wd * 0.1, Wd * 0.9), y = shoreAt(x) + range(10, 22), c = pick(FABRIC), ph = R() * 6, len = range(18, 30)
            kites.append(Kite(x: x, y: y, c: c, ph: ph, len: len))
        }
        if R() < Pr["volleyball"].or(0) {
            if let s = placeOnSand(26, 12, 12, 3) { let a = pick(CLOTH), b = pick(CLOTH); volley = Volley(x: s.x, y: s.y, cols: [a, b]) }
        }
        for bs in [A["birds"], A["birds2"]] where bs.truthy {
            let kind = bs[0].str ?? "gull", dens = bs[1].num ?? 0
            for _ in 0..<cnt(dens) {
                let x0 = R() * Wd, y0 = range(Hd * 0.05, Hd * 0.7), vx = (R() < 0.5 ? -1.0 : 1.0) * range(8, 16), vy = range(-2, 2)
                let ph = R() * 6.28, circle = R() < 0.4, r = range(10, 24)
                birds.append(Bird(kind: kind, x0: x0, y0: y0, vx: vx, vy: vy, ph: ph, circle: circle, r: r))
            }
        }
        if oceanPool != nil { for k in 0..<3 { let s = range(3, 6), ph = R() * 20, cap = pick(CLOTH); poolSwimmers.append(PoolSwimmer(lane: k, speed: s, ph: ph, cap: cap)) } }
        if site != nil && B["diver"].truthy {
            var best: P2? = nil
            var y = 12
            while y < H && best == nil {
                var x = Int(Num.round(Wd * 0.08))
                while Double(x) < Wd * 0.92 {
                    if T[y * W + x] == 2 && T[(y - 10) * W + x] == 0 && T[(y - 5) * W + x] == 0 { best = P2(Double(x), Double(y)); break }
                    x += 1
                }
                y += 1
            }
            if let b = best { diver = P2(b.x, b.y + 1) }
        } else if !shapes.isEmpty && bk == "maui" {
            var best: P2? = nil
            outer: for y in 0..<H { for x in 0..<W where T[y * W + x] == 2 { best = P2(Double(x), Double(y)); break outer } }
            if let b = best { diver = P2(b.x, b.y + 3) }
        }
        if let dv = diver, site != nil {
            var k = 0
            while k < 200 && rockTorches.count < 3 {
                let x = Num.round(dv.x + range(-14, 14)), y = Num.round(dv.y + range(2, 16))
                if inB(x, y) { let t = T[Int(y) * W + Int(x)]; if (t == 2 || t == 4) && occ[Int(y) * W + Int(x)] == 0 { rockTorches.append(P2(x, y)) } }
                k += 1
            }
        }
        if diver != nil && !shapes.isEmpty {
            var k = 0
            while k < 60 && rockTorches.count < 4 {
                let sh = shapes[0]
                let x = (sh.cx + (R() - 0.5) * sh.rx).rounded(.down), y = (sh.cy + (R() - 0.5) * sh.ry).rounded(.down)
                if inB(x, y) && T[Int(y) * W + Int(x)] == 2 && rd[Int(y) * W + Int(x)] > 3 { rockTorches.append(P2(x, y)) }
                k += 1
            }
        }
        // caustics: a jittered grid of cell centres that drift in small circles
        cg = 9; cgw = Int((Wd / cg).rounded(.up)) + 2; cgh = Int((Hd / cg).rounded(.up)) + 2
        cox = [Float](repeating: 0, count: cgw * cgh); coy = cox; cph = cox
        for i in 0..<(cgw * cgh) { cox[i] = Float(R() * cg); coy[i] = Float(R() * cg); cph[i] = Float(R() * 6.28) }
        breakN = (0..<(W * 4)).map { Float(Noise.vnoise(Double($0) * 0.08, 1.3, sd + 50)) }
    }

    // MARK: - palm sprites

    func palmSprite(_ pl: Palm, _ st: Int) -> ([Int], [UInt32]) {
        if let c = pl.cache[st] { return c }
        var ids: [Int] = [], cols: [UInt32] = []
        palmPixels(pl, Double(st - 3) / 3 * 0.045) { x, y, r, q, dead, rr in
            if x < 0 || y < 0 || x >= Double(W) || y >= Double(H) { return }
            let c: RGB
            if dead { c = r > 0.7 ? RGB(168, 132, 72) : RGB(140, 108, 60) }
            else if abs(q) < 0.55 { c = RGB(170, 190, 90) }
            else if r > 0.86 { c = RGB(148, 176, 70) }
            else { c = Num.mod((rr * 1.6).rounded(.down) + (q > 0 ? 0 : 1), 2) != 0 ? RGB(46, 112, 52) : RGB(62, 140, 62) }
            ids.append(Int(y) * W + Int(x)); cols.append(Colour.pack(c))
        }
        pl.cache[st] = (ids, cols)
        return (ids, cols)
    }

    // MARK: - cloud and fog fields

    nonisolated(unsafe) static var texCache: [String: NoiseTex] = [:]

    func makeTex(_ scaleX: Double, _ scaleY: Double, _ seedOff: Double) -> NoiseTex {
        let key = "\(sd):\(W):\(H):\(seedOff)"
        if let t = Scene.texCache[key] { return t }
        let TEXP = 16.0, TSTEP = 2.0
        let TW = Num.round(TEXP / scaleX), tw = Int((TW / TSTEP).rounded(.up)), pad = (40 * FQ).rounded(.up)
        let th = Int(((Double(H) + 2 * pad) / TSTEP).rounded(.up)), sx = TEXP / TW
        var a = [Float](repeating: 0, count: tw * th)
        for ty in 0..<th { for tx in 0..<tw { a[ty * tw + tx] = Float(Noise.fbmP(Double(tx) * TSTEP * sx, (Double(ty) * TSTEP - pad) * scaleY, sd + seedOff, TEXP)) } }
        let t = NoiseTex(a: a, TW: TW, tw: tw, th: th, pad: pad)
        if Scene.texCache.count > 12 { Scene.texCache.removeAll() }
        Scene.texCache[key] = t
        return t
    }

    func buildLiveExtras() {
        // the GPU draws the palm crowns from their seven poses
        for pl in palms { for st in 0..<7 { _ = palmSprite(pl, st) } }
        // live wallpapers can turn on cloud or fog at any hour
        let cs = 0.010 / FQ
        cloudTex = makeTex(cs, cs * 1.5, 90)
        fogTex = makeTex(cs * 1.3, cs * 2.2, 92)
    }

    // MARK: - what the GPU needs that never changes for this place

    struct GPUStatic {
        var T: [UInt8], dn: [Float], flags: [UInt8], shore: [Float], breakN: [Float], cox: [Float], coy: [Float], cph: [Float]
        var over: [UInt32], canopy: [UInt32]
        var palmStart: [UInt32], palmList: [UInt32], palmInfo: [UInt32], palmAtlas: [UInt32]
    }

    static let GPU_PALMS = 65536

    func gpuStatic() -> GPUStatic {
        var dn = [Float](repeating: -1, count: N), flags = [UInt8](repeating: 0, count: N)
        for n in 0..<waterIdx.count { dn[Int(waterIdx[n])] = waterDn[n] }
        for i in 0..<N { flags[i] = (isRiv[i] != 0 ? 1 : 0) | (nearRock[i] != 0 ? 2 : 0) | (extraFoam[i] != 0 ? 4 : 0) | (over[i] != 0 ? 8 : 0) }
        // palm crowns sway between seven poses: each palm's poses (with its trunk, drawn after the crown) go
        // into an atlas, with each pixel's list of the palms that can reach it
        let P = min(palms.count, Scene.GPU_PALMS)
        var info = [UInt32](repeating: 0, count: P * 5), counts = [UInt32](repeating: 0, count: N + 1)
        func trunk(_ pl: Palm) -> [(Int, Int, UInt32)] {
            [(Int(Num.round(pl.x)), Int(Num.round(pl.y)), Colour.pack(RGB(120, 86, 46))), (Int(Num.round(pl.x + 1)), Int(Num.round(pl.y)), Colour.pack(RGB(96, 70, 40)))]
        }
        var len = 0
        for p in 0..<P {
            var x0 = W, y0 = H, x1 = -1, y1 = -1
            func grow(_ x: Int, _ y: Int) { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) }
            for st in 0..<7 { for i in palmSprite(palms[p], st).0 { grow(i % W, i / W) } }
            for (x, y, _) in trunk(palms[p]) where x >= 0 && y >= 0 && x < W && y < H { grow(x, y) }
            if x1 < 0 { x0 = 0; y0 = 0; x1 = -1; y1 = -1 }
            let bw = x1 - x0 + 1, bh = y1 - y0 + 1
            info[p * 5] = UInt32(x0); info[p * 5 + 1] = UInt32(y0); info[p * 5 + 2] = UInt32(bw); info[p * 5 + 3] = UInt32(bh); info[p * 5 + 4] = UInt32(len)
            len += 7 * bw * bh
            if bw > 0 && bh > 0 { for y in y0...y1 { for x in x0...x1 { counts[y * W + x + 1] += 1 } } }
        }
        var atlas = [UInt32](repeating: 0, count: len)
        for p in 0..<P {
            let x0 = Int(info[p * 5]), y0 = Int(info[p * 5 + 1]), bw = Int(info[p * 5 + 2]), bh = Int(info[p * 5 + 3]), off = Int(info[p * 5 + 4])
            for st in 0..<7 {
                let (ids, cols) = palmSprite(palms[p], st), o = off + st * bw * bh
                for k in 0..<ids.count { atlas[o + (ids[k] / W - y0) * bw + (ids[k] % W) - x0] = cols[k] }
                for (x, y, c) in trunk(palms[p]) where x >= 0 && y >= 0 && x < W && y < H { atlas[o + (y - y0) * bw + x - x0] = c }
            }
            _ = bh
        }
        for i in 0..<N { counts[i + 1] += counts[i] }
        var list = [UInt32](repeating: 0, count: Int(counts[N]))
        var fill = Array(counts[0..<N])
        for p in 0..<P {
            let x0 = Int(info[p * 5]), y0 = Int(info[p * 5 + 1]), bw = Int(info[p * 5 + 2]), bh = Int(info[p * 5 + 3])
            if bw > 0 && bh > 0 { for y in y0..<(y0 + bh) { for x in x0..<(x0 + bw) { list[Int(fill[y * W + x])] = UInt32(p); fill[y * W + x] += 1 } } }
        }
        return GPUStatic(T: T, dn: dn, flags: flags, shore: shore, breakN: breakN, cox: cox, coy: coy, cph: cph, over: over, canopy: canopy,
                         palmStart: counts, palmList: list, palmInfo: info, palmAtlas: atlas)
    }
}
