import Foundation

// Hand-rolled runner: no XCTest dependency, so it builds with the command line tools alone.
var failed: [String] = []
var current = ""

func expect(_ cond: Bool, _ msg: String, line: Int = #line) {
    if !cond { failed.append("\(current) (line \(line)): \(msg)") }
}

func test(_ name: String, _ body: () throws -> Void) {
    current = name
    let before = failed.count
    do { try body() } catch { failed.append("\(name): threw \(error)") }
    print(failed.count == before ? "ok   \(name)" : "FAIL \(name)")
}

let roomTitle = "Test Room"
let windowID: UInt32 = 4242

struct Env {
    let engine: Engine
    let driver: FakeDriver
    let room: FakeRoom
    let clock: FakeClock
    let store: RoomStore
    var config: Config
}

func makeEnv(messages: [String] = ["hello", "how are you"], bubblesSettable: Bool = false,
             configure: (inout Config) -> Void = { _ in }) -> Env {
    let dir = (NSTemporaryDirectory() as NSString).appendingPathComponent("kakao-test-\(UUID().uuidString)")
    var config = Config(stateDir: dir, bundleID: "test.bundle", minInterval: 20, confirmTimeout: 2)
    config.pollInterval = 0.5
    configure(&config)
    let room = FakeRoom(messages: messages, bubblesSettable: bubblesSettable)
    room.window.title = roomTitle
    let driver = FakeDriver()
    driver.wins = [
        WindowInfo(windowID: 1, title: "Other Room", isFocused: false, node: FakeRoom(messages: ["x"]).window),
        WindowInfo(windowID: windowID, title: roomTitle, isFocused: false, node: room.window),
    ]
    let clock = FakeClock()
    let store = RoomStore(stateDir: dir)
    return Env(engine: Engine(driver: driver, store: store, clock: clock, config: config),
               driver: driver, room: room, clock: clock, store: store, config: config)
}

@discardableResult
func handshake(_ e: Env, hints: Hints = Hints()) -> Outcome {
    let o = e.engine.run(.handshake(room: roomTitle, hints: hints))
    expect(o.exit == .ok, "handshake should succeed, got \(o.json)")
    return o
}

func send(_ e: Env, _ text: String?, accepted: String? = nil) -> Outcome {
    e.engine.run(.send(room: roomTitle, window: windowID, text: text, accepted: accepted))
}

/// The id that `send` gives for the edited text in the box, which a person then approves.
func approve(_ e: Env) -> String {
    let o = send(e, nil)
    expect(o.exit == .draftChanged, o.json)
    return o.body["edited_id"] as? String ?? "none"
}

func noFile(_ p: String) throws -> String { throw NSError(domain: "test", code: 1) }

// MARK: arguments

test("args: send with text parses") {
    guard case .run(.send(let r, let w, let t, let a), let c) =
        parseArguments(["send", "--room", "R", "--window", "7", "--text", "hi"], env: ["HOME": "/h"], readFile: noFile)
    else { return expect(false, "did not parse") }
    expect(r == "R" && w == 7 && t == "hi" && a == nil, "values")
    expect(c.stateDir == "/h/.local/state/kakao", "default state dir")
    expect(c.minInterval == defaultMinInterval, "default interval")
}

test("args: usage errors") {
    let cases: [[String]] = [
        ["send", "--window", "1", "--text", "x"],                  // no room
        ["send", "--room", "R", "--window", "abc"],                // bad window
        ["draft", "--room", "R", "--window", "1"],                 // no text
        ["read", "--room", "R", "--window", "1", "--text", "x"],   // text on read
        ["send", "--room", "R", "--window", "1", "--text", "a", "--text-file", "f"],
        ["send", "--room", "R", "--window", "1", "--text", "   "], // empty text
        ["frobnicate", "--room", "R"],
        ["handshake", "--room"],
        ["send", "--room", "R", "--window", "1", "--min-interval", "-1"],
        ["send", "--room", "R", "--window", "1", "--accept-edited"],            // no id
        ["send", "--room", "R", "--window", "1", "--accept-edited", "--min-interval", "5"],
        ["send", "--room", "R", "--window", "1", "--accept-edited", "ab12", "--text", "a"],
    ]
    for argv in cases {
        if case .usage = parseArguments(argv, env: [:], readFile: noFile) { continue }
        expect(false, "expected usage error for \(argv)")
    }
}

test("args: help, text file, repeatable send label, env interval") {
    if case .help = parseArguments([], env: [:], readFile: noFile) {} else { expect(false, "empty → help") }
    if case .help = parseArguments(["send", "--help"], env: [:], readFile: noFile) {} else { expect(false, "--help") }
    guard case .run(.draft(_, _, let t), let c) = parseArguments(
        ["draft", "--room", "R", "--window", "1", "--text-file", "-"],
        env: ["KAKAO_MIN_INTERVAL": "45"], readFile: { _ in "line1\nline2" }) else { return expect(false, "draft") }
    expect(t == "line1\nline2" && c.minInterval == 45, "text file and env interval")
    guard case .run(.handshake(_, let h), _) = parseArguments(
        ["handshake", "--room", "R", "--send-label", "A", "--send-label", "B", "--input-identifier", "in"],
        env: [:], readFile: noFile) else { return expect(false, "handshake") }
    expect(h.sendLabels == ["A", "B"] && h.inputIdentifier == "in", "hints")
}

// MARK: handshake

test("handshake: one window, all elements → ok, state written") {
    let e = makeEnv()
    let o = handshake(e)
    expect(o.body["window_id"] as? Int == Int(windowID), "window id in output")
    expect(o.body["kakao_version"] as? String == "9.9.9 (1)", "version")
    let checks = o.body["checks"] as? [String: String] ?? [:]
    expect(checks["input"] == "ok" && checks["send_button"] == "ok" && checks["message_list"] == "ok", "checks \(checks)")
    expect(checks["cg_cross_check"] == "unreadable", "cg unreadable when names nil")
    expect(e.store.load(roomTitle)?.windowID == windowID, "state file")
}

test("handshake: zero or two windows with the title → exit 10") {
    let e = makeEnv()
    e.driver.wins.append(WindowInfo(windowID: 9, title: roomTitle, isFocused: false, node: FakeRoom(messages: []).window))
    expect(e.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .roomNotUnique, "two")
    expect(e.engine.run(.handshake(room: "Nope", hints: Hints())).exit == .roomNotUnique, "zero")
    let f = makeEnv()
    f.driver.cg = 2
    expect(f.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .roomNotUnique, "cg sees two")
}

test("handshake: unknown button label → exit 3 with candidates; hint fixes it and persists") {
    let e = makeEnv()
    e.room.button.title = nil
    e.room.button.nodeDescription = "Submit"
    let o = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(o.exit == .handshakeIncomplete, "exit 3, got \(o.json)")
    expect((o.body["missing"] as? [String]) == ["send_button"], "missing list")
    let cands = (o.body["candidates"] as? [String: Any])?["send_button"] as? [[String: Any]] ?? []
    expect(cands.contains { $0["description"] as? String == "Submit" }, "candidate shows the label")
    expect(e.store.load(roomTitle) == nil, "no state on incomplete handshake")
    handshake(e, hints: Hints(sendLabels: ["Submit"]))
    expect(e.store.load(roomTitle)?.hints.sendLabels == ["Submit"], "hint persisted")
    e.room.wireWorkingSend()
    expect(send(e, "uses the persisted hint").exit == .ok, "send with persisted hint")
}

test("handshake: settable bubbles inside the table are not taken for the input box") {
    let e = makeEnv(bubblesSettable: true)
    handshake(e)
}

test("handshake: missing window id → exit 3") {
    let e = makeEnv()
    e.driver.wins = [WindowInfo(windowID: nil, title: roomTitle, isFocused: false, node: e.room.window)]
    let o = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(o.exit == .handshakeIncomplete && (o.body["missing"] as? [String])?.first == "window_id", o.json)
}

test("unavailable: not trusted / not running → exit 9") {
    let e = makeEnv()
    e.driver.state = .notTrusted
    expect(e.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .unavailable, "not trusted")
    e.driver.state = .notRunning
    expect(e.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .unavailable, "not running")
}

// MARK: re-check on every command

test("re-check: no handshake, other id, title change, version change, window gone → exit 4, nothing touched") {
    let e = makeEnv()
    expect(send(e, "x").exit == .handshakeAgain, "no handshake")
    handshake(e)
    expect(e.engine.run(.draft(room: roomTitle, window: 1, text: "x")).exit == .handshakeAgain, "other window id")
    e.driver.wins[1] = WindowInfo(windowID: windowID, title: "Renamed", isFocused: false, node: e.room.window)
    expect(send(e, "x").exit == .handshakeAgain, "title mismatch")
    e.driver.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: false, node: e.room.window)
    e.driver.state = .running(version: "10.0 (2)", frontmost: false)
    let v = send(e, "x")
    expect(v.exit == .handshakeAgain && v.body["reason"] as? String == "app_version_changed", v.json)
    e.driver.state = .running(version: "9.9.9 (1)", frontmost: false)
    e.driver.wins.removeLast()
    expect(send(e, "x").exit == .handshakeAgain, "window gone")
    expect(e.room.input.setCount == 0 && e.room.button.pressCount == 0, "nothing set or pressed")
}

// MARK: draft

test("draft: empty input → drafted and recorded") {
    let e = makeEnv()
    handshake(e)
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "a question"))
    expect(o.exit == .ok && o.body["status"] as? String == "drafted", o.json)
    expect(e.room.input.stringValue == "a question", "value set")
    expect(e.store.load(roomTitle)?.draftText == "a question", "draft recorded")
    expect(e.room.button.pressCount == 0, "draft never presses")
    let again = e.engine.run(.draft(room: roomTitle, window: windowID, text: "a question"))
    expect(again.body["status"] as? String == "already_drafted" && e.room.input.setCount == 1, "idempotent")
}

test("draft: someone else's text in the input → exit 5, untouched") {
    let e = makeEnv()
    handshake(e)
    e.room.input.stringValue = "half typed by a pers"
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    expect(o.exit == .inputBusy, o.json)
    expect(e.room.input.stringValue == "half typed by a pers" && e.room.input.setCount == 0, "untouched")
}

test("draft: read-back differs → exit 6, nothing recorded once the own result is gone") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in n.stringValue = String(t.prefix(3)); return true }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(o.exit == .notVerified && o.body["status"] as? String == "draft_mismatch", o.json)
    expect(e.room.input.stringValue == "" && e.room.input.setCount == 2, "set, then own result removed")
    expect(e.store.load(roomTitle)?.draftText == nil, "not recorded")
}

test("presence: app frontmost, this window focused, recent input → exit 5 person_active") {
    let e = makeEnv()
    handshake(e)
    e.driver.state = .running(version: "9.9.9 (1)", frontmost: true)
    e.driver.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: true, node: e.room.window)
    e.driver.idle = 0.4
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "x"))
    expect(o.exit == .inputBusy && o.body["status"] as? String == "person_active", o.json)
    expect(e.room.input.setCount == 0, "untouched")
    e.driver.idle = 30
    expect(e.engine.run(.draft(room: roomTitle, window: windowID, text: "x")).exit == .ok, "idle long enough")
}

// MARK: send

test("send --text: drafted, pressed once, confirmed") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    let o = send(e, "first message")
    expect(o.exit == .ok && o.body["status"] as? String == "sent", o.json)
    expect(e.room.button.pressCount == 1, "pressed once")
    expect(e.store.load(roomTitle)?.lastSendAt == e.clock.t, "send stamped")
    expect(e.store.load(roomTitle)?.draftText == nil, "draft record cleared")
}

