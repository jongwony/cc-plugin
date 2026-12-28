import CoreGraphics
import Foundation

/// The full text of a cut bubble. KakaoTalk shows it in a window of its own, which only a click on the button
/// under the bubble opens: `fullFind` brings that button into view and says where it is, the caller clicks it
/// through ocu, and `fullTake` reads the window that came, closes it and puts the list back.
extension Engine {
    /// The newest loaded row that `id` names: its text without the ellipsis, and its full-view button.
    private func cutBubble(_ b: Bound, _ id: String) -> (begins: String, button: UINode)? {
        for row in (rowNodes(b) ?? rowNodes(b) ?? []).reversed() {
            guard let (m, button) = rowContent(row), m.cutID == id, let button,
                  let text = m.body.first(where: endsWithEllipsis).map(normalize) else { continue }
            return (normalize(String(text.dropLast(text.hasSuffix("...") ? 3 : 1))), button)
        }
        return nil
    }

    /// The scroll area that holds the message list, and its scroll bar.
    private func scroller(_ b: Bound) -> (area: UINode, bar: UINode)? {
        for v in walk(b.window.node, prune: { listRoles.contains($0.role ?? "") }).visited where v.node.role == "AXScrollArea" {
            let kids = v.node.children
            if kids.contains(where: { listRoles.contains($0.role ?? "") }), let bar = kids.first(where: { $0.role == "AXScrollBar" }) {
                return (v.node, bar)
            }
        }
        return nil
    }

    func fullFind(_ room: String, _ id: String) throws -> Outcome {
        let cmd = "full"
        let b = try resolve(cmd, room, try bind(cmd, room), needs: ["message_list"])
        try checkPresence(cmd, b)
        guard let (area, bar) = scroller(b), let start = bar.numberValue, let origin = b.window.node.frame?.origin else {
            throw abort(cmd, .unavailable, "full_view_missing", ["room": room, "reason": "the room's scroll bar or position cannot be read"])
        }
        var place: CGRect?
        var begins = ""
        var silent = false
        for _ in 0..<8 {
            let before = driver.unansweredReads
            guard let cut = cutBubble(b, id), let f = cut.button.frame, let a = area.frame, let list = b.list.frame else {
                // The row may be one that did not answer: look again in the list as it stands then.
                silent = driver.unansweredReads > before
                guard silent else { break }
                clock.sleep(config.rereadPause)
                continue
            }
            if a.contains(CGPoint(x: f.midX, y: f.midY)) { (place, begins) = (f, cut.begins); break }
            let travel = max(Double(list.height - a.height), 1)
            _ = bar.setNumberValue(min(max((bar.numberValue ?? start) + Double(f.midY - a.midY) / travel, 0), 1))
            clock.sleep(0.3)
        }
        guard let place else {
            _ = bar.setNumberValue(start)
            if silent { throw try unanswered(cmd, b) }
            throw abort(cmd, .unavailable, "full_view_missing",
                        ["room": room, "reason": "no loaded row with that cut_id has a full-view button that can be brought into view"])
        }
        return outcome(cmd, .ok, "found", [
            "room": room, "window_id": Int(b.state.windowID), "scroll": start, "begins": begins,
            "known": driver.windows().compactMap(\.windowID).map(Int.init),
            "button": ["x": place.minX - origin.x, "y": place.minY - origin.y, "w": place.width, "h": place.height],
        ])
    }

    /// `begins`: how the cut bubble's text begins, by which its window is known among the new ones.
    func fullTake(_ room: String, _ begins: String, _ known: [UInt32], _ scroll: Double, _ wait: Double) throws -> Outcome {
        let cmd = "full"
        guard let window = store.load(room)?.windowID else { throw again(cmd, room, "no_handshake") }
        defer { if let b = try? resolve(cmd, room, window, needs: []), let (_, bar) = scroller(b) { _ = bar.setNumberValue(scroll) } }
        let deadline = clock.now() + wait
        while clock.now() < deadline {
            for w in driver.windows() where w.windowID.map({ !known.contains($0) }) ?? false {
                let parts = walk(w.node).visited.map(\.node)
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
