import CoreGraphics
import Foundation

/// The full text of a cut bubble. KakaoTalk shows it in a window of its own, which only a click on the button
/// under the bubble opens: `fullFind` brings that button into view and says where it is, the caller clicks it
/// through ocu, and `fullTake` reads the window that came, closes it and puts the list back.
extension Engine {
    private struct Cut { let text: String; let button: UINode }

    /// The newest loaded row that `id` names.
    private func cutBubble(_ b: Bound, _ id: String) -> Cut? {
        for row in (rowNodes(b) ?? rowNodes(b) ?? []).reversed() {
            guard let m = rowMessage(row), m.cutID == id, let text = m.body.first(where: endsWithEllipsis) else { continue }
            let buttons = walk(row, maxNodes: 300, maxDepth: 20, prune: { textRoles.contains($0.role ?? "") }).visited.map(\.node)
            guard case .found(let button) = pick(buttons.filter(isFullView)) else { return nil }
            return Cut(text: text, button: button)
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
        for _ in 0..<8 {
            guard let f = cutBubble(b, id)?.button.frame, let a = area.frame, let list = b.list.frame else { break }
            if a.contains(CGPoint(x: f.midX, y: f.midY)) { place = f; break }
            let travel = max(Double(list.height - a.height), 1)
            _ = bar.setNumberValue(min(max((bar.numberValue ?? start) + Double(f.midY - a.midY) / travel, 0), 1))
            clock.sleep(0.3)
        }
        guard let place else {
            _ = bar.setNumberValue(start)
            throw abort(cmd, .unavailable, "full_view_missing",
                        ["room": room, "reason": "no loaded row with that cut_id has a full-view button that can be brought into view; read the room again"])
        }
        return outcome(cmd, .ok, "found", [
            "room": room, "window_id": Int(b.state.windowID), "scroll": start,
            "known": driver.windows().compactMap(\.windowID).map(Int.init),
            "button": ["x": place.minX - origin.x, "y": place.minY - origin.y, "w": place.width, "h": place.height],
        ])
    }

    func fullTake(_ room: String, _ id: String, _ known: [UInt32], _ scroll: Double, _ wait: Double) throws -> Outcome {
        let cmd = "full"
        guard let window = store.load(room)?.windowID else { throw again(cmd, room, "no_handshake") }
        let b = try resolve(cmd, room, window, needs: ["message_list"])
        defer { if let (_, bar) = scroller(b) { _ = bar.setNumberValue(scroll) } }
        let deadline = clock.now() + wait
        if wait > 0, let cut = cutBubble(b, id) {
            let head = normalize(String(normalize(cut.text).dropLast(cut.text.hasSuffix("...") ? 3 : 1)))
            while true {
                for w in driver.windows() where w.windowID.map({ !known.contains($0) }) ?? false {
                    let parts = walk(w.node).visited.map(\.node)
                    guard let text = parts.lazy.filter({ $0.role == "AXTextArea" }).compactMap(\.stringValue)
                        .first(where: { normalize($0).hasPrefix(head) }) else { continue }
                    let closed = parts.first { $0.subrole == "AXCloseButton" }?.press() ?? false
                    return outcome(cmd, .ok, "ok", ["room": room, "text": text, "length": text.count, "viewer_closed": closed])
                }
                if clock.now() >= deadline { break }
                clock.sleep(config.pollInterval)
            }
        }
        throw abort(cmd, .unavailable, "full_view_not_shown", [
            "room": room, "reason": "no window with the whole text came up",
            "new_windows": driver.windows().compactMap(\.windowID).filter { !known.contains($0) }.map(Int.init),
        ])
    }
}