test("send: press does nothing → exit 7, never pressed twice, input left") {
    let e = makeEnv()
    handshake(e)
    e.room.button.onPress = { true }
    let o = send(e, "lost?")
    expect(o.exit == .sendUnconfirmed, o.json)
    expect(e.room.button.pressCount == 1, "one press only")
    expect(e.room.input.stringValue == "lost?", "input untouched after press")
    expect(o.body["input_cleared"] as? Bool == false && o.body["text_appeared"] as? Bool == false, "observations")
}

test("send: same text already the last bubble is not taken as confirmation") {
    let e = makeEnv(messages: ["ok"])
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in room.input.stringValue = ""; return true }
    let o = send(e, "ok")
    expect(o.exit == .sendUnconfirmed && o.body["text_appeared"] as? Bool == false, o.json)
}

test("send: a long text shown cut with an ellipsis still confirms") {
    let e = makeEnv()
    handshake(e)
    let long = String(repeating: "긴 문장입니다. ", count: 40)
    e.room.wireWorkingSend(shown: { String($0.prefix(60)) + "…" })
    let o = send(e, long)
    expect(o.exit == .ok, o.json)
}

test("send without --text: recorded draft → sent; edited → exit 8; --accept-edited → sent") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "draft one"))
    expect(send(e, nil).exit == .ok, "recorded draft sent")

    e.clock.t += 100
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "draft two"))
    e.room.input.stringValue = "draft two, edited by a person"
    let changed = send(e, nil)
    expect(changed.exit == .draftChanged, changed.json)
    expect(e.room.button.pressCount == 1, "no press on changed draft")
    expect(send(e, nil, accepted: changed.body["edited_id"] as? String).exit == .ok, "accept edited")

    e.clock.t += 100
    expect(send(e, nil).exit == .draftChanged, "empty input → no_draft")
}

test("send: per-room interval waits before pressing, then re-checks") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    expect(send(e, "one").exit == .ok, "first")
    e.clock.t += 5
    var boxDuringWait: String?
    e.clock.onSleep = { [unowned room = e.room] in boxDuringWait = room.input.stringValue }
    let o = send(e, "two")
    expect(boxDuringWait == "", "nothing drafted while waiting, box was \(boxDuringWait ?? "nil")")
    expect(o.exit == .ok, o.json)
    expect(e.clock.slept.first == 15, "waited the remaining 15 s, slept \(e.clock.slept)")
    expect(o.body["waited_seconds"] as? Double == 15, "reported wait")
}

test("send: title changes during the interval wait → exit 4, not pressed") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    expect(send(e, "one").exit == .ok, "first")
    e.clock.onSleep = { [unowned d = e.driver, room = e.room] in
        d.wins[1] = WindowInfo(windowID: windowID, title: "Someone else", isFocused: false, node: room.window)
    }
    let o = send(e, "two")
    expect(o.exit == .handshakeAgain, o.json)
    expect(e.room.button.pressCount == 1, "second not pressed")
    expect(e.room.input.stringValue == "", "second never drafted")
}

test("send: button disabled after drafting → exit 6, own draft cleared") {
    let e = makeEnv()
    handshake(e)
    e.room.button.isEnabled = false
    let o = send(e, "will not go")
    expect(o.exit == .notVerified && o.body["cleared_own_draft"] as? Bool == true, o.json)
    expect(e.room.input.stringValue == "", "own text removed")
    expect(e.room.button.pressCount == 0, "not pressed")
}

test("send: the button turns enabled a moment after the box is filled → waits, then sends") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    e.room.button.isEnabled = false
    var filledAt: Double?
    e.room.input.onSet = { [unowned clock = e.clock] n, t in n.stringValue = t; filledAt = t.isEmpty ? nil : clock.t; return true }
    e.clock.onSleep = { [unowned room = e.room, unowned clock = e.clock] in
        if let f = filledAt, clock.t - f >= 0.5 { room.button.isEnabled = true }
    }
    let o = send(e, "late button")
    expect(o.exit == .ok && e.room.button.pressCount == 1, o.json)
    expect(e.clock.slept.prefix(5).allSatisfy { $0 == 0.1 }, "polled in 0.1 s steps: \(e.clock.slept.prefix(6))")
}

test("send: the button never turns enabled → exit 6 after the enable wait, own draft cleared") {
    let e = makeEnv()
    handshake(e)
    e.room.button.isEnabled = false
    let start = e.clock.t
    let o = send(e, "never")
    expect(o.exit == .notVerified && o.body["cleared_own_draft"] as? Bool == true, o.json)
    expect(e.clock.t - start >= 3.0 && e.room.button.pressCount == 0, "waited \(e.clock.t - start) s, not pressed")
}

test("send: an AX error from the press does not decide; the appearing text does") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    let working = e.room.button.onPress!
    e.room.button.onPress = { _ = working(); return false }
    let o = send(e, "pressed anyway")
    expect(o.exit == .ok && o.body["press_reported"] as? Bool == false, o.json)
}

test("screen locked: reported as such by the app state or by every window titled with the app's name") {
    let e = makeEnv()
    handshake(e)
    e.driver.state = .screenLocked
    let a = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(a.exit == .unavailable && a.body["status"] as? String == "screen_locked", a.json)
    e.driver.state = .running(version: "9.9.9 (1)", frontmost: false)
    e.driver.wins = e.driver.wins.map { WindowInfo(windowID: nil, title: "카카오톡", isFocused: false, node: $0.node) }
    let h = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(h.exit == .unavailable && h.body["status"] as? String == "screen_locked", h.json)
    let r = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(r.body["status"] as? String == "screen_locked", r.json)
    e.driver.wins = [e.driver.wins[0]]      // only the main window open: an ordinary state, not a lock
    expect(e.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .roomNotUnique, "one window titled with the app name")
}

test("signed out: every command that reads the windows says so; a room with the sign-in title is a room") {
    let e = makeEnv()
    handshake(e)
    let room = e.driver.wins
    e.driver.wins = [WindowInfo(windowID: 7, title: "로그인", isFocused: false,
                                node: FakeNode("AXWindow", title: "로그인", id: "Main Window"))]
    for c in [Command.locate(room: roomTitle), .handshake(room: roomTitle, hints: Hints()),
              .read(room: roomTitle, window: nil, after: nil, limit: 5), .read(room: roomTitle, window: windowID, after: nil, limit: 5)] {
        let o = e.engine.run(c)
        expect(o.exit == .unavailable && o.body["status"] as? String == "signed_out", o.json)
    }
    e.driver.wins = room + [WindowInfo(windowID: 8, title: "로그인", isFocused: false, node: FakeRoom(messages: ["x"]).window)]
    handshake(e)
}

/// The window stops answering once a walk reaches row `i`: that row and the later ones read as empty.
func stopAnswering(_ e: Env, atRow i: Int, titleToo: Bool, then: @escaping () -> Void = {}) {
    let rows = e.room.table.children.map { $0 as! FakeNode }
    rows[i].onChildren = {
        for r in rows[i...] { r.onChildren = nil; r.children = [] }
        if titleToo { e.room.window.title = nil }
        then()
    }
}

test("read: the lock falls during the walk → screen_locked, no rows and no marker") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    stopAnswering(e, atRow: 1, titleToo: false) { e.driver.state = .screenLocked }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .unavailable && o.body["status"] as? String == "screen_locked", o.json)
    expect(o.body["messages"] == nil && o.body["marker"] == nil, o.json)
}

test("read: elements stop answering before the lock is reported → screen_locked, no rows and no marker") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    stopAnswering(e, atRow: 1, titleToo: true)
    e.clock.onSleep = { e.driver.state = .screenLocked }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .unavailable && o.body["status"] as? String == "screen_locked", o.json)
    expect(o.body["messages"] == nil && o.body["marker"] == nil, o.json)
}

test("read: the title still answers and the lock is reported a moment later → screen_locked, no rows and no marker") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    stopAnswering(e, atRow: 1, titleToo: false)
    e.clock.onSleep = { e.driver.state = .screenLocked }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .unavailable && o.body["status"] as? String == "screen_locked", o.json)
    expect(o.body["messages"] == nil && o.body["marker"] == nil, o.json)
}

test("read: the window goes away during the walk, no lock → exit 4, no rows and no marker") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    stopAnswering(e, atRow: 1, titleToo: true)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "title_mismatch", o.json)
    expect(o.body["messages"] == nil && o.body["marker"] == nil, o.json)
}

test("read: a row that leaves one read unanswered is read again, not left out") {
    for part in ["row", "text"] {
        let e = makeEnv(messages: ["one", "two", "three"])
        handshake(e)
        let row = e.room.table.children[1] as! FakeNode
        e.driver.silence(part == "row" ? row : (row.children[0] as! FakeNode).children[0] as! FakeNode)
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
        expect(o.exit == .ok && texts(o) == ["one", "two", "three"], "\(part): \(o.json)")
    }
}

test("read: a list that goes on not answering → exit 4, no rows and no marker, and what did not answer is named") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    e.driver.silence(e.room.table, reads: 99)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered", o.json)
    expect(o.body["messages"] == nil && o.body["marker"] == nil, o.json)
    expect(o.body["unanswered_read"] as? String == "AXChildren of AXCell, AXError -25202", o.json)
    expect(e.driver.unansweredReads == 2, "each walk ends at the first one: \(e.driver.unansweredReads)")
}

test("read: a row that goes on not answering → the others come back, its place is told, and the marker stands before it") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    let row = e.room.table.children[1] as! FakeNode
    e.driver.silence(row, reads: 99)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    let told = (o.body["messages"] as? [[String: Any]] ?? []).map { $0["unanswered"] as? Bool ?? false }
    expect(o.exit == .ok && o.body["status"] as? String == "partial" && o.body["unanswered_rows"] as? Int == 1, o.json)
    expect(texts(o) == ["one", "", "three"] && told == [false, true, false], o.json)
    expect((o.body["unanswered_reads"] as? [String])?.first == "row 2 of 3: AXChildren of AXCell, AXError -25202", o.json)
    e.driver.silence(row, reads: 0)
    let next = e.engine.run(.read(room: roomTitle, window: windowID, after: o.body["marker"] as? String, limit: 5))
    expect(next.body["status"] as? String == "ok" && next.body["marker_found"] as? Bool == true && texts(next) == ["two", "three"], next.json)
}

test("read: only the row that did not answer is read again, out of the list as it stands then") {
    let e = makeEnv(messages: ["one", "two", "three", "four"])
    handshake(e)
    var firstReads = 0
    (e.room.table.children[0] as! FakeNode).onChildren = { firstReads += 1 }
    let old = e.room.table.children[2] as! FakeNode
    e.driver.silence(old, reads: 99)            // the app drew the row anew: the old element stays dead
    e.clock.onSleep = {
        e.clock.onSleep = nil
        e.room.table.children[2] = FakeNode("AXRow", children: [FakeNode("AXCell", children: [FakeNode("AXTextArea", value: "three")])])
    }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .ok && o.body["status"] as? String == "ok" && texts(o) == ["one", "two", "three", "four"], o.json)
    expect(firstReads == 2 && (o.body["unanswered_reads"] as? [String])?.count == 1, "\(firstReads) \(o.json)")
}

test("read: a row under a date line, silent or not, drawn anew while it does not answer, is read out of the new list") {
    let e = makeEnv(messages: ["one", "two"])
    handshake(e)
    let date = FakeNode("AXRow", children: [FakeNode("AXCell")])
    e.room.table.children.insert(date, at: 0)
    for silentDate in [false, true] {
        if silentDate { e.driver.silence(date, reads: 99) }
        let old = e.room.table.children[1] as! FakeNode
        e.driver.silence(old, reads: 99)
        e.clock.onSleep = {
            guard old.silent < 99 else { return }
            e.clock.onSleep = nil
            e.room.table.children[1] = FakeNode("AXRow", children: [FakeNode("AXCell", children: [FakeNode("AXTextArea", value: "one")])])
        }
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
        expect(o.body["status"] as? String == (silentDate ? "partial" : "ok") && texts(o) == (silentDate ? ["", "one", "two"] : ["one", "two"]), o.json)
    }
}

