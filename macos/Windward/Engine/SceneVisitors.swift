// Visitors: the people who come to something on the land (a family to their pop-up tent, someone to the
// queue at a food truck, a couple to watch a turtle basking) walk there, and walk away again.
//
// As with the towels and the bathers, the crowd says who should be there; whoever it brings walks in off the
// edge of the scene to their place, and whoever it sends home walks off again, a few at a time. The first of
// a family to reach the tent brings the cooler.

import Foundation

/// someone at a place on the land: `kind` 0 a camper at tent `i` (`k` which of the family), 1 someone in
/// the queue at food truck `i` (`k` their place in it), 2 the couple watching basking turtle `i`
struct Visit: Hashable { var kind: Int; var i: Int; var k: Int }

extension Happenings {
    static let VISIT_AT_ONCE = 3, VISIT_BACKLOG = 6

    /// everyone who might visit, with how busy the beach must be for them to be there, where they stand, and
    /// the ground that's theirs to walk over (the tent's pitch, the truck's patch, the stretch by the turtle)
    var visits: [(v: Visit, vis: Double, at: P2, ground: Rect)] {
        var out: [(Visit, Double, P2, Rect)] = []
        for (i, cp) in s.camps.enumerated() {
            for (k, p) in cp.ppl.enumerated() { out.append((Visit(kind: 0, i: i, k: k), p.3, P2(cp.x + [-2.0, 9, 3][k], cp.y + [3.0, 5, 9][k] + 1), Rect(x: cp.x - 2, y: cp.y, w: 13, h: 12))) }
        }
        for (i, tr) in s.trucks.enumerated() {
            for (k, p) in tr.q.enumerated() { out.append((Visit(kind: 1, i: i, k: k), p.3, P2(tr.x + 7, tr.y + 4 + Double(k) * 2 + (k > 1 ? 1 : 0)), Rect(x: tr.x, y: tr.y, w: 12, h: 14))) }
        }
        for (i, tb) in s.baskers.enumerated() { if let f = tb.fans { out.append((Visit(kind: 2, i: i, k: 0), f.5, P2(tb.x + 8, tb.y + 5), Rect(x: tb.x - 5, y: tb.y - 5, w: 16, h: 12))) } }
        return out
    }

    /// is visitor v at their place (not on their way there, or away)?
    func visitShown(_ v: Visit) -> Bool { visitOn[v] == true && !visitBusy.contains(v) }
    /// is anyone of tent i's family there (with the cooler they brought)?
    func campOccupied(_ i: Int) -> Bool { s.camps[i].ppl.indices.contains { visitShown(Visit(kind: 0, i: i, k: $0)) } }

    /// who visitor v is: what they look like, and what they carry
    func visitParty(_ v: Visit) -> [Beachgoer] {
        switch v.kind {
        case 0: let p = s.camps[v.i].ppl[v.k]; return [Beachgoer(hair: p.2, skin: p.0, shirt: p.1)]
        case 1: let p = s.trucks[v.i].q[v.k]; return [Beachgoer(hair: p.2, skin: p.0, shirt: p.1)]
        default:
            let f = s.baskers[v.i].fans!
            return [Beachgoer(hair: f.2, skin: f.1, shirt: f.0), Beachgoer(hair: HAIR[0], skin: f.4, shirt: f.3)]
        }
    }

    /// Before the frame is drawn: the first time, everyone the crowd wants is there already.
    func latchVisitors(_ c: Double) {
        guard !visitsSet else { return }
        visitsSet = true
        for (v, vis, _, _) in visits { visitOn[v] = vis < c }
    }

