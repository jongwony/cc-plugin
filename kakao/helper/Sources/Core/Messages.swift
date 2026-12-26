import Foundation

public struct Message: Equatable {
    /// Every text in the row, top to bottom.
    public let texts: [String]
    /// The message itself: text areas when the row has any, otherwise the texts that are not
    /// counters or time labels. Markers and send confirmation look only at this.
    public let body: [String]

    public init(texts: [String], body: [String]? = nil) {
        self.texts = texts
        self.body = body ?? texts.filter { !isVolatileLabel($0) }
    }

    public var text: String { body.joined(separator: "\n") }

    /// Texts outside the body: unread counters, time labels, sender names.
    public var labels: [String] { texts.filter { !body.contains($0) } }

    /// The body ends with an ellipsis: the bubble may be cut and need its full view.
    public var truncated: Bool { body.contains { endsWithEllipsis($0) } }

    var asJSON: [String: Any] { ["text": text, "labels": labels, "truncated": truncated] }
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

/// Rows of the message list, top to bottom. A row without body text is skipped.
/// Ends early once `usable` no longer holds after a row.
func messages(in list: UINode, while usable: () -> Bool = { true }) -> [Message] {
    let kids = list.children
    let rows = kids.filter { $0.role == "AXRow" }
    var out: [Message] = []
    for row in (rows.isEmpty ? kids : rows) {
        var texts: [String] = []
        var areas: [String] = []
        // A text element's value already holds its whole text; its children (links, runs) are not read.
        for v in walk(row, maxNodes: 300, maxDepth: 20, prune: { textRoles.contains($0.role ?? "") }).visited {
            guard let role = v.node.role, textRoles.contains(role) else { continue }
            let s = v.node.stringValue ?? v.node.title ?? ""
            guard !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { continue }
            texts.append(s)
            if role == "AXTextArea" { areas.append(s) }
        }
        let m = Message(texts: texts, body: areas.isEmpty ? nil : areas)
        guard usable() else { break }
        if !m.body.isEmpty { out.append(m) }
    }
    return out
}

/// Line endings unified, outer whitespace trimmed. Used for every text comparison.
func normalize(_ s: String) -> String {
    s.replacingOccurrences(of: "\r\n", with: "\n")
        .replacingOccurrences(of: "\r", with: "\n")
        .trimmingCharacters(in: .whitespacesAndNewlines)
}

let markerWindow = 3

private func rowHash(_ m: Message) -> String { fnv1a64(m.body.joined(separator: "\u{1F}")) }

/// Every row from the first loaded one up to a position.
private func digest(_ hashes: ArraySlice<String>) -> String { fnv1a64(hashes.joined(separator: "-")) }

/// Opaque marker for a position in the list:
/// "v2.<end index>.<digest of all loaded rows before it>.<hashes of up to 3 rows before end, '-'-joined>"
/// plus ".<minutes after midnight of the newest time label>" when one is loaded.
func marker(for msgs: [Message]) -> String {
    let k = min(markerWindow, msgs.count)
    if k == 0 { return "v2.0.0." }
    let hashes = msgs.map(rowHash)
    let tail = hashes.suffix(k).joined(separator: "-")
    let time = latestMinutes(msgs).map { ".\($0)" } ?? ""
    return "v2.\(msgs.count).\(digest(hashes[...])).\(tail)\(time)"
}

/// The marker could not be placed and the newest loaded time is earlier than the marker's: the
/// view moved back in history. A gap over 12 hours is read as a day change, not a jump.
func listJumpedBack(from marker: String, to msgs: [Message]) -> Bool {
    let parts = marker.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 5, let then = Int(parts[4]), let now = latestMinutes(msgs) else { return false }
    return now < then && then - now <= 12 * 60
}

enum Place: Equatable {
    /// The marker's position. `ambiguous`: the earliest of several, so rows may repeat.
    case at(Int, ambiguous: Bool)
    /// The rows before the position only repeat each other: rows that left the top and equal ones
    /// that arrived would look the same.
    case repeating
    /// None of the marker's last rows is loaded, or the marker is malformed.
    case lost
}

/// The rows are one group of rows, two or more times over; the last time may be cut.
private func onlyRepeats(_ hashes: ArraySlice<String>) -> Bool {
    guard hashes.count >= 2 else { return false }
    return (1...(hashes.count / 2)).contains { hashes.dropFirst($0).elementsEqual(hashes.dropLast($0)) }
}

/// Where the marker's position is among the rows loaded now.
///
/// The window loads only rows near the screen, so rows leave the top as new ones arrive. The recorded
/// index holds while every row before it is unchanged. Otherwise the marker's last 3 rows are looked
/// for, then its last 2, then its last 1, and the earliest match wins, so rows repeat rather than go missing.
func place(_ marker: String, in msgs: [Message]) -> Place {
    let parts = marker.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 4 || parts.count == 5, parts[0] == "v2", let end = Int(parts[1]), end >= 0 else { return .lost }
    let tail = parts[3].split(separator: "-").map(String.init)
    if tail.isEmpty { return end == 0 ? .at(0, ambiguous: false) : .lost }
    guard tail.count <= markerWindow, end >= tail.count else { return .lost }
    let hashes = msgs.map(rowHash)
    if end <= hashes.count, digest(hashes[..<end]) == parts[2] {
        return onlyRepeats(hashes[..<end]) ? .repeating : .at(end, ambiguous: false)
    }
    for j in stride(from: tail.count, through: 1, by: -1) {
        let want = Array(tail.suffix(j))
        guard hashes.count >= j else { continue }
        let hits = (j...hashes.count).filter { Array(hashes[($0 - j)..<$0]) == want }
        guard let first = hits.first else { continue }
        return onlyRepeats(hashes[..<first]) ? .repeating : .at(first, ambiguous: hits.count > 1)
    }
    return .lost
}

/// Rows after the marker's position, or nil when it cannot be placed.
func messages(after marker: String, in msgs: [Message]) -> (rows: [Message], ambiguous: Bool)? {
    guard case .at(let i, let ambiguous) = place(marker, in: msgs) else { return nil }
    return (Array(msgs[i...]), ambiguous)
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

/// `sent` appeared after the press: in a row after the pre-press position, or, when that position
/// is lost, as one more row showing it than before. A matching bubble already there never counts.
func sentAppeared(before: [Message], after: [Message], sent: String) -> Bool {
    if let found = messages(after: marker(for: before), in: after) {
        return found.rows.contains { rowShows($0, sent: sent) }
    }
    return after.filter { rowShows($0, sent: sent) }.count > before.filter { rowShows($0, sent: sent) }.count
}