test("read: a silent first row leaves no marker, which would find its place in any later list") {
    let e = makeEnv(messages: ["one", "two"])
    handshake(e)
    e.driver.silence(e.room.table.children[0] as! FakeNode, reads: 99)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.body["status"] as? String == "partial" && o.body["marker"] == nil && texts(o) == ["", "two"], o.json)
}

test("read: a message that arrives while a row does not answer moves the rows → none is lost or given twice") {
    let e = makeEnv(messages: ["one", "two", "three", "four"])
    handshake(e)
    e.driver.silence(e.room.table.children[2] as! FakeNode)
    e.clock.onSleep = {
        e.clock.onSleep = nil
        e.room.table.children.removeFirst()
        e.room.append("five")
    }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 9))
    expect(o.body["status"] as? String == "ok" && texts(o) == ["two", "three", "four", "five"], o.json)
}

test("read: rows that do not answer in place after place → every row that does comes back, after a bounded number of reads") {
    let e = makeEnv(messages: (0..<40).map { "m\($0)" })
    handshake(e)
    let dead = [0, 1, 10, 20, 30, 38]
    for i in dead { e.driver.silence(e.room.table.children[i] as! FakeNode, reads: 99) }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 50))
    expect(o.body["status"] as? String == "partial" && o.body["unanswered_rows"] as? Int == dead.count, o.json)
    expect(texts(o) == (0..<40).map { dead.contains($0) ? "" : "m\($0)" }, o.json)
    expect(e.driver.unansweredReads == 3 * (1 + e.config.rereadsPerRow) + 3, "\(e.driver.unansweredReads)")
}

test("read: an unanswered row left out by --limit does not make the page partial") {
    let e = makeEnv(messages: ["a", "b", "c", "d"])
    handshake(e)
    e.driver.silence(e.room.table.children[0] as! FakeNode, reads: 99)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 2))
    expect(o.body["status"] as? String == "ok" && texts(o) == ["c", "d"] && o.body["more"] as? String == "older", o.json)
}

test("read --after: a row that did not answer does not stand for another such row that a marker counted") {
    let e = makeEnv(messages: ["a", "b", "c"])
    handshake(e)
    let rows = e.room.table.children.map { $0 as! FakeNode }
    for r in rows[..<2] { e.driver.silence(r, reads: 99) }
    let first = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 2))
    expect(first.body["status"] as? String == "partial" && first.body["marker"] != nil, first.json)
    e.room.table.children.removeFirst()
    e.room.append("d")
    e.driver.silence(rows[1], reads: 99)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: first.body["marker"] as? String, limit: 5))
    expect(o.body["marker_found"] as? Bool == false && texts(o) == ["", "c", "d"], o.json)
}

test("send: a person who comes while the rows are read → not pressed") {
    let e = makeEnv(messages: ["one", "two"])
    handshake(e)
    e.room.wireWorkingSend()
    (e.room.table.children[1] as! FakeNode).onChildren = {
        e.driver.state = .running(version: "9.9.9 (1)", frontmost: true)
        e.driver.idle = 0
        e.driver.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: true, node: e.room.window)
    }
    let o = send(e, "hi")
    expect(o.body["status"] as? String == "person_active" && e.room.button.pressCount == 0, o.json)
}

test("read without --window: binds the room and reads it, also where its window is another one now") {
    let e = makeEnv(messages: ["one", "two"])
    let o = e.engine.run(.read(room: roomTitle, window: nil, after: nil, limit: 5))
    expect(o.exit == .ok && texts(o) == ["one", "two"] && o.body["window_id"] as? Int == Int(windowID), o.json)
    e.driver.wins[1] = WindowInfo(windowID: 77, title: roomTitle, isFocused: false, node: e.room.window)
    let p = e.engine.run(.read(room: roomTitle, window: nil, after: o.body["marker"] as? String, limit: 5))
    expect(p.exit == .ok && p.body["window_id"] as? Int == 77 && p.body["marker_found"] as? Bool == true, p.json)
    guard case .run(.read(_, let w, _, _), _) = parseArguments(["read", "--room", "R"], env: [:], readFile: noFile) else { return expect(false, "parses") }
    expect(w == nil, "no window given")
}

/// A room whose third row KakaoTalk builds anew, with its texts mixed up, at each question for its parts
/// while it is below the view: it comes into view with the bar at 0.8 or more. The bar starts at 0.5.
func restlessRoom() -> (e: Env, bar: FakeNode, row: FakeNode) {
    let e = makeEnv(messages: ["one", "two", "three", "four"])
    let bar = FakeNode("AXScrollBar"), area = e.room.window.children[0] as! FakeNode
    let row = e.room.table.children[2] as! FakeNode, cell = row.children[0] as! FakeNode
    area.children += [bar]
    area.frame = CGRect(x: 0, y: 0, width: 300, height: 400)
    e.room.table.frame = CGRect(x: 0, y: -500, width: 300, height: 1400)
    bar.onNumber = { row.frame = CGRect(x: 0, y: 900 - 1000 * $0, width: 300, height: 100) }
    _ = bar.setNumberValue(0.5)
    var builds = 0
    let settled = FakeNode("AXTextArea", value: "three")
    cell.onChildren = {
        guard row.frame!.midY >= 400 else { cell.children = [settled]; return }
        builds += 1
        cell.children = [FakeNode("AXTextArea", value: builds % 2 == 0 ? "someone" : "a link")]
    }
    return (e, bar, row)
}

test("read: a row that is built anew while it is read is brought into view, read there, and the list goes back") {
    let (e, bar, _) = restlessRoom()
    let o = e.engine.run(.read(room: roomTitle, window: nil, after: nil, limit: 9))
    expect(o.body["status"] as? String == "ok" && texts(o) == ["one", "two", "three", "four"] && bar.numberValue == 0.5, o.json)
    expect(o.body["unanswered_reads"] as? [String] == ["row 3 of 4: its parts changed while they were read"], o.json)
}

test("read: where older rows come in above while the list is moved, it goes back to the same place from its end") {
    let (e, bar, _) = restlessRoom()
    let move = bar.onNumber!
    bar.onNumber = { move($0); e.room.table.frame!.size.height = 2400 }
    let o = e.engine.run(.read(room: roomTitle, window: nil, after: nil, limit: 9))
    expect(o.body["status"] as? String == "ok" && bar.numberValue == 0.75, "500 points from the end: \(bar.numberValue!)")
}

test("read: a room without any message text, one row of it read again → ok, with no marker, which would fit any later list") {
    let e = makeEnv(messages: ["one"])
    handshake(e)
    let photo = FakeNode("AXRow", children: [FakeNode("AXCell")])
    e.room.table.children = [photo]
    e.driver.silence(photo)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.body["status"] as? String == "ok" && texts(o) == [] && o.body["marker"] == nil, o.json)
}

test("read: a row that gives no parts once, half built, is read again and not left out") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    let cell = (e.room.table.children[1] as! FakeNode).children[0] as! FakeNode
    let whole = cell.children
    cell.children = []
    var asked = 0
    cell.onChildren = { asked += 1; if asked == 2 { cell.children = whole } }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.body["status"] as? String == "ok" && texts(o) == ["one", "two", "three"], o.json)
}

test("read: with a person at the window the list stays, and such a row is told as unanswered, not with mixed-up text") {
    let (e, bar, _) = restlessRoom()
    e.driver.state = .running(version: "9.9.9 (1)", frontmost: true)
    e.driver.idle = 0
    (e.room.table.children[0] as! FakeNode).onChildren = { // the person comes while the rows are read
        e.driver.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: true, node: e.room.window)
    }
    let o = e.engine.run(.read(room: roomTitle, window: nil, after: nil, limit: 9))
    expect(o.body["status"] as? String == "partial" && texts(o) == ["one", "two", "", "four"] && bar.numberValue == 0.5, o.json)
}

test("send: a row that is built anew while it is read is brought into view before the press") {
    let (e, bar, _) = restlessRoom()
    handshake(e)
    e.room.wireWorkingSend()
    let o = send(e, "hi")
    expect(o.exit == .ok && e.room.button.pressCount == 1 && bar.numberValue == 0.5, o.json)
}

/// A room whose second bubble is cut, above the part of the list that shows until the bar goes to 0.2 or lower.
func cutRoom() -> (e: Env, id: String, bar: FakeNode, button: FakeNode) {
    let e = makeEnv(messages: ["one", "The beginning of a long…", "three"])
    let button = FakeNode("AXButton"), bar = FakeNode("AXScrollBar")
    let cell = (e.room.table.children[1] as! FakeNode).children[0] as! FakeNode
    cell.children += [FakeNode("AXButton", desc: "공유"), button]
    let area = e.room.window.children[0] as! FakeNode
    area.children += [bar]
    e.room.window.frame = CGRect(x: 100, y: 50, width: 300, height: 400)
    area.frame = CGRect(x: 100, y: 100, width: 300, height: 300)
    e.room.table.frame = CGRect(x: 100, y: -1100, width: 300, height: 1500)
    button.frame = CGRect(x: 120, y: -900, width: 250, height: 35)
    bar.numberValue = 1
    bar.onNumber = { button.frame = CGRect(x: 120, y: 300 - 1200 * $0, width: 250, height: 35) }
    let o = e.engine.run(.read(room: roomTitle, window: nil, after: nil, limit: 5))
    let ids = (o.body["messages"] as? [[String: Any]] ?? []).map { $0["cut_id"] as? String }
    expect(ids.count == 3 && ids[0] == nil && ids[1] != nil && ids[2] == nil, o.json)
    return (e, ids.compactMap { $0 }.first ?? "", bar, button)
}

test("full: the button is brought into view and told by its place in the window; a wrong id leaves the list where it was") {
    let (e, id, bar, button) = cutRoom()
    e.driver.silence(e.room.table.children[1] as! FakeNode)
    let o = e.engine.run(.fullFind(room: roomTitle, cut: id))
    let b = o.body["button"] as? [String: Any]
    expect(o.exit == .ok && (100...400).contains(button.frame!.midY) && o.body["from_end"] as? Double == 0, o.json)
    func at(_ k: String) -> Double { (b?[k] as? CGFloat).map(Double.init) ?? .nan }
    expect(o.body["begins"] as? String == "The beginning of a long", o.json)
    expect(at("x") == 20 && abs(at("y") + 50 - Double(button.frame!.minY)) < 0.01, o.json)
    expect(o.body["known"] as? [Int] == [1, Int(windowID)] && button.pressCount == 0, o.json)
    e.driver.silence(e.room.table.children[1] as! FakeNode, reads: 99)
    let s = e.engine.run(.fullFind(room: roomTitle, cut: id))
    expect(s.exit == .handshakeAgain && s.body["reason"] as? String == "element_unanswered", s.json)
    e.driver.silence(e.room.table.children[1] as! FakeNode, reads: 0)
    bar.numberValue = 0.7
    let p = e.engine.run(.fullFind(room: roomTitle, cut: "none"))
    expect(p.exit == .unavailable && p.body["status"] as? String == "full_view_missing" && abs(bar.numberValue! - 0.7) < 1e-9, p.json)
}

