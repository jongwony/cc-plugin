import Foundation

public struct Message: Equatable {
    /// Every text in the row, top to bottom.
    public let texts: [String]
    /// The message itself: text areas when the row has any, otherwise the texts that are not
    /// counters or time labels. Markers and send confirmation look only at this.
    public let body: [String]
    /// Stands for a row that left its reads unanswered: what it holds is not known.
    public let unanswered: Bool
    /// The row has the button that shows a cut bubble whole.
    public let hasFullView: Bool

    public init(texts: [String], body: [String]? = nil, unanswered: Bool = false, hasFullView: Bool = false) {
        self.texts = texts
        self.body = body ?? texts.filter { !isVolatileLabel($0) }
        self.unanswered = unanswered
        self.hasFullView = hasFullView
    }

    public var text: String { body.joined(separator: "\n") }

    /// Texts outside the body: unread counters, time labels, sender names.
    public var labels: [String] { texts.filter { !body.contains($0) } }

    /// The body ends with an ellipsis: the bubble may be cut and need its full view.
    public var truncated: Bool { body.contains { endsWithEllipsis($0) } }

    /// Names a cut bubble that `full` can show whole.
    var cutID: String? { hasFullView ? rowHash(self) : nil }

    var asJSON: [String: Any] {
        var d: [String: Any] = ["text": text, "labels": labels, "truncated": truncated]
        if unanswered { d["unanswered"] = true }
        if let id = cutID { d["cut_id"] = id }
        return d
    }
}

let textRoles: Set<String> = ["AXTextArea", "AXStaticText", "AXTextField"]

// The unread counter is prefixed to the time label in the same element ("1\n오후 10:25").
private let volatilePatterns: [NSRegularExpression] = [
    #"^\d{1,4}$"#,                                                                  // counter alone
    #"^(\d{1,4}\s+)?(오전|오후|AM|PM)?\s*\d{1,2}:\d{2}(\s*(AM|PM|am|pm))?$"#,        // [counter] time
].map { try! NSRegularExpression(pattern: $0) }

