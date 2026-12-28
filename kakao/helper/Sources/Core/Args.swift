import Foundation

public enum Parsed {
    case help(String)
    case usage(String)
    case run(Command, Config)
}

public let usageText = """
kakao — one KakaoTalk (macOS) chat window per caller, through Accessibility only.

  kakao handshake --room <title> [--send-label <label>]... [--input-identifier <id>] [--list-identifier <id>]
  kakao read      --room <title> [--window <id>] [--after <marker>] [--limit <n>]
  kakao draft     --room <title> --window <id> (--text <text> | --text-file <path|->)
  kakao send      --room <title> --window <id> [--text <text> | --text-file <path|-> | --accept-edited <edited_id>]
  kakao clear     --room <title> --window <id>
  kakao locate    --room <title>
  kakao shot      --room <title> --window <id> [--out <path.png>]
  kakao full      --room <title> --cut <cut_id>

Common: [--state-dir <dir>] [--min-interval <seconds>] [--confirm-timeout <seconds>]
Env: KAKAO_STATE_DIR, KAKAO_MIN_INTERVAL, KAKAO_BUNDLE_ID
Output: one JSON object on stdout. Exit codes: 0 ok, 2 usage, 3 handshake incomplete,
4 handshake again, 5 input busy, 6 not verified, 7 send unconfirmed, 8 draft changed,
9 unavailable, 10 room not unique.
"""

private let valueFlags: Set<String> = [
    "--room", "--window", "--text", "--text-file", "--after", "--limit",
    "--send-label", "--input-identifier", "--list-identifier",
    "--state-dir", "--min-interval", "--confirm-timeout", "--out", "--accept-edited",
    "--cut", "--begins", "--known", "--from-end", "--wait",
]
private let commonFlags: Set<String> = ["--state-dir", "--min-interval", "--confirm-timeout"]
private let allowed: [String: Set<String>] = [
    "handshake": ["--room", "--send-label", "--input-identifier", "--list-identifier"],
    "read": ["--room", "--window", "--after", "--limit"],
    "draft": ["--room", "--window", "--text", "--text-file"],
    "send": ["--room", "--window", "--text", "--text-file", "--accept-edited"],
    "clear": ["--room", "--window"],
    "locate": ["--room"],
    "shot": ["--room", "--window", "--out"],
    "full-find": ["--room", "--cut"],
    // hold.mjs gives the flags of `full` to both halves.
    "full-take": ["--room", "--cut", "--begins", "--known", "--from-end", "--wait"],
]

public let defaultMinInterval: Double = 20
public let defaultConfirmTimeout: Double = 5

/// `readFile` reads a path, or standard input for "-".
public func parseArguments(_ argv: [String], env: [String: String],
                           readFile: (String) throws -> String) -> Parsed {
    if argv.isEmpty || ["--help", "-h", "help"].contains(argv[0]) { return .help(usageText) }
    let cmd = argv[0]
    guard let permitted = allowed[cmd] else { return .usage("unknown command: \(cmd)") }

    var values: [String: [String]] = [:]
    var i = 1
    while i < argv.count {
        let flag = argv[i]
        // Only in flag position: a --text value of "--help" is text.
        if flag == "--help" || flag == "-h" { return .help(usageText) }
        guard valueFlags.contains(flag) else { return .usage("unknown option: \(flag)") }
        guard permitted.contains(flag) || commonFlags.contains(flag) else {
            return .usage("\(flag) does not apply to \(cmd)")
        }
        guard i + 1 < argv.count else { return .usage("\(flag) needs a value") }
        values[flag, default: []].append(argv[i + 1])
        i += 2
    }
    for (flag, vs) in values where vs.count > 1 && flag != "--send-label" {
        return .usage("\(flag) given more than once")
    }
    func one(_ f: String) -> String? { values[f]?.first }

    let home = env["HOME"] ?? NSHomeDirectory()
    var config = Config(
        stateDir: one("--state-dir") ?? env["KAKAO_STATE_DIR"] ?? "\(home)/.local/state/kakao",
        bundleID: env["KAKAO_BUNDLE_ID"] ?? "com.kakao.KakaoTalkMac",
        minInterval: defaultMinInterval,
        confirmTimeout: defaultConfirmTimeout)
    if let s = one("--min-interval") ?? env["KAKAO_MIN_INTERVAL"] {
        guard let v = Double(s), v >= 0 else { return .usage("min-interval must be a number >= 0") }
        config.minInterval = v
    }
    if let s = one("--confirm-timeout") {
        guard let v = Double(s), v > 0 else { return .usage("--confirm-timeout must be a number > 0") }
        config.confirmTimeout = v
    }

    guard let room = one("--room"), !room.isEmpty else { return .usage("--room is required") }

    if cmd == "handshake" {
        let hints = Hints(sendLabels: values["--send-label"],
                          inputIdentifier: one("--input-identifier"),
                          listIdentifier: one("--list-identifier"))
        return .run(.handshake(room: room, hints: hints), config)
    }
    if cmd == "locate" { return .run(.locate(room: room), config) }

    if cmd == "full-find" {
        guard let cut = one("--cut"), !cut.isEmpty else { return .usage("--cut is required: the cut_id that read gives") }
        return .run(.fullFind(room: room, cut: cut), config)
    }
    if cmd == "full-take" {
        guard let begins = one("--begins"), !begins.isEmpty else { return .usage("--begins is required: from full-find") }
        return .run(.fullTake(room: room, begins: begins, known: (one("--known") ?? "").split(separator: ",").compactMap { UInt32($0) },
                              fromEnd: Double(one("--from-end") ?? "") ?? 0, wait: Double(one("--wait") ?? "") ?? 0), config)
    }
    let given = one("--window")
    guard given != nil || cmd == "read" else { return .usage("--window is required (from handshake)") }
    guard let window = UInt32(given ?? "0") else { return .usage("--window must be a window id number") }

    if one("--text") != nil && one("--text-file") != nil {
        return .usage("give --text or --text-file, not both")
    }
    if one("--accept-edited") != nil, one("--text") != nil || one("--text-file") != nil {
        return .usage("--accept-edited goes without --text and --text-file")
    }
    var text = one("--text")
    if let p = one("--text-file") {
        do { text = try readFile(p) } catch { return .usage("cannot read --text-file \(p): \(error)") }
        // A file's final line ending belongs to the file, not to the message.
        // Swift counts "\r\n" as one Character.
        if let end = text?.last, ["\r\n", "\n", "\r"].contains(end) { text?.removeLast() }
    }
    if let t = text, t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        return .usage("text is empty")
    }

    switch cmd {
    case "read":
        var limit = 30
        if let s = one("--limit") {
            guard let v = Int(s), v > 0 else { return .usage("--limit must be a positive integer") }
            limit = v
        }
        return .run(.read(room: room, window: given == nil ? nil : window, after: one("--after"), limit: limit), config)
    case "draft":
        guard let t = text else { return .usage("draft needs --text or --text-file") }
        return .run(.draft(room: room, window: window, text: t), config)
    case "shot":
        return .run(.shot(room: room, window: window, out: one("--out")), config)
    case "send":
        return .run(.send(room: room, window: window, text: text, accepted: one("--accept-edited")), config)
    default:
        return .run(.clear(room: room, window: window), config)
    }
}