test("full: the text comes from the new window that begins as the bubble does, which is closed, and the list goes back") {
    let (e, _, bar, _) = cutRoom()
    bar.numberValue = 0.1
    let known: [UInt32] = [1, windowID]
    func viewer(_ n: UInt32, _ text: String) -> (WindowInfo, FakeNode) {
        let close = FakeNode("AXButton"); close.subrole = "AXCloseButton"
        return (WindowInfo(windowID: n, title: "v", isFocused: false, node: FakeNode("AXWindow", children: [close, FakeNode("AXTextArea", value: text)])), close)
    }
    let (other, otherClose) = viewer(9, "something else") // a room that holds the same message
    (other.node as! FakeNode).children += [FakeNode("AXTable", children: [FakeNode("AXTextArea", value: "The beginning of a long…")])]
    let (whole, close) = viewer(10, "The beginning of a long story, to its end")
    e.clock.onSleep = { e.clock.onSleep = nil; e.driver.wins += [other, whole] }
    let o = e.engine.run(.fullTake(room: roomTitle, begins: "The beginning of a long", known: known, fromEnd: 0, wait: 5))
    expect(o.exit == .ok && o.body["text"] as? String == "The beginning of a long story, to its end" && o.body["viewer_closed"] as? Bool == true, o.json)
    expect(close.pressCount == 1 && otherClose.pressCount == 0 && bar.numberValue == 1, "only its own window is closed")
    e.driver.wins.removeLast()
    let p = e.engine.run(.fullTake(room: roomTitle, begins: "The beginning of a long", known: known, fromEnd: 0, wait: 5))
    expect(p.exit == .unavailable && p.body["status"] as? String == "full_view_not_shown" && p.body["new_windows"] as? [Int] == [9], p.json)
}

test("read: rows go unanswered as the lock falls → screen_locked") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    e.driver.silence(e.room.table.children[1] as! FakeNode, reads: 99)
    e.clock.onSleep = { e.driver.state = .screenLocked }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .unavailable && o.body["status"] as? String == "screen_locked", o.json)
}

test("read: an app that stops answering while the rows' roles are asked for ends each walk at the first one") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    for r in e.room.table.children { e.driver.silenceRole(r as! FakeNode, reads: 99) }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered", o.json)
    expect(e.driver.unansweredReads == 2, "one per walk: \(e.driver.unansweredReads)")
}

test("AX errors: an attribute that is absent is an answer; a timeout, a failure or a dead element is none") {
    expect([-25204, -25202, -25211, -25200, -25208].allSatisfy(leavesUnanswered), "no answer")
    expect([0, -25205, -25212].allSatisfy { !leavesUnanswered($0) }, "ordinary")
}

test("send: a look at the list that outlasts the timeout and began before the bubble came is not the last") {
    let e = makeEnv(messages: ["one", "two"])
    handshake(e)
    e.room.button.onPress = {
        e.room.input.stringValue = ""
        (e.room.table.children[0] as! FakeNode).onChildren = {
            e.clock.t += e.config.confirmTimeout + 1
            if e.room.table.children.count == 2 { e.room.append("hi") }
        }
        return true
    }
    let o = send(e, "hi")
    expect(o.exit == .ok && o.body["status"] as? String == "sent", o.json)
}

test("send: a list that stops answering after a row did not → not pressed") {
    let e = makeEnv(messages: ["one", "two", "three"])
    handshake(e)
    e.room.wireWorkingSend()
    let row = e.room.table.children[1] as! FakeNode
    e.driver.silence(row)
    row.onChildren = { row.onChildren = nil; e.driver.silence(e.room.table, reads: 99) }
    let o = send(e, "hi")
    expect(o.exit == .handshakeAgain && e.room.button.pressCount == 0, o.json)
}

test("send: rows that do not answer → not pressed before, unconfirmed after") {
    let e = makeEnv(messages: ["ok", "two"])
    handshake(e)
    e.driver.silence(e.room.table.children[0] as! FakeNode, reads: 99)
    let o = send(e, "ok")
    expect(o.exit == .handshakeAgain && e.room.button.pressCount == 0, o.json)
    expect(e.store.load(roomTitle)?.draftText == "ok" && o.body["draft_recorded"] as? Bool == true, "the draft left in the box is recorded, and said: \(o.json)")
    e.driver.silence(e.room.table.children[0] as! FakeNode, reads: 0)
    e.room.wireWorkingSend()
    let working = e.room.button.onPress!
    e.room.button.onPress = { _ = working(); e.driver.silence(e.room.table, reads: 99); return true }
    let p = send(e, "ok")
    expect(p.exit == .sendUnconfirmed && e.room.button.pressCount == 1, p.json)
}

test("read: unread counter prefixed to the time label stays out of the text and the marker") {
    let e = makeEnv(messages: [])
    e.room.append("hello", labels: ["1\n오후 10:25", "someone"])
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5)).body["marker"] as? String ?? ""
    expect(m.hasSuffix(".\(22 * 60 + 25)"), "marker carries 22:25: \(m)")
    e.room.labelNodes(row: 0)[0].stringValue = "오후 10:25"
    e.room.append("reply", labels: ["오후 10:26", "someone"])
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 5))
    let texts = (o.body["messages"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }
    expect(o.body["marker_found"] as? Bool == true && texts == ["reply"], o.json)
    expect(isVolatileLabel("1\n오후 10:25") && isVolatileLabel("10:25") && !isVolatileLabel("meet at 10:25"), "label patterns")
}

test("read: the list jumped back in history → list_jumped, not presented as new") {
    let e = makeEnv(messages: [])
    for (t, time) in [("x", "오후 1:40"), ("y", "오후 1:46"), ("z", "오후 10:25")] { e.room.append(t, labels: [time]) }
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5)).body["marker"] as? String ?? ""
    e.room.table.children.removeAll()
    for (t, time) in [("old1", "오전 11:09"), ("old2", "오후 1:39")] { e.room.append(t, labels: [time]) }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 5))
    expect(o.body["marker_found"] as? Bool == false && o.body["list_jumped"] as? Bool == true, o.json)
    expect(minutesOfDay(["오전 12:05"]) == 5 && minutesOfDay(["11:30 PM"]) == 23 * 60 + 30, "12-hour clock")
    expect(listJumpedBack(from: "v2.1.0.a.\(23 * 60 + 50)", to: [Message(texts: ["n", "오전 12:10"])]) == false, "a day change is not a jump")
}

test("send: interval survives a new handshake") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    expect(send(e, "one").exit == .ok, "first")
    handshake(e)
    _ = send(e, "two")
    expect(e.clock.slept.first == 20, "waited full interval after re-handshake, slept \(e.clock.slept)")
}

// MARK: clear

test("clear: only the recorded draft is removed") {
    let e = makeEnv()
    handshake(e)
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "cleared", "cleared")
    expect(e.room.input.stringValue == "", "empty")
    e.room.input.stringValue = "a person's text"
    let o = e.engine.run(.clear(room: roomTitle, window: windowID))
    expect(o.exit == .inputBusy && e.room.input.stringValue == "a person's text", o.json)
    e.room.input.stringValue = ""
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "nothing_to_clear", "nothing")
}

test("clear and draft: a box that does not answer is not taken for an empty one; the draft in it stays recorded") {
    let e = makeEnv()
    handshake(e)
    func recorded() -> String? { e.store.load(roomTitle)?.draftText }
    func unanswered(_ o: Outcome) -> Bool { o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered" }
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))

    e.driver.silenceValue(e.room.input)
    let first = e.engine.run(.clear(room: roomTitle, window: windowID))
    expect(unanswered(first) && recorded() == "mine" && e.room.input.stringValue == "mine", first.json)

    // The set does not land either, and the read-back gets no answer.
    e.room.input.onSet = { n, _ in e.driver.silenceValue(n); return false }
    let back = e.engine.run(.clear(room: roomTitle, window: windowID))
    expect(unanswered(back) && recorded() == "mine" && e.room.input.stringValue == "mine", back.json)
    e.room.input.onSet = nil
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "cleared", "still its own")

    // The text lands in the box, and the read-back gets no answer.
    e.room.input.onSet = { n, t in n.stringValue = t; e.driver.silenceValue(n); return true }
    let placed = e.engine.run(.draft(room: roomTitle, window: windowID, text: "next"))
    expect(unanswered(placed) && recorded() == "next", placed.json)
    e.room.input.onSet = nil
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "cleared", "its own")
}

test("draft: a mismatch whose removal cannot be read back leaves what was there recorded") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in
        if t.isEmpty { e.driver.silenceValue(n); return false }
        n.stringValue = String(t.prefix(3)); return true
    }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(o.exit == .handshakeAgain && e.store.load(roomTitle)?.draftText == "abc", o.json)
}

test("draft and send: text in a box that does not answer is neither overwritten nor pressed over") {
    let e = makeEnv()
    handshake(e)
    e.room.input.stringValue = "a person's text"
    for act in [{ e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine")) }, { send(e, "mine") }, { send(e, nil) }] {
        e.driver.silenceValue(e.room.input)
        let o = act()
        expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered", o.json)
        expect(o.body["draft_recorded"] as? Bool == false, o.json)
        expect(e.room.input.stringValue == "a person's text" && e.room.input.setCount == 0 && e.room.button.pressCount == 0, "untouched")
    }
}

test("send: a box that does not answer after the press is no empty box → unconfirmed, the draft stays recorded") {
    let e = makeEnv()
    handshake(e)
    e.room.button.onPress = { e.room.append("mine"); e.driver.silenceValue(e.room.input, reads: 99); return true }
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && o.body["input_cleared"] as? Bool == false, o.json)
    expect(e.store.load(roomTitle)?.draftText == "mine", "recorded")
}

test("send: a person edits the box while the rows before the press are read → not pressed") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    (e.room.table.children[1] as! FakeNode).onChildren = { [unowned room = e.room] in room.input.stringValue = "mine, half edited" }
    let o = send(e, "mine")
    expect(o.exit == .inputBusy && o.body["status"] as? String == "input_changed" && e.room.button.pressCount == 0, o.json)
    expect(e.room.input.stringValue == "mine, half edited", "left as it is")
}

test("send: an empty box in one look and a bubble in another do not confirm it together") {
    let e = makeEnv()
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        room.input.stringValue = ""
        e.clock.onSleep = { room.input.stringValue = "mine"; room.append("mine") }   // the text comes back; another's bubble arrives
        return true
    }
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && o.body["input_cleared"] as? Bool == false, o.json)
    expect(e.store.load(roomTitle)?.draftText == "mine", "the draft is back in the box")
}

test("send: a button that does not answer is not taken for a disabled one → exit 4, the draft stays") {
    let e = makeEnv()
    handshake(e)
    (e.room.table.children[0] as! FakeNode).onChildren = { e.driver.silenceEnabled(e.room.button, reads: 99) }
    let o = send(e, "mine")
    expect(o.exit == .handshakeAgain && o.body["draft_recorded"] as? Bool == true && e.room.button.pressCount == 0, o.json)
    expect(e.room.input.stringValue == "mine", "left in the box")
}

test("send: a draft that comes back into the box while the rows are read is not a sent one") {
    let e = makeEnv()
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        room.input.stringValue = ""
        room.append("mine")                    // another's bubble
        (room.table.children[0] as! FakeNode).onChildren = { room.input.stringValue = "mine" }
        return true
    }
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && e.store.load(roomTitle)?.draftText == "mine", o.json)
}

test("draft: text that the app did not take and that is not read back is not recorded as this tool's own") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, _ in e.driver.silenceValue(n); return false }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    expect(o.exit == .handshakeAgain && o.body["draft_recorded"] as? Bool == false, o.json)
    e.room.input.onSet = nil
    e.room.input.stringValue = "mine"          // a person types the same
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "not_own_text", "left alone")
    e.room.input.stringValue = ""
    e.room.input.onSet = { n, t in n.stringValue = t; return false }
    expect(e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine")).exit == .ok
           && e.store.load(roomTitle)?.draftText == "mine", "read back: recorded all the same")
}