private let timePattern = try! NSRegularExpression(
    pattern: #"(?:(오전|오후|AM|PM)\s*)?(\d{1,2}):(\d{2})(?:\s*(AM|PM|am|pm))?"#)

/// Minutes after midnight of the first time label among `labels`, if any.
func minutesOfDay(_ labels: [String]) -> Int? {
    for l in labels {
        let r = NSRange(l.startIndex..., in: l)
        guard let m = timePattern.firstMatch(in: l, range: r),
              let hr = Range(m.range(at: 2), in: l), let mr = Range(m.range(at: 3), in: l),
              var h = Int(l[hr]), let mm = Int(l[mr]), h < 24, mm < 60 else { continue }
        let mer = [1, 4].compactMap { Range(m.range(at: $0), in: l).map { String(l[$0]).uppercased() } }.first
        if let mer, h < 12, mer == "오후" || mer == "PM" { h += 12 }
        if let mer, h == 12, mer == "오전" || mer == "AM" { h = 0 }
        return h * 60 + mm
    }
    return nil
}

/// The time of the newest row that carries one.
func latestMinutes(_ msgs: [Message]) -> Int? {
    for m in msgs.reversed() { if let t = minutesOfDay(m.labels) { return t } }
    return nil
}

/// Text the app changes after the fact (read counters, merged time labels).
func isVolatileLabel(_ s: String) -> Bool {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    let range = NSRange(t.startIndex..., in: t)
    return volatilePatterns.contains { $0.firstMatch(in: t, range: range) != nil }
}

func endsWithEllipsis(_ s: String) -> Bool {
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    return t.hasSuffix("…") || t.hasSuffix("...")
}

/// The rows of the message list, top to bottom. Ends early once `usable` no longer holds.
func listRows(_ list: UINode, while usable: () -> Bool = { true }) -> [UINode] {
    let kids = list.children
    let rows = kids.filter { usable() && $0.role == "AXRow" }
    return rows.isEmpty ? kids : rows
}

/// What one row holds, and the button that shows its cut bubble whole; a row without a message, such as a
/// date line, has an empty body. Ends early once `usable` no longer holds. Nil where the row's parts are other
/// elements once they are read: KakaoTalk may build a row that is out of view anew at each question, and what
/// its parts then say is mixed up.
func content(of row: UINode, while usable: () -> Bool = { true }) -> (message: Message, fullView: UINode?)? {
    var texts: [String] = []
    var areas: [String] = []
    var buttons: [UINode] = []
    // A text element's value already holds its whole text; its children (links, runs) are not read.
    let visited = walk(row, maxNodes: 300, maxDepth: 20, while: usable, prune: { textRoles.contains($0.role ?? "") }).visited
    for v in visited {
        if v.node.role == "AXButton" { buttons.append(v.node) }
        guard usable(), let role = v.node.role, textRoles.contains(role) else { continue }
        let s = v.node.stringValue ?? v.node.title ?? ""
        guard !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
        texts.append(s)
        if role == "AXTextArea" { areas.append(s) }
    }
    // The button under a cut bubble is the row's one button that carries no name.
    let fullView = areas.contains(where: endsWithEllipsis)
        ? pick(buttons.filter { ($0.title ?? "").isEmpty && ($0.nodeDescription ?? "").isEmpty }).node : nil
    // A part that had no parts of its own is asked too: a row half built has lost some.
    let parts = Dictionary(grouping: visited.dropFirst(), by: { $0.path.dropLast() })
    for v in visited where v.path.isEmpty || !textRoles.contains(v.node.role ?? "") {
        guard usable() else { break }
        let now = v.node.children, then = parts[v.path[...]] ?? []
        guard now.count == then.count, zip(now, then).allSatisfy({ $0.isSame($1.node) }) else { return nil }
    }
    return (Message(texts: texts, body: areas.isEmpty ? nil : areas, hasFullView: fullView != nil), fullView)
}

/// Line endings unified, outer whitespace trimmed. Used for every text comparison.
func normalize(_ s: String) -> String {
    s.replacingOccurrences(of: "\r\n", with: "\n")
        .replacingOccurrences(of: "\r", with: "\n")
        .trimmingCharacters(in: .whitespacesAndNewlines)
}

/// Names a text in the input box, so that an approval holds for that text alone.
func editedID(_ s: String) -> String { fnv1a64(normalize(s)) }

/// How many rows before a position name it once the rows above them have changed.
let markerWindow = 8

private func rowHash(_ m: Message) -> String { fnv1a64(m.body.joined(separator: "\u{1F}")) }

/// Every row from the first loaded one up to a position.
private func digest(_ hashes: ArraySlice<String>) -> String { fnv1a64(hashes.joined(separator: "-")) }

/// Opaque marker for a position in the list:
/// "v3.<end index>.<digest of all loaded rows before it>.<hashes of up to 8 rows before end, '-'-joined>"
/// plus ".<minutes after midnight of the newest time label>" when one is loaded.
func marker(for msgs: [Message]) -> String {
    let hashes = msgs.map(rowHash)
    let time = latestMinutes(msgs).map { ".\($0)" } ?? ""
    return "v3.\(msgs.count).\(digest(hashes[...])).\(hashes.suffix(markerWindow).joined(separator: "-"))\(time)"
}

/// The marker could not be placed and the newest loaded time is earlier than the marker's: the
/// view may have moved back in history. A gap over 12 hours is read as a day change, not a jump.
func listJumpedBack(from marker: String, to msgs: [Message]) -> Bool {
    let parts = marker.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 5, let then = Int(parts[4]), let now = latestMinutes(msgs) else { return false }
    return now < then && then - now <= 12 * 60
}

/// The rows are one group of rows, two or more times over; the last time may be cut.
private func onlyRepeats(_ hashes: ArraySlice<String>) -> Bool {
    guard hashes.count >= 2 else { return false }
    return (1...(hashes.count / 2)).contains { hashes.dropFirst($0).elementsEqual(hashes.dropLast($0)) }
}

/// The marker's position among the rows loaded now, or nil where they do not settle it.
///
/// The window loads only rows near the screen, so rows leave the top as new ones arrive. The recorded
/// index holds while every row before it is unchanged; otherwise the marker's last 8 rows place it
/// where they stand together, unless even the last 3 of them stand anywhere else. Rows that only repeat
/// each other settle nothing: ones that left the top and equal ones that arrived look the same.
func place(_ marker: String, in msgs: [Message]) -> Int? {
    let parts = marker.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 4 || parts.count == 5, parts[0] == "v3", let end = Int(parts[1]), end >= 0 else { return nil }
    // A row that did not answer is no known row: it never stands for one that the marker names.
    let hashes = msgs.map { $0.unanswered ? "" : rowHash($0) }
    if end <= hashes.count, digest(hashes[..<end]) == parts[2] { return onlyRepeats(hashes[..<end]) ? nil : end }
    let tail = parts[3].split(separator: "-").map(String.init)
    guard tail.count == markerWindow else { return nil }
    let hits = ends(of: tail.suffix(3), in: hashes)
    return hits.count == 1 && ends(of: tail[...], in: hashes) == hits ? hits[0] : nil
}

/// Every position in `all` that `part` ends at.
private func ends<T: Equatable>(of part: ArraySlice<T>, in all: [T]) -> [Int] {
    guard all.count >= part.count else { return [] }
    return (part.count...all.count).filter { all[($0 - part.count)..<$0].elementsEqual(part) }
}

/// A row shows `sent`: its body equals it, or some body text is its cut-off beginning.
func rowShows(_ m: Message, sent: String) -> Bool {
    let want = normalize(sent)
    if normalize(m.text) == want { return true }
    for t in m.body {
        let n = normalize(t)
        if n == want { return true }
        if endsWithEllipsis(n) {
            var head = n
            if head.hasSuffix("…") { head.removeLast() } else { head.removeLast(3) }
            head = normalize(head)
            if head.count >= 10 && want.hasPrefix(head) { return true }
        }
    }
    return false
}

/// `sent` appeared after the press: in a row after the ones that were there before it. Those end where
/// they did while all of them are unchanged, otherwise where the newest 3, which stood in one place alone,
/// do so again with the old rows above them, up to 8, unchanged. Where the newest 3 repeat, they end at the
/// last place where the newest 8 stand together, and no earlier than they did while the first row is the
/// same. Where none of these holds, nothing is confirmed.
func sentAppeared(before: [Message], after: [Message], sent: String) -> Bool {
    let old = before.map(\.body), now = after.map(\.body)
    let shows = { (end: Int) in after.dropFirst(end).contains { rowShows($0, sent: sent) } }
    if now.starts(with: old) { return shows(old.count) }
    let newest = ends(of: old.suffix(3), in: now)
    if ends(of: old.suffix(3), in: old).count == 1, old.count >= 3, newest.count == 1,
        now[..<newest[0]].suffix(markerWindow) == old.suffix(min(newest[0], markerWindow)) {
        return shows(newest[0])
    }
    guard let end = ends(of: old.suffix(markerWindow), in: now).last else { return false }
    return shows(now.first == old.first ? max(end, old.count) : end)
}
