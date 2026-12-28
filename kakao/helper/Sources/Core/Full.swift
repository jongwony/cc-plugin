import CoreGraphics
import Foundation

/// The scroll area that holds the message list, with the list and its scroll bar.
struct Scroller {
    let area: UINode, list: UINode, bar: UINode

    /// How far the list can move, in points.
    private var travel: Double? {
        guard let l = list.frame, let a = area.frame else { return nil }
        return max(Double(l.height - a.height), 1)
    }

    /// How far the view stands from the list's end. Older rows that come in above change the bar's value for
    /// the same place, and not this.
    var fromEnd: Double? {
        guard let at = bar.numberValue, let travel else { return nil }
        return (1 - at) * travel
    }

    func move(fromEnd d: Double) -> Bool {
        travel.map { bar.setNumberValue(min(max(1 - d / $0, 0), 1)) } ?? false
    }

    func shows(_ f: CGRect) -> Bool { area.frame?.contains(CGPoint(x: f.midX, y: f.midY)) ?? false }

    /// Brings the middle of `f` into view; false where it is there already or the list cannot be moved.
    func show(_ f: CGRect) -> Bool {
        guard !shows(f), let a = area.frame, let d = fromEnd else { return false }
        return move(fromEnd: d - Double(f.midY - a.midY))
    }
}

/// The full text of a cut bubble. KakaoTalk shows it in a window of its own, which only a click on the button
/// under the bubble opens: `fullFind` brings that button into view and says where it is, the caller clicks it
/// through ocu, and `fullTake` reads the window that came, closes it and puts the list back.
extension Engine {
    /// The newest loaded row that `id` names: its text without the ellipsis, and its full-view button. Where
    /// none is found, `unread` is the newest row that could not be read.
    private func cutBubble(_ b: Bound, _ id: String) -> (cut: (begins: String, button: UINode)?, unread: UINode?) {
        var unread: UINode?
        for row in (rowNodes(b) ?? rowNodes(b) ?? []).reversed() {
            guard let (m, button) = rowContent(row) else { unread = unread ?? row; continue }
            guard m.cutID == id, let button, let text = m.body.first(where: endsWithEllipsis).map(normalize) else { continue }
            return ((normalize(String(text.dropLast(text.hasSuffix("...") ? 3 : 1))), button), nil)
        }
        return (nil, unread)
    }

    func scroller(_ b: Bound) -> Scroller? {
        for v in walk(b.window.node, prune: { listRoles.contains($0.role ?? "") }).visited where v.node.role == "AXScrollArea" {
            let kids = v.node.children
            if let list = kids.first(where: { listRoles.contains($0.role ?? "") }), let bar = kids.first(where: { $0.role == "AXScrollBar" }) {
                return Scroller(area: v.node, list: list, bar: bar)
            }
        }
        return nil
    }

    func fullFind(_ room: String, _ id: String) throws -> Outcome {
        let cmd = "full"
        let b = try resolve(cmd, room, try bind(cmd, room), needs: ["message_list"])
        guard let list = scroller(b), let start = list.fromEnd, let origin = b.window.node.frame?.origin else {
            throw abort(cmd, .unavailable, "full_view_missing", ["room": room, "reason": "the room's scroll bar or position cannot be read"])
        }
        var place: CGRect?
        var begins = ""
        var silent = false
        for _ in 0..<8 {
            let before = driver.unansweredReads
            let (cut, unread) = cutBubble(b, id)
            try checkPresence(cmd, b) // after the walk, which takes seconds, and before the list moves or the click
            // The row may be the one that could not be read: it is brought into view and looked at again.
            silent = cut == nil && (unread != nil || driver.unansweredReads > before)
            if let f = (cut?.button ?? unread)?.frame {
                if let cut, list.shows(f) { (place, begins) = (f, cut.begins); break }
                _ = list.show(f)
            } else if !silent { break }
            clock.sleep(config.rereadPause)
        }
        guard let place else {
            if !personIsAt(b) { _ = list.move(fromEnd: start) }
            if silent { throw try unanswered(cmd, b) }
            throw abort(cmd, .unavailable, "full_view_missing",
                        ["room": room, "reason": "no loaded row with that cut_id has a full-view button that can be brought into view"])
        }
        return outcome(cmd, .ok, "found", [
            "room": room, "window_id": Int(b.state.windowID), "from_end": start, "begins": begins,
            "known": driver.windows().compactMap(\.windowID).map(Int.init),
            "button": ["x": place.minX - origin.x, "y": place.minY - origin.y, "w": place.width, "h": place.height],
        ])
    }

    /// `begins`: how the cut bubble's text begins, by which its window is known among the new ones.
    func fullTake(_ room: String, _ begins: String, _ known: [UInt32], _ fromEnd: Double, _ wait: Double) throws -> Outcome {
        let cmd = "full"
        guard let window = store.load(room)?.windowID else { throw again(cmd, room, "no_handshake") }
        defer { if let b = try? resolve(cmd, room, window, needs: []), !personIsAt(b) { _ = scroller(b)?.move(fromEnd: fromEnd) } }
        let deadline = clock.now() + wait
        while clock.now() < deadline {
            for w in driver.windows() where w.windowID.map({ !known.contains($0) }) ?? false {
                let parts = walk(w.node, prune: { listRoles.contains($0.role ?? "") }).visited.map(\.node)
                guard let text = parts.lazy.filter({ $0.role == "AXTextArea" }).compactMap(\.stringValue)
                    .first(where: { normalize($0).hasPrefix(begins) }) else { continue }
                let closed = parts.first { $0.subrole == "AXCloseButton" }?.press() ?? false
                return outcome(cmd, .ok, "ok", ["room": room, "text": text, "length": text.count, "viewer_closed": closed])
            }
            clock.sleep(config.pollInterval)
        }
        _ = try runningVersion(cmd)
        throw abort(cmd, .unavailable, "full_view_not_shown", [
            "room": room, "reason": wait > 0 ? "no window with the whole text came up" : "ocu did not find the button, so nothing was clicked",
            "new_windows": driver.windows().compactMap(\.windowID).filter { !known.contains($0) }.map(Int.init),
        ])
    }
}