test("draft: other text in the box after a set that the app did not take is a person's → left alone, not recorded") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, _ in n.stringValue = "a person's text"; return false }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    expect(o.exit == .inputBusy && o.body["status"] as? String == "input_changed" && e.room.input.setCount == 1, o.json)
    expect(e.room.input.stringValue == "a person's text" && e.store.load(roomTitle)?.draftText == nil, "untouched")
}

test("send: the title changes or the Mac locks while the rows before the press are read → not pressed") {
    for lock in [false, true] {
        let e = makeEnv()
        handshake(e)
        (e.room.table.children[1] as! FakeNode).onChildren = { [unowned room = e.room, unowned driver = e.driver] in
            if lock { driver.state = .screenLocked } else { room.window.title = "Another room" }
        }
        let o = send(e, "mine")
        expect(o.body[lock ? "status" : "reason"] as? String == (lock ? "screen_locked" : "title_mismatch")
               && e.room.button.pressCount == 0, o.json)
    }
}

test("send: a box seen empty after the press ends the draft's record, also where the bubble is not seen") {
    let e = makeEnv()
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in room.input.stringValue = ""; return true }
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && o.body["input_cleared"] as? Bool == true, o.json)
    e.room.input.stringValue = "mine"          // a person types the same
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "not_own_text", "a person's")
}

test("draft: an earlier draft's record does not outlive the empty box it is placed into") {
    let e = makeEnv()
    handshake(e)
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "first"))
    e.room.input.stringValue = ""              // a person sent it
    e.room.input.onSet = { n, _ in e.driver.silenceValue(n); return false }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "next"))
    expect(o.exit == .handshakeAgain && o.body["draft_recorded"] as? Bool == false, o.json)
}

test("clear: a removal that is not read back leaves the record, whatever the app says of it") {
    for took in [false, true] {
        let e = makeEnv()
        handshake(e)
        _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
        e.room.input.onSet = { n, _ in e.driver.silenceValue(n); return took }
        let o = e.engine.run(.clear(room: roomTitle, window: windowID))
        expect(o.exit == .handshakeAgain && o.body["draft_recorded"] as? Bool == true, o.json)
        e.room.input.onSet = nil
        expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "cleared", "still its own")
    }
}

test("send: a draft that leaves the box before the press → unconfirmed, not pressed, and its record ends") {
    let e = makeEnv()
    handshake(e)
    (e.room.table.children[1] as! FakeNode).onChildren = { [unowned room = e.room] in room.input.stringValue = "" }   // a person sends it
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && o.body["press_reported"] as? Bool == false && o.body["text_appeared"] == nil && e.room.button.pressCount == 0, o.json)
    expect(e.store.load(roomTitle)?.draftText == nil, "gone from the box")
    e.room.input.stringValue = "mine"
    e.room.table.children.forEach { ($0 as! FakeNode).onChildren = nil }
    e.clock.t += 60
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "not_own_text", "a person's")
}

test("send without text: an empty box ends the record of a draft that was in it") {
    let e = makeEnv()
    handshake(e)
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    e.room.input.stringValue = ""
    let o = send(e, nil)
    expect(o.exit == .sendUnconfirmed && o.body["press_reported"] as? Bool == false, "a person may have sent it: \(o.json)")
    expect(e.store.load(roomTitle)?.draftText == nil && send(e, nil).body["status"] as? String == "no_draft", "ended")
}

test("elements: a window that stops answering ends each of two searches at the first read") {
    let e = makeEnv()
    for c in e.room.window.children { e.driver.silence(c as! FakeNode, reads: 99) }
    _ = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(e.driver.unansweredReads == 2, "\(e.driver.unansweredReads)")
}

test("send: a newer draft's record is not dropped, and a record that cannot be written does not hide the press") {
    for fails in [false, true] {
        let e = makeEnv()
        handshake(e)
        let file = e.store.path(roomTitle)
        e.room.button.onPress = { [unowned room = e.room] in
            room.input.stringValue = ""
            if fails {
                try? FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: (file as NSString).deletingLastPathComponent)
            } else {
                var s = e.store.load(roomTitle)!
                s.draftText = "newer"
                try? e.store.save(s)
            }
            return true
        }
        let o = send(e, "mine")
        try? FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: (file as NSString).deletingLastPathComponent)
        expect(o.exit == .sendUnconfirmed, o.json)
        if !fails { expect(e.store.load(roomTitle)?.draftText == "newer", "kept") }
    }
}

test("shot: an element that does not answer does not stop a capture; an input box whose kind is not told is not missing") {
    let e = makeEnv()
    handshake(e)
    let out = (NSTemporaryDirectory() as NSString).appendingPathComponent("kakao-\(UUID().uuidString).png")
    e.driver.silence(e.room.window.children[1] as! FakeNode, reads: 99)
    let o = e.engine.run(.shot(room: roomTitle, window: windowID, out: out))
    expect(o.exit == .ok && e.driver.unansweredReads == 0, "asks none of them: \(o.json)")
    e.driver.silence(e.room.window.children[1] as! FakeNode, reads: 0)
    e.driver.silenceSettable(e.room.input, reads: 2)
    let h = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(h.exit == .handshakeAgain && h.body["reason"] as? String == "element_unanswered", h.json)
}

test("read and handshake: a part of the window that does not answer is not taken for one without a list or a box") {
    let e = makeEnv()
    handshake(e)
    let areas = e.room.window.children.map { $0 as! FakeNode }
    let other = FakeRoom(messages: ["elsewhere"])
    e.room.window.children = areas + [other.table]
    e.driver.silence(areas[0], reads: 2)       // the room's own list, beside another one
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered" && o.body["messages"] == nil, o.json)
    e.room.window.children = areas
    e.driver.silence(areas[1])                 // the input box's part, for a moment
    expect(e.engine.run(.handshake(room: roomTitle, hints: Hints())).exit == .ok, "answers in the second search")
    e.driver.silence(areas[1], reads: 2)
    let h = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(h.exit == .handshakeAgain && h.body["reason"] as? String == "element_unanswered", h.json)
}

test("send: a title that does not answer once the draft is placed is not a changed one") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in n.stringValue = t; e.driver.silenceTitle(e.room.window, reads: 2); return true }
    let o = send(e, "mine")
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered"
           && o.body["draft_recorded"] as? Bool == true && e.room.button.pressCount == 0, o.json)
}

test("an app that stops answering altogether → element_unanswered, with the draft it leaves; no other title is claimed") {
    let e = makeEnv()
    handshake(e)
    (e.room.table.children[0] as! FakeNode).onChildren = {
        e.driver.silence(e.room.table, reads: 99)
        e.driver.silence(e.room.table.children.first as? FakeNode ?? e.room.button, reads: 99)
        e.driver.silenceTitle(e.room.window, reads: 99)
    }
    let o = send(e, "mine")
    expect(o.exit == .handshakeAgain && o.body["reason"] as? String == "element_unanswered"
           && o.body["draft_recorded"] as? Bool == true && e.room.button.pressCount == 0, o.json)
}

/// Runs `act` on another thread while the room's lock is held, `meanwhile` once it waits there, and
/// gives its outcome after the lock is let go.
func whileLocked(_ e: Env, _ act: @escaping () -> Outcome, meanwhile: () throws -> Void) rethrows -> Outcome? {
    let held = DispatchSemaphore(value: 0), go = DispatchSemaphore(value: 0), ended = DispatchSemaphore(value: 0)
    Thread.detachNewThread {
        try? e.store.withLock(roomTitle) {
            held.signal()
            _ = go.wait(timeout: .now() + 5)
        }
    }
    held.wait()
    var o: Outcome?
    Thread.detachNewThread {
        o = act()
        ended.signal()
    }
    Thread.sleep(forTimeInterval: 0.3)
    try meanwhile()
    go.signal()
    ended.wait()
    return o
}

test("draft: text that a person puts in the box while the room's lock is held is not overwritten") {
    let e = makeEnv()
    handshake(e)
    let o = whileLocked(e, { e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine")) }) {
        e.room.input.stringValue = "a person's text"
    }
    expect(o?.body["status"] as? String == "input_busy" && e.room.input.stringValue == "a person's text", o?.json ?? "none")
}

test("clear: a draft placed while clear waits for the room's lock keeps its record or goes with it") {
    let e = makeEnv()
    handshake(e)
    let o = try whileLocked(e, { e.engine.run(.clear(room: roomTitle, window: windowID)) }) {
        e.room.input.stringValue = "mine"
        var s = e.store.load(roomTitle)!
        s.draftText = "mine"
        try e.store.save(s)
    }
    expect(o?.body["status"] as? String == "cleared" && e.room.input.stringValue == "", o?.json ?? "none")
}

test("send without text: a draft placed while its first look waits for the room's lock is sent, not disowned") {
    let e = makeEnv()
    handshake(e)
    var s = e.store.load(roomTitle)!
    s.lastSendAt = e.clock.now()
    try e.store.save(s)
    let o = try whileLocked(e, { send(e, nil) }) {
        e.room.input.stringValue = "mine"
        s.draftText = "mine"
        try e.store.save(s)
    }
    expect(o?.exit != .draftChanged && e.room.button.pressCount == 1, o?.json ?? "none")
}

test("elements: one that a command does not need stops it no more than before") {
    let e = makeEnv(messages: ["a"])
    handshake(e)
    e.driver.silenceSettable(e.room.input, reads: 99)
    e.driver.silenceTitle(e.room.button, reads: 99)
    let r = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(r.exit == .ok && e.driver.unansweredReads == 0, r.json)
    e.driver.silenceSettable(e.room.input, reads: 0)
    e.driver.silenceTitle(e.room.button, reads: 99)
    let d = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    expect(d.exit == .ok, d.json)
    expect(e.engine.run(.send(room: roomTitle, window: windowID, text: nil, accepted: nil)).exit == .handshakeAgain, "send needs the button")
}

test("read: a title that answers the second time does not cost the rows") {
    let e = makeEnv(messages: ["a"])
    handshake(e)
    (e.room.table.children[0] as! FakeNode).onChildren = { e.driver.silenceTitle(e.room.window) }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.exit == .ok && (o.body["messages"] as? [[String: Any]])?.count == 1, o.json)
}

test("draft: no file is written between a look at the box and the set that rests on it") {
    let e = makeEnv()
    handshake(e)
    var s = e.store.load(roomTitle)!
    s.draftText = "earlier"
    try e.store.save(s)
    var seen: [String?] = []
    e.room.input.onSet = { n, t in
        seen.append(e.store.load(roomTitle)?.draftText)
        n.stringValue = String(t.prefix(3))
        return true
    }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(o.body["status"] as? String == "draft_mismatch" && o.body["input_left"] as? Bool == false, o.json)
    expect(seen == ["earlier", "earlier"], "\(seen)")
    expect(e.store.load(roomTitle)?.draftText == nil, "nothing left in the box")
}

test("draft: altered text whose removal is not read back is recorded as it stood") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in
        if t.isEmpty { e.driver.silenceValue(n) } else { n.stringValue = String(t.prefix(3)) }
        return true
    }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(o.exit == .handshakeAgain && e.store.load(roomTitle)?.draftText == "abc", o.json)
}

test("read: a row whose parts stop answering is asked no further") {
    let e = makeEnv()
    handshake(e)
    let row = e.room.table.children[0] as! FakeNode
    row.children = (0..<5).map { _ in FakeNode("AXGroup") }
    for c in row.children { e.driver.silence(c as! FakeNode, reads: 99) }
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(o.body["status"] as? String == "partial" && texts(o) == ["", "how are you"], o.json)
    expect(e.driver.unansweredReads == 1 + e.config.rereadsPerRow, "one per try: \(e.driver.unansweredReads)")
}