    /// Send a few people to their places on the land, or away from them, as the crowd says.
    func visitFlow() {
        guard now.t >= nextVisit, visitsSet else { return }
        nextVisit = now.t + 0.5
        var ins: [(Visit, P2, Rect)] = [], outs: [(Visit, P2, Rect)] = []
        for (v, vis, at, ground) in visits where !visitBusy.contains(v) {
            let want = vis < now.crowd, on = visitOn[v] == true
            if want && !on { ins.append((v, at, ground)) } else if !want && on { outs.append((v, at, ground)) }
        }
        let keep = racing ? 0 : Happenings.VISIT_BACKLOG
        for (v, _, _) in ins.dropFirst(keep) { visitOn[v] = true; noteSpot("visitor \(v.kind):\(v.i):\(v.k) in", racing ? "racing" : "backlog") }
        for (v, _, _) in outs.dropFirst(keep) { visitOn[v] = false; noteSpot("visitor \(v.kind):\(v.i):\(v.k) out", racing ? "racing" : "backlog") }
        guard now.t >= nextVisitTry, outings.filter({ $0 is Stroll }).count < Happenings.VISIT_AT_ONCE else { return }
        // one at a time (finding the way is work)
        let arriving = ins.count >= outs.count
        guard let (v, at, ground) = (arriving ? ins : outs).prefix(keep).first(where: { visitBlocked[$0.0, default: 0] <= now.t }) else { return }
        nextVisitTry = now.t + 2
        guard let o = Stroll.make(self, v, at, ground, arriving: arriving) else {
            visitNoWay[v, default: 0] += 1
            if visitNoWay[v]! >= 3 { visitNoWay[v] = nil; visitOn[v] = arriving; noteSpot("visitor \(v.kind):\(v.i):\(v.k) \(arriving ? "in" : "out")", "no way") }
            return
        }
        o.flow = true
        if clashes(o) { visitBlocked[v] = now.t + range(15, 30); o.cancel(); return }
        visitNoWay[v] = nil; visitBlocked[v] = nil
        o.kind = arriving ? "visitor in" : "visitor out"; o.flow = true
        o.begin()
        outings.append(o)
        Happenings.trace?(String(format: "%6.1f %@ ", now.t, o.kind) + o.describe)
        nextVisitTry = now.t + range(2, 6) * (Happenings.reelMode ? 0.3 : 1)
    }
}

/// Someone walking in off the edge of the scene to their place on the land, or away from it again.
final class Stroll: Happening {
    let v: Visit, arriving: Bool
    private let way: PathLine
    /// the cooler, carried by the first of a family to come (or the last to go)
    private let cooler: RGB?

    private init(_ h: Happenings, _ v: Visit, arriving: Bool, way: PathLine) {
        self.v = v; self.arriving = arriving; self.way = way
        cooler = v.kind == 0 && !h.s.camps[v.i].ppl.indices.contains { $0 != v.k && h.visitShown(Visit(kind: 0, i: v.i, k: $0)) } ? h.s.camps[v.i].cooler : nil
        super.init(h)
        party = h.visitParty(v)
    }
    override var describe: String { String(format: "%@ %d (%d)", ["camper at tent", "in the queue at truck", "turtle watchers at"][v.kind], v.i, v.k) }

    static func make(_ h: Happenings, _ v: Visit, _ at: P2, _ ground: Rect, arriving: Bool) -> Stroll? {
        guard var r = h.exitRoute(from: at, allow: ground) else { return nil }
        r[0] = at
        return Stroll(h, v, arriving: arriving, way: h.path(arriving ? Array(r.reversed()) : r))
    }

    override func footprint() -> [P2] { along([way]) }
    override func stops() -> [P2] { [arriving ? pathAt(way, way.L).p : pathAt(way, 0).p] }

    override func begin() {
        h.visitBusy.insert(v)
        if !arriving { h.visitOn[v] = false }
        legs = party.indices.map { w in
            Leg(who: w, pl: way, s: (arriving ? -0.01 : 0) - Double(w) * 4, v: h.range(2.6, 3.2), hideBefore: arriving, hideAfter: !arriving, follows: w - 1)
        }
    }

    override func step(_ n: Happenings.Now) -> Bool {
        since += n.dt
        if moveLegs(n) {
            if arriving { h.visitOn[v] = true }
            h.visitBusy.remove(v)
            return false
        }
        return true
    }

    override func giveUp() -> Bool {
        h.visitOn[v] = arriving; h.visitBusy.remove(v)
        h.noteSpot("visitor \(v.kind):\(v.i):\(v.k) \(arriving ? "in" : "out")", "stuck")
        return true
    }

    override func figures() -> [Figure] { legFigures(carry: { L in L.who == 0 ? self.cooler : nil }) }
}