// MARK: read

test("marker: two texts whose hashes end alike are two texts") {
    expect(place(marker(for: rows(["Order 0107700346 confirmed"])), in: rows(["Order 3327143490 confirmed"])) == nil, "another row")
}

test("read: marker returns only newer rows; unknown marker returns all") {
    let e = makeEnv(messages: ["a", "b", "c"])
    handshake(e)
    let first = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30))
    let m = first.body["marker"] as? String ?? ""
    expect((first.body["messages"] as? [[String: Any]])?.count == 3, "all three")
    e.room.append("d")
    e.room.append("e…")
    let next = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    let msgs = next.body["messages"] as? [[String: Any]] ?? []
    expect(msgs.map { $0["text"] as? String ?? "" } == ["d", "e…"], "only new: \(msgs)")
    expect(msgs.last?["truncated"] as? Bool == true, "ellipsis flagged")
    expect(next.body["marker_found"] as? Bool == true, "found")
    let lost = e.engine.run(.read(room: roomTitle, window: windowID, after: "v2.3.0.ffffffffffffffff", limit: 2))
    expect(lost.body["marker_found"] as? Bool == false && texts(lost).count == 5 && lost.body["more"] == nil, "all of them, whatever the limit: \(lost.json)")
}

test("read: without --after, rows beyond --limit are reported as older") {
    let e = makeEnv(messages: ["a", "b", "c", "d"])
    handshake(e)
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 2))
    let texts = (o.body["messages"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }
    expect(texts == ["c", "d"] && o.body["more"] as? String == "older", o.json)
}

test("read: a read counter or time label changing later does not lose the marker") {
    let e = makeEnv(messages: [])
    for t in ["a", "b", "c"] { e.room.append(t, labels: ["1", "오후 3:12"]) }
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    for n in e.room.labelNodes(row: 2) where n.stringValue == "1" { n.stringValue = "" }
    e.room.labelNodes(row: 1)[1].stringValue = "오후 3:13"
    e.room.append("d", labels: ["1"])
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    let msgs = o.body["messages"] as? [[String: Any]] ?? []
    expect(o.body["marker_found"] as? Bool == true && msgs.map { $0["text"] as? String ?? "" } == ["d"], o.json)
    expect(msgs.first?["labels"] as? [String] == ["1"], "labels kept apart from the text")
}

test("read: paging through repeated rows loses none") {
    let e = makeEnv(messages: ["a"])
    handshake(e)
    var m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    let added = ["ㅋㅋ", "ㅋㅋ", "ㅋㅋ", "ㅋㅋ", "ㅋㅋ", "z"]
    for t in added { e.room.append(t) }
    var seen: [String] = []
    for _ in 0..<6 {
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 2))
        seen += (o.body["messages"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }
        m = o.body["marker"] as? String ?? ""
        if o.body["limited"] as? Bool != true { break }
    }
    expect(seen == added, "paged: \(seen)")
}

test("read: more new rows than --limit pages forward without losing any") {
    let e = makeEnv(messages: ["a", "b", "c"])
    handshake(e)
    var m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    for t in ["n1", "n2", "n3", "n4", "n5"] { e.room.append(t) }
    var seen: [String] = []
    for _ in 0..<4 {
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 2))
        seen += (o.body["messages"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }
        m = o.body["marker"] as? String ?? ""
        if o.body["limited"] as? Bool != true { break }
    }
    expect(seen == ["n1", "n2", "n3", "n4", "n5"], "paged: \(seen)")
}

func rows(_ texts: [String]) -> [Message] { texts.map { Message(texts: [$0]) } }

let eight = ["a", "b", "c", "d", "e", "f", "g", "h"]

test("marker: the recorded position while all before it is unchanged, else the one place of its last eight rows") {
    let m = marker(for: rows(["q"] + eight))
    expect(m.hasPrefix("v3.9.") && m.split(separator: "-").count == 8, "end=9, eight row hashes: \(m)")
    expect(place(m, in: rows(["q"] + eight + eight)) == 9, "recorded position, though the rows stand there twice")
    expect(place(m, in: rows(eight + ["n"])) == 8, "q left the loaded rows")
    expect(place(m, in: rows(["o", "p", "q"] + eight)) == 11, "older rows loaded at the top")
    expect(place(m, in: rows(["x"] + eight + ["n"] + eight)) == nil, "two places")
    expect(place(m, in: rows(Array(eight.dropFirst()) + ["n"])) == nil, "seven of them left")
    expect(place(marker(for: rows(["a", "b", "c"])), in: rows(["w", "a", "b", "c"])) == nil, "a marker with fewer than eight rows")
    expect(place(marker(for: []), in: rows(["a", "b"])) == 0, "empty-list marker returns all")
    expect(place("garbage", in: rows(["a"])) == nil, "malformed")
    expect(place("v2.2.\(fnv1a64("a")).\(["a", "b"].map(fnv1a64).joined(separator: "-"))", in: rows(["a", "b"])) == nil, "an older version's marker")
}

test("marker and send: a changed row above equal ones does not settle a place that is not theirs") {
    let ok = { (n: Int) in Array(repeating: "ok", count: n) }
    expect(place(marker(for: rows(["q", "deleted"] + ok(7))), in: rows(["deleted", "deleted"] + ok(7))) == nil, "one new row")
    expect(place(marker(for: rows(["z", "a", "b", "c", "d", "e", "a", "b", "c", "d", "e"])),
                 in: rows(["e", "a", "b", "c", "d", "e", "a", "b", "c", "d", "e"])) == nil, "a group of five again")
    expect(!sentAppeared(before: rows(["a"] + ok(12)), after: rows(["a"] + ok(8) + ["deleted"] + ok(3)), sent: "ok"), "old ones below")
    expect(sentAppeared(before: rows(["a"] + ok(12)), after: rows(["a"] + ok(8) + ["deleted"] + ok(4)), sent: "ok"), "one more below")
    let u = eight
    expect(!sentAppeared(before: rows(u + ["ok"] + u), after: rows(u + ["ok", "deleted"] + u.dropFirst()), sent: "ok"), "the same eight stood above")
}

test("send: a bubble below the newest old rows is seen when the top one leaves a short list, or its double stays") {
    let few = ["a", "b", "c", "d", "e", "f"]
    expect(sentAppeared(before: rows(few), after: rows(few.dropFirst() + ["x"]), sent: "x"), "six rows")
    expect(!sentAppeared(before: rows(few), after: rows(Array(few.dropFirst())), sent: "f"), "none below")
    expect(!sentAppeared(before: rows(few), after: rows(["new", "d", "e", "f", "x"]), sent: "x"), "other rows above them")
    let same = Array(repeating: "ok", count: 5)
    expect(!sentAppeared(before: rows(same), after: rows(["ok", "ok", "ok", "deleted", "ok"]), sent: "ok"), "a change leaves three of five alike")
    let twice = ["p", "q", "r", "x", "p", "q", "r"]
    expect(!sentAppeared(before: rows(twice), after: rows(twice.dropLast() + ["deleted"]), sent: "x"), "a change leaves one of two groups")
    let twin = ["ok", "ok"] + eight
    expect(sentAppeared(before: rows(twin), after: rows(twin.dropFirst() + ["x"]), sent: "x"), "the first row's double")
}

test("elements and rows: an app that stops answering at a value or a label is asked no further") {
    let e = makeEnv()
    handshake(e)
    let row = e.room.table.children[0] as! FakeNode
    row.children = (0..<5).map { _ in FakeNode("AXTextArea", value: "part") }
    for c in row.children { e.driver.silenceValue(c as! FakeNode, reads: 99) }
    _ = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    expect(e.driver.unansweredReads == 1 + e.config.rereadsPerRow, "one value per try: \(e.driver.unansweredReads)")
    let buttons = (0..<5).map { FakeNode("AXButton", title: "b\($0)") }
    e.room.window.children = buttons + e.room.window.children
    for b in buttons { e.driver.silenceTitle(b, reads: 99) }
    let before = e.driver.unansweredReads
    _ = e.engine.run(.handshake(room: roomTitle, hints: Hints()))
    expect(e.driver.unansweredReads - before == 2, "one label per search: \(e.driver.unansweredReads - before)")
}

test("read: loaded rows that do not settle the marker's place all come back, no new one is left out") {
    let cases = [
        (["a", "b", "ok"], ["y", "ok"]), (["a", "b", "ok"], ["ok", "b", "ok"]), (["ok"], ["y", "ok"]),
        (["q", "r", "s", "ok", "ok", "ok"], ["ok", "ok", "x", "ok", "ok", "ok"]),   // the old run has partly left, a new one is whole
        (["a", "b", "ok", "ok", "ok"], ["b", "deleted", "ok", "ok", "ok"]),          // one left, one changed, one arrived
        (["a"] + Array(repeating: "ok", count: 9), ["deleted"] + Array(repeating: "ok", count: 9)),
        (["a", "ok", "ok", "ok"], ["ok", "ok", "ok", "ok", "ok"]),
    ]
    for (start, now) in cases {
        let e = makeEnv(messages: start)
        handshake(e)
        let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
        e.room.table.children.removeAll()
        for t in now { e.room.append(t) }
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 1))
        expect(texts(o) == now && o.body["marker_found"] as? Bool == false && o.body["more"] == nil, "\(start) → \(now): \(o.json)")
        expect(texts(e.engine.run(.read(room: roomTitle, window: windowID, after: o.body["marker"] as? String, limit: 30))).count
               == (Set(now).count == 1 ? now.count : 0), "the new marker stands after them")
    }
}

test("read --limit: a page that ends among repeating rows leaves no later row out") {
    let e = makeEnv(messages: ["ok"])
    handshake(e)
    var m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 1)).body["marker"] as? String
    for t in ["ok", "b", "c", "d"] { e.room.append(t) }
    var seen: [String] = []
    for _ in 0..<6 {
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 1))
        seen += texts(o)
        m = o.body["marker"] as? String
        expect(o.body["more"] as? String != "older", o.json)
        if o.body["more"] == nil { break }
    }
    expect(seen == ["ok", "ok", "ok", "b", "c", "d"], "a repeat, but nothing missing: \(seen)")
}

test("read: rows leaving the top as new ones arrive (only near-screen rows are loaded)") {
    let e = makeEnv(messages: ["y", "z"] + eight)
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    e.room.table.children.removeFirst(2)       // y, z scrolled out of the loaded rows
    e.room.append("i")
    e.room.append("j")
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    expect(o.body["marker_found"] as? Bool == true && texts(o) == ["i", "j"], o.json)
}

func texts(_ o: Outcome) -> [String] {
    (o.body["messages"] as? [[String: Any]] ?? []).map { $0["text"] as? String ?? "" }
}

test("read: rows that only repeat each other cannot place the marker → the loaded rows come back") {
    // One row left the top as an equal one arrived: the loaded rows look as they did.
    for cycle in [["ok"], ["ping", "pong"]] {
        let e = makeEnv(messages: (0..<6).map { cycle[$0 % cycle.count] })
        handshake(e)
        let first = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30))
        let m = first.body["marker"] as? String ?? ""
        e.room.table.children.removeFirst(cycle.count)
        for t in cycle { e.room.append(t) }
        let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
        expect(o.exit == .ok && texts(o).count == 6 && o.body["marker_found"] as? Bool == false, "\(cycle): \(o.json)")
    }
}

test("read: an equal first row and equal last rows do not place the marker where a row between them changed") {
    let e = makeEnv(messages: ["ok", "a", "ok", "ok", "ok"])
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    e.room.table.children.removeFirst(2)       // ok, a left; two equal ones arrived
    e.room.append("ok")
    e.room.append("ok")
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    expect(texts(o).count == 5 && o.body["marker_found"] as? Bool == false, o.json)
}

test("read: a row the others do not repeat places the marker among equal rows") {
    let e = makeEnv(messages: ["a", "ok", "ok", "ok", "ok"])
    handshake(e)
    let m = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 30)).body["marker"] as? String ?? ""
    let still = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    expect(texts(still) == [] && still.body["marker_found"] as? Bool == true, still.json)
    e.room.append("ok")
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: m, limit: 30))
    expect(texts(o) == ["ok"] && o.body["marker_found"] as? Bool == true, o.json)
}

test("send: marker lost after the press and an identical bubble already there → not confirmed") {
    let e = makeEnv(messages: ["a", "ok"])
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        room.input.stringValue = ""
        room.table.children.removeFirst()     // the list shifts; nothing new arrives
        return true
    }
    let o = send(e, "ok")
    expect(o.exit == .sendUnconfirmed && o.body["text_appeared"] as? Bool == false, o.json)
}

test("send: an earlier row changes and equal bubbles are already there → not confirmed; a new one below them → confirmed") {
    for arrives in [false, true] {
        let e = makeEnv(messages: ["a", "picture", "b", "c", "d", "e", "ok", "ok", "ok", "ok"])
        handshake(e)
        e.room.button.onPress = { [unowned room = e.room] in
            room.input.stringValue = ""
            (((room.table.children[1] as! FakeNode).children[0] as! FakeNode).children[0] as! FakeNode).stringValue = "deleted"
            if arrives { room.append("ok") }
            return true
        }
        let o = send(e, "ok")
        expect(o.exit == (arrives ? .ok : .sendUnconfirmed) && o.body["text_appeared"] as? Bool == arrives, o.json)
    }
}

test("send: an older row with the same text, loaded at the top after the press, is not the sent one") {
    let e = makeEnv(messages: ["a", "b"])
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        room.input.stringValue = ""
        room.append("ok")
        room.table.children.insert(room.table.children.removeLast(), at: 0)
        return true
    }
    let o = send(e, "ok")
    expect(o.exit == .sendUnconfirmed && o.body["text_appeared"] as? Bool == false, o.json)
}

test("send: a row changes and the first row equals the last one, which shows the text → not confirmed") {
    let e = makeEnv(messages: ["ok", "picture", "c", "ok"])
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        room.input.stringValue = ""
        (((room.table.children[1] as! FakeNode).children[0] as! FakeNode).children[0] as! FakeNode).stringValue = "deleted"
        return true
    }
    expect(send(e, "ok").exit == .sendUnconfirmed, "an old bubble")
}

test("send: equal bubbles alone in the room → one more of them confirms it") {
    let e = makeEnv(messages: ["ok", "ok", "ok"])
    handshake(e)
    e.room.wireWorkingSend()
    expect(send(e, "ok").exit == .ok, "sent")
}

test("send: a counter change on the last bubble does not hide a real send") {
    let e = makeEnv(messages: [])
    e.room.append("ok", labels: ["1"])
    handshake(e)
    e.room.button.onPress = { [unowned room = e.room] in
        for n in room.labelNodes(row: 0) { n.stringValue = "" }
        room.append(room.input.stringValue ?? "", labels: ["1"])
        room.input.stringValue = ""
        return true
    }
    expect(send(e, "ok").exit == .ok, "sent")
}

test("handshake: a later handshake without hints keeps the stored ones") {
    let e = makeEnv()
    e.room.button.title = "Submit"
    handshake(e, hints: Hints(sendLabels: ["Submit"]))
    let o = handshake(e)
    expect(e.store.load(roomTitle)?.hints.sendLabels == ["Submit"], o.json)
}

test("handshake: a long history before the input box does not hide it") {
    let e = makeEnv(messages: (0..<5000).map { "m\($0)" })
    handshake(e)
}

test("presence: unknown idle time while that window has focus → person_active") {
    let e = makeEnv()
    handshake(e)
    e.driver.state = .running(version: "9.9.9 (1)", frontmost: true)
    e.driver.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: true, node: e.room.window)
    e.driver.idle = nil
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "x"))
    expect(o.body["status"] as? String == "person_active" && e.room.input.setCount == 0, o.json)
}

test("draft: a mismatched result is removed as this tool's own") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in n.stringValue = t.isEmpty ? "" : String(t.prefix(3)); return true }
    let o = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(o.exit == .notVerified && o.body["input_left"] as? Bool == false, o.json)
    expect(e.room.input.stringValue == "", "own result removed")
    e.room.input.onSet = { n, t in if !t.isEmpty { n.stringValue = String(t.prefix(3)) }; return true }
    let stuck = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(stuck.body["input_left"] as? Bool == true, stuck.json)
    expect(e.store.load(roomTitle)?.draftText == "abc", "what stays of it is recorded as own")
    _ = { e.room.input.onSet = nil; return e.engine.run(.clear(room: roomTitle, window: windowID)) }()
    e.room.input.onSet = { n, t in n.stringValue = t.isEmpty ? "a person's text" : String(t.prefix(3)); return true }
    let other = e.engine.run(.draft(room: roomTitle, window: windowID, text: "abcdef"))
    expect(other.body["input_left"] as? Bool == true && e.store.load(roomTitle)?.draftText == nil, "other text left there is not: \(other.json)")
}

test("draft and clear compare the same way; text files lose one final newline") {
    let e = makeEnv()
    handshake(e)
    e.room.input.onSet = { n, t in n.stringValue = t.trimmingCharacters(in: .whitespaces); return true }
    expect(e.engine.run(.draft(room: roomTitle, window: windowID, text: "abc  ")).exit == .ok, "drafted")
    e.room.input.onSet = nil
    expect(e.engine.run(.clear(room: roomTitle, window: windowID)).body["status"] as? String == "cleared", "own draft cleared")
    guard case .run(.send(_, _, let t, _), _) = parseArguments(
        ["send", "--room", "R", "--window", "1", "--text-file", "f"], env: [:], readFile: { _ in "two\nlines\n" })
    else { return expect(false, "parse") }
    expect(t == "two\nlines", "one final newline stripped: \(String(describing: t))")
}

test("args: --help as a --text value is text, not help") {
    guard case .run(.send(_, _, let t, _), _) = parseArguments(
        ["send", "--room", "R", "--window", "1", "--text", "--help"], env: [:], readFile: noFile)
    else { return expect(false, "parsed as help") }
    expect(t == "--help", "text kept")
}

test("json: output is one object with ok/status/exit/command") {
    let e = makeEnv()
    let o = e.engine.run(.read(room: roomTitle, window: windowID, after: nil, limit: 5))
    let obj = try JSONSerialization.jsonObject(with: Data(o.json.utf8)) as? [String: Any] ?? [:]
    expect(obj["ok"] as? Bool == false && obj["status"] as? String == "handshake_again", o.json)
    expect(obj["exit"] as? Int == 4 && obj["command"] as? String == "read", "fields")
}

/// A main window whose chat list scrolls: row i sits at y = 100 + 60*i - offset, the area shows y 100..400.
@discardableResult
func makeChatList(_ titles: [String], into e: Env, header: String = "채팅", badge: String? = nil, minimized: Bool = false,
                  keep: [WindowInfo] = []) -> (bar: FakeNode, rows: [FakeNode]) {
    let table = FakeNode("AXTable")
    let bar = FakeNode("AXScrollBar")
    let area = FakeNode("AXScrollArea", children: [table, bar])
    area.frame = CGRect(x: 0, y: 100, width: 300, height: 300)
    var rows: [FakeNode] = []
    for t in titles {
        let r = FakeNode("AXRow", children: [FakeNode("AXCell", children: [
            FakeNode("AXButton", title: "프로필"), FakeNode("AXStaticText", value: t), FakeNode("AXStaticText", value: "preview")])])
        rows.append(r)
        table.children.append(r)
    }
    func layout(_ v: Double) {
        let travel = max(Double(rows.count) * 60 - 300, 0)
        for (i, r) in rows.enumerated() { r.frame = CGRect(x: 0, y: 100 + 60 * Double(i) - v * travel, width: 300, height: 60) }
    }
    layout(0)
    bar.onNumber = layout
    let texts = [badge, header].compactMap { $0 }.map { FakeNode("AXStaticText", value: $0) }
    let main = FakeNode("AXWindow", title: "카카오톡", children: texts + [area])
    main.frame = CGRect(x: 0, y: 0, width: 300, height: 500)
    e.driver.wins = keep + [WindowInfo(windowID: 7, title: "카카오톡", isFocused: false, isMinimized: minimized, node: main)]
    return (bar, rows)
}

test("locate: exact title row scrolled into view; returns the main window query, no coordinate; nothing pressed") {
    let e = makeEnv()
    let titles = (0..<20).map { "room \($0)" } + [roomTitle] + ["after"]
    let (bar, rows) = makeChatList(titles, into: e)
    let o = e.engine.run(.locate(room: roomTitle))
    expect(o.exit == .ok && o.body["status"] as? String == "located", o.json)
    expect(bar.numberValue ?? 0 > 0, "scrolled")
    expect(rows.allSatisfy { $0.pressCount == 0 }, "nothing pressed")
    let q = o.body["query"] as? [String: Any]
    expect(q?["window_id"] as? Int == 7 && q?["text"] as? String == roomTitle && q?["exact"] as? Bool == true, "query names the main window")
    expect(o.body["screenshot_point"] == nil && o.body["point"] == nil, "no coordinate returned")
    let r = rows[20].frame!
    expect(r.midY >= 100 && r.midY <= 400, "inside the list: \(r.midY)")
}

test("locate: converges on a long list") {
    let e = makeEnv()
    var titles = (0..<600).map { "room \($0)" }
    titles[431] = roomTitle
    let (_, rows) = makeChatList(titles, into: e)
    let o = e.engine.run(.locate(room: roomTitle))
    expect(o.body["status"] as? String == "located", o.json)
    let r = rows[431].frame!
    expect(r.midY >= 100 && r.midY <= 400, "inside the list: \(r.midY)")
}

test("locate: room already open → already_open; absent or duplicated row → exit 10") {
    let e = makeEnv()
    let o = e.engine.run(.locate(room: roomTitle))
    expect(o.body["status"] as? String == "already_open" && o.body["window_id"] as? Int == Int(windowID), o.json)
    let f = makeEnv()
    makeChatList(["a", "b"], into: f)
    expect(f.engine.run(.locate(room: roomTitle)).exit == .roomNotUnique, "absent")
    let g = makeEnv()
    makeChatList([roomTitle, roomTitle], into: g)
    let og = g.engine.run(.locate(room: roomTitle))
    expect(og.exit == .roomNotUnique && og.body["reason"] != nil, og.json)
}

test("locate: minimized, off-screen main window and another tab each refuse with their own status") {
    let a = makeEnv()
    makeChatList([roomTitle], into: a, minimized: true)
    expect(a.engine.run(.locate(room: roomTitle)).body["status"] as? String == "main_window_minimized", "minimized")
    let b = makeEnv()
    makeChatList([roomTitle], into: b)
    b.driver.onScreen = false
    expect(b.engine.run(.locate(room: roomTitle)).body["status"] as? String == "main_window_offscreen", "offscreen")
    let c = makeEnv()
    makeChatList([roomTitle], into: c, header: "친구")
    let oc = c.engine.run(.locate(room: roomTitle))
    expect(oc.body["status"] as? String == "chat_tab_not_showing" && oc.exit == .unavailable && oc.body["reason"] != nil
           && oc.body["main_window_id"] as? Int != nil, oc.json)
}

test("locate: an unread count before the header → located on the chat tab, refused on another") {
    let e = makeEnv()
    makeChatList([roomTitle], into: e, badge: "2")
    let o = e.engine.run(.locate(room: roomTitle))
    expect(o.body["status"] as? String == "located", o.json)
    let f = makeEnv()
    makeChatList([roomTitle], into: f, header: "친구", badge: "2")
    let of = f.engine.run(.locate(room: roomTitle))
    expect(of.body["status"] as? String == "chat_tab_not_showing" && of.body["header_texts"] as? [String] == ["2", "친구"], of.json)
}

test("locate: another room's live open lease → exit 5 open_busy; handshake releases; expiry frees it") {
    let e = makeEnv()
    makeChatList(["Other", roomTitle], into: e)
    expect(e.engine.run(.locate(room: "Other")).exit == .ok, "first locate holds the lease")
    let o = e.engine.run(.locate(room: roomTitle))
    expect(o.exit == .inputBusy && o.body["status"] as? String == "open_busy" && o.body["holder"] as? String == "Other", o.json)
    e.clock.t += e.config.openLeaseSeconds + 1
    expect(e.engine.run(.locate(room: roomTitle)).exit == .ok, "expired lease is taken over")
    // The room's own handshake releases its lease.
    let f = makeEnv()
    let room = f.driver.wins
    makeChatList([roomTitle], into: f)
    expect(f.engine.run(.locate(room: roomTitle)).exit == .ok, "lease taken")
    f.driver.wins = room
    handshake(f)
    makeChatList(["Other"], into: f)
    expect(f.engine.run(.locate(room: "Other")).exit == .ok, "released by the handshake")
}

func tempPNG() -> String { (NSTemporaryDirectory() as NSString).appendingPathComponent("kakao-shot-\(UUID().uuidString).png") }

test("shot: captured to the given path; permission, existing file, directory and capture failures each name themselves") {
    let e = makeEnv()
    handshake(e)
    let p = tempPNG()
    let o = e.engine.run(.shot(room: roomTitle, window: windowID, out: p))
    expect(o.exit == .ok && o.body["path"] as? String == p, o.json)
    expect(e.driver.captured.first?.0 == windowID, "captured the room window")
    e.driver.screenOK = false
    expect(e.engine.run(.shot(room: roomTitle, window: windowID, out: tempPNG())).body["status"] as? String == "screen_recording_missing", "permission")
    e.driver.screenOK = true
    let existing = tempPNG()
    FileManager.default.createFile(atPath: existing, contents: Data([1]))
    let ox = e.engine.run(.shot(room: roomTitle, window: windowID, out: existing))
    expect(ox.body["status"] as? String == "out_exists" && e.driver.captured.count == 1, ox.json)
    let blocker = tempPNG()
    FileManager.default.createFile(atPath: blocker, contents: Data([1]))
    expect(e.engine.run(.shot(room: roomTitle, window: windowID, out: blocker + "/x.png")).body["status"] as? String == "capture_dir_failed", "dir")
    e.driver.captureResult = .failed("screencapture exited 1")
    let of = e.engine.run(.shot(room: roomTitle, window: windowID, out: tempPNG()))
    expect(of.body["status"] as? String == "capture_failed" && of.body["reason"] as? String == "screencapture exited 1", of.json)
}

test("rowTitle: first non-empty static text, skipping the profile button") {
    let row = FakeNode("AXRow", children: [FakeNode("AXCell", children: [
        FakeNode("AXButton", title: "프로필"), FakeNode("AXStaticText", value: ""), FakeNode("AXStaticText", value: "Name"),
        FakeNode("AXStaticText", value: "later")])])
    expect(rowTitle(row) == "Name", "title")
}

test("args: locate and shot parse") {
    guard case .run(.locate(let r), _) = parseArguments(["locate", "--room", "R"], env: [:], readFile: noFile)
    else { return expect(false, "locate") }
    expect(r == "R", "room")
    guard case .run(.shot(_, let w, let out), _) = parseArguments(
        ["shot", "--room", "R", "--window", "3", "--out", "/tmp/a.png"], env: [:], readFile: noFile)
    else { return expect(false, "shot") }
    expect(w == 3 && out == "/tmp/a.png", "fields")
}

// MARK: a person acts while `send` waits

/// A room whose last send was a moment ago, so that the next `send` waits. `person` acts once, during that wait.
func makeWaiting(_ person: @escaping (FakeRoom) -> Void) throws -> Env {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    var s = e.store.load(roomTitle)!
    s.lastSendAt = e.clock.now()
    try e.store.save(s)
    e.clock.onSleep = { [unowned room = e.room, unowned clock = e.clock] in
        guard clock.slept.last! > 1, clock.slept.filter({ $0 > 1 }).count == 1 else { return }
        person(room)
    }
    return e
}

func bubbles(_ e: Env, _ text: String) -> Int {
    listRows(e.room.table).compactMap { content(of: $0)?.message }.filter { $0.text == text }.count
}

test("send --accept-edited: text edited again during the wait → exit 8, not pressed, left as it is") {
    let e = try makeWaiting { $0.input.stringValue = "edited again" }
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "draft"))
    e.room.input.stringValue = "approved edit"
    let id = approve(e)
    let o = send(e, nil, accepted: id)
    expect(o.exit == .draftChanged && o.body["status"] as? String == "draft_changed", o.json)
    expect(o.body["edited_id"] as? String != id, "the new text has an id of its own")
    expect(e.room.button.pressCount == 0 && e.room.input.stringValue == "edited again", "not pressed, left in the box")
}

test("send --accept-edited: text that stays as approved through the wait is sent") {
    let e = try makeWaiting { _ in }
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "draft"))
    e.room.input.stringValue = "approved edit"
    let o = send(e, nil, accepted: approve(e))
    expect(o.exit == .ok && bubbles(e, "approved edit") == 1, o.json)
    expect((o.body["waited_seconds"] as? Double ?? 0) > 0, "waited")
}

test("send --accept-edited: text edited between the approval and the command → exit 8, not pressed") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    e.room.input.stringValue = "approved edit"
    let id = approve(e)
    e.room.input.stringValue = "edited again"
    let o = send(e, nil, accepted: id)
    expect(o.exit == .draftChanged && e.room.button.pressCount == 0, o.json)
}

test("send --accept-edited: a person still editing after the wait → exit 5, and a retry sends no other text") {
    let e = try makeWaiting { _ in }
    e.room.input.stringValue = "approved edit"
    let id = approve(e)
    let wait = e.clock.onSleep
    e.clock.onSleep = { [unowned d = e.driver, room = e.room, unowned clock = e.clock] in
        wait?()
        guard clock.slept.last! > 1 else { return }
        room.input.stringValue = "edited again"
        d.state = .running(version: "9.9.9 (1)", frontmost: true)
        d.wins[1] = WindowInfo(windowID: windowID, title: roomTitle, isFocused: true, node: room.window)
        d.idle = 0
    }
    let first = send(e, nil, accepted: id)
    expect(first.body["status"] as? String == "person_active", first.json)
    e.driver.idle = 100
    let retry = send(e, nil, accepted: id)
    expect(retry.exit == .draftChanged && e.room.button.pressCount == 0, retry.json)
}

test("send --accept-edited: text edited again while the rows before the press are read → not pressed, and a retry sends no other text") {
    let e = makeEnv()
    handshake(e)
    e.room.wireWorkingSend()
    e.room.input.stringValue = "approved edit"
    let id = approve(e)
    (e.room.table.children[1] as! FakeNode).onChildren = { [unowned room = e.room] in room.input.stringValue = "edited again" }
    let o = send(e, nil, accepted: id)
    expect(o.body["status"] as? String == "input_changed" && e.room.button.pressCount == 0, o.json)
    let retry = send(e, nil, accepted: id)
    expect(retry.exit == .draftChanged && e.room.button.pressCount == 0, retry.json)
}

test("send without text: a draft that a person sends during the wait → unconfirmed, not a missing draft") {
    for edited in [false, true] {
        let e = try makeWaiting { let t = $0.input.stringValue!; $0.append(t); $0.input.stringValue = "" }
        _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "draft"))
        if edited { e.room.input.stringValue = "approved edit" }
        let o = send(e, nil, accepted: edited ? approve(e) : nil)
        expect(o.exit == .sendUnconfirmed && o.body["press_reported"] as? Bool == false, o.json)
        expect(e.room.button.pressCount == 0 && bubbles(e, edited ? "approved edit" : "draft") == 1, "one bubble")
    }
}

test("send --text: the recorded draft of that text, sent by a person during the wait, is not sent once more") {
    let e = try makeWaiting { let t = $0.input.stringValue!; $0.append(t); $0.input.stringValue = "" }
    _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
    let o = send(e, "mine")
    expect(o.exit == .sendUnconfirmed && o.body["press_reported"] as? Bool == false, o.json)
    expect(e.room.button.pressCount == 0 && bubbles(e, "mine") == 1 && e.room.input.stringValue == "", "one bubble, none pressed or placed")
    let next = send(e, "mine")
    expect(next.exit == .ok && bubbles(e, "mine") == 2, "a send after that goes through: \(next.json)")
}

test("send --text: the recorded draft of that text, gone from the box before the command → unconfirmed; another text is sent") {
    for (text, exit) in [("mine", Exit.sendUnconfirmed), ("other", .ok)] {
        let e = makeEnv()
        handshake(e)
        e.room.wireWorkingSend()
        _ = e.engine.run(.draft(room: roomTitle, window: windowID, text: "mine"))
        e.room.append("mine")
        e.room.input.stringValue = ""
        let o = send(e, text)
        expect(o.exit == exit && e.room.button.pressCount == (exit == .ok ? 1 : 0), o.json)
    }
}

test("args: an approval's id goes with no text, from a file either") {
    let send = ["send", "--room", "R", "--window", "1", "--accept-edited", "ab12"]
    guard case .run(.send(_, _, let t, let id), _) = parseArguments(send, env: [:], readFile: noFile)
    else { return expect(false, "did not parse") }
    expect(t == nil && id == "ab12", "id alone")
    for more in [["--text", "a"], ["--text-file", "f"]] {
        var read = false
        guard case .usage = parseArguments(send + more, env: [:], readFile: { _ in read = true; return "a" })
        else { expect(false, "expected usage error for \(more)"); continue }
        expect(!read, "refused before a file or standard input is read")
    }
}

test("args: a text file loses one final line ending, whichever it is, and no character of the message") {
    for (file, want) in [("abc\r\n", "abc"), ("a\r\nb\r\n", "a\r\nb"), ("abc\n", "abc"), ("abc\r", "abc"), ("abc\r\n\r\n", "abc\r\n"), ("abc", "abc")] {
        guard case .run(.send(_, _, let t, _), _) = parseArguments(
            ["send", "--room", "R", "--window", "1", "--text-file", "f"], env: [:], readFile: { _ in file })
        else { expect(false, "parse \(file.debugDescription)"); continue }
        expect(t == want, "\(file.debugDescription) → \(t?.debugDescription ?? "nil")")
    }
}

test("args: a text file that holds only a line ending is empty text") {
    for file in ["\n", "\r", "\r\n"] {
        guard case .usage(let reason) = parseArguments(
            ["send", "--room", "R", "--window", "1", "--text-file", "f"], env: [:], readFile: { _ in file })
        else { expect(false, "parsed \(file.debugDescription)"); continue }
        expect(reason == "text is empty", reason)
    }
}

print(failed.isEmpty ? "\nall tests passed" : "\n\(failed.count) failure(s):\n" + failed.joined(separator: "\n"))
exit(failed.isEmpty ? 0 : 1)
