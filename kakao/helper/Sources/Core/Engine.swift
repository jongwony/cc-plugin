import Foundation

struct Abort: Error { let outcome: Outcome }

struct Bound {
    let state: RoomState
    let window: WindowInfo
    let elements: ElementSet
    // Each accessor is used only after `resolve` confirmed that element.
    var input: UINode { elements.input.node! }
    var sendButton: UINode { elements.sendButton.node! }
    var list: UINode { elements.messageList.node! }
}

extension Hints {
    /// Fields given now replace stored ones; fields not given keep what an earlier handshake stored.
    func over(_ prior: Hints?) -> Hints {
        Hints(sendLabels: sendLabels ?? prior?.sendLabels,
              inputIdentifier: inputIdentifier ?? prior?.inputIdentifier,
              listIdentifier: listIdentifier ?? prior?.listIdentifier)
    }
}

public final class Engine {
    let driver: AppDriver
    let store: RoomStore
    let clock: Clock
    let config: Config
    /// Why the last row that `rowContent` gave nil for could not be read.
    var lastMiss = ""

    public init(driver: AppDriver, store: RoomStore, clock: Clock, config: Config) {
        self.driver = driver
        self.store = store
        self.clock = clock
        self.config = config
    }

    public func run(_ c: Command) -> Outcome {
        do {
            switch c {
            case .handshake(let room, let hints): return try handshake(room, hints)
            case .read(let room, let w, let after, let limit): return try read(room, w, after, limit)
            case .draft(let room, let w, let text): return try draft(room, w, text)
            case .send(let room, let w, let text, let accepted): return try send(room, w, text, accepted)
            case .clear(let room, let w): return try clear(room, w)
            case .locate(let room): return try locate(room)
            case .shot(let room, let w, let out): return try shot(room, w, out)
            case .fullFind(let room, let cut): return try fullFind(room, cut)
            case .fullTake(let room, let begins, let known, let fromEnd, let wait): return try fullTake(room, begins, known, fromEnd, wait)
            }
        } catch let a as Abort {
            return a.outcome
        } catch {
            return outcome(c.name, .unavailable, "error", ["reason": "\(error)"])
        }
    }

    // MARK: outcomes

    func outcome(_ cmd: String, _ exit: Exit, _ status: String, _ extra: [String: Any] = [:]) -> Outcome {
        var b = extra
        b["command"] = cmd
        b["ok"] = exit == .ok
        b["status"] = status
        b["exit"] = Int(exit.rawValue)
        return Outcome(exit: exit, body: b)
    }

    func abort(_ cmd: String, _ exit: Exit, _ status: String, _ extra: [String: Any] = [:]) -> Abort {
        Abort(outcome: outcome(cmd, exit, status, extra))
    }

    func again(_ cmd: String, _ room: String, _ reason: String, _ extra: [String: Any] = [:]) -> Abort {
        var e = extra
        e["room"] = room
        e["reason"] = reason
        return abort(cmd, .handshakeAgain, "handshake_again", e)
    }

    // MARK: shared checks

    func runningVersion(_ cmd: String) throws -> String {
        switch driver.appState() {
        case .notTrusted:
            throw abort(cmd, .unavailable, "not_trusted",
                        ["reason": "Accessibility permission is not granted to the app that runs this helper"])
        case .notRunning:
            throw abort(cmd, .unavailable, "app_not_running", ["bundle_id": config.bundleID])
        case .screenLocked:
            throw abort(cmd, .unavailable, "screen_locked", ["reason": "the screen is locked or the login window is in front"])
        case .running(let v, _):
            return v
        }
    }

    /// The app's windows, or the locked-screen outcome when two or more windows all report one
    /// of the app's own names as their title (what AX shows while the screen is locked), or the
    /// signed-out outcome when the main window carries the sign-in title.
    func appWindows(_ cmd: String) throws -> [WindowInfo] {
        let wins = driver.windows()
        let names = driver.appNames()
        if wins.count >= 2, let first = wins[0].title, names.contains(first), wins.allSatisfy({ $0.title == first }) {
            throw abort(cmd, .unavailable, "screen_locked", ["reason": "every window reports the app's name as its title"])
        }
        if wins.contains(where: { $0.title.map(config.signInTitles.contains) ?? false && $0.node.identifier == config.mainWindowIdentifier }) {
            throw abort(cmd, .unavailable, "signed_out", ["reason": "KakaoTalk is signed out and shows its sign-in window; a person signs in"])
        }
        return wins
    }

    /// Re-binds the window by id, then checks title, app version and the needed elements.
    func resolve(_ cmd: String, _ room: String, _ window: UInt32, needs: Set<String>) throws -> Bound {
        let version = try runningVersion(cmd)
        guard let state = store.load(room) else { throw again(cmd, room, "no_handshake") }
        guard state.windowID == window else {
            throw again(cmd, room, "window_differs_from_handshake", ["handshake_window_id": Int(state.windowID)])
        }
        guard state.appVersion == version else {
            throw again(cmd, room, "app_version_changed",
                        ["handshake_version": state.appVersion, "kakao_version": version])
        }
        guard let w = try appWindows(cmd).first(where: { $0.windowID == window }) else {
            throw again(cmd, room, "window_not_found")
        }
        guard w.title == room else {
            throw again(cmd, room, "title_mismatch", ["title": w.title ?? NSNull()])
        }
        let els = needs.isEmpty ? findElements(in: w.node, hints: state.hints, defaultSendLabels: config.defaultSendLabels) { false }
            : try elements(cmd, room, w, state.hints, needs)
        let missing = els.missing.filter { needs.contains($0) }
        guard missing.isEmpty else {
            throw again(cmd, room, "element_missing", ["missing": missing, "walk_truncated": els.truncated])
        }
        return Bound(state: state, window: w, elements: els)
    }

    /// The window's elements that the command needs. Throws where one that could be among them left a read
    /// unanswered in two searches in a row: what it hides could be the element that is missing, or a
    /// second one beside the one found.
    func elements(_ cmd: String, _ room: String, _ w: WindowInfo, _ hints: Hints, _ needs: Set<String>) throws -> ElementSet {
        for _ in 0..<2 {
            let before = driver.unansweredReads
            if let els = answered({
                findElements(in: w.node, hints: hints, defaultSendLabels: config.defaultSendLabels, needs: needs) { driver.unansweredReads == before }
            }) { return els }
        }
        throw try unanswered(cmd, room)
    }

    /// Throws unless the window still answers with the room's title and the Mac does not read locked.
    /// Call it after the last element read and before its result is returned.
    func confirmStillReadable(_ cmd: String, _ b: Bound) throws {
        clock.sleep(config.lockReportDelay)
        _ = try runningVersion(cmd)
        try confirmTitle(cmd, b)
    }

    func confirmTitle(_ cmd: String, _ b: Bound) throws {
        guard let title = answered({ b.window.node.title }) ?? answered({ b.window.node.title }) else { throw elementUnanswered(cmd, b.state.room) }
        guard title == b.state.room else {
            throw again(cmd, b.state.room, "title_mismatch", ["title": title ?? NSNull()])
        }
    }

    /// `body`'s result, or nil where an element left one of its reads unanswered.
    func answered<T>(_ body: () -> T) -> T? {
        let before = driver.unansweredReads
        let result = body()
        return driver.unansweredReads == before ? result : nil
    }

    /// The list's rows, or nil where one leaves a read unanswered.
    func rowNodes(_ b: Bound) -> [UINode]? {
        let before = driver.unansweredReads
        return answered { listRows(b.list) { driver.unansweredReads == before } }
    }

    /// What `row` holds, or nil, with `lastMiss` saying why, where it leaves a read unanswered or does not
    /// stand still while it is read.
    func rowContent(_ row: UINode) -> (message: Message, fullView: UINode?)? {
        let before = driver.unansweredReads
        let read = content(of: row) { driver.unansweredReads == before }
        guard driver.unansweredReads == before else {
            lastMiss = driver.lastUnanswered ?? "no answer"
            return nil
        }
        if read == nil { lastMiss = "its parts changed while they were read" }
        return read
    }

    /// Runs `body` with a way to bring a row of the list into view, where KakaoTalk keeps its parts as they
    /// are, and puts the list back at the end. While a person is at the window the list is not moved.
    func showingRows<T>(_ b: Bound, _ body: (_ show: (UINode) -> Void) throws -> T) rethrows -> T {
        var moved: (list: Scroller, from: Double)?
        defer { if let m = moved, !personIsAt(b) { _ = m.list.move(fromEnd: m.from) } }
        return try body { row in
            if !personIsAt(b), let list = scroller(b), let start = list.fromEnd, let f = row.frame,
               list.show(f), moved == nil { moved = (list, start) }
            clock.sleep(config.rereadPause)
        }
    }

    /// The loaded rows, all read in one walk, or nil where none of three walks reads them all; the row that
    /// ended one is in view for the next. `send` presses on this alone.
    func everyRow(_ b: Bound) -> [Message]? {
        showingRows(b) { show in
            for walk in 1...3 {
                guard let nodes = rowNodes(b) else { continue }
                var rows: [Message] = []
                for node in nodes {
                    guard let m = rowContent(node)?.message else {
                        if walk < 3 { show(node) }
                        break
                    }
                    rows.append(m)
                }
                if rows.count == nodes.count { return rows.filter { !$0.body.isEmpty } }
            }
            return nil
        }
    }

    /// The loaded rows, and a line for each try at one that could not be read. Such a row is brought into view
    /// and read again out of the list as it stands then, and the walk goes on from there. One that still cannot
    /// be read is given as an unanswered row; once the walk's rereads are used up, every later row is read
    /// once. Nil where the list or every row stays unanswered.
    func loadedRows(_ cmd: String, _ b: Bound) throws -> (rows: [Message], misses: [String])? {
        guard var nodes = rowNodes(b) ?? rowNodes(b) else { return nil }
        var read: [Message] = []
        var misses: [String] = []
        var tries = 0, startedOver = false
        let gap = Message(texts: [], unanswered: true)
        try showingRows(b) { show in
            while read.count < nodes.count {
                if let m = rowContent(nodes[read.count])?.message {
                    read.append(m)
                    tries = 0
                    continue
                }
                misses.append("row \(read.count + 1) of \(nodes.count): \(lastMiss)")
                _ = try runningVersion(cmd)
                tries += 1
                if tries > config.rereadsPerRow || misses.count > config.maxRereads {
                    read.append(gap)
                    tries = 0
                    continue
                }
                show(nodes[read.count])
                guard let fresh = rowNodes(b) else { continue }
                // Rows may have come and gone meanwhile: the last message read, or else the last row that
                // answered, tells whether they stand where they did.
                guard let last = read.lastIndex(where: { !$0.body.isEmpty }) ?? read.lastIndex(where: { !$0.unanswered }) else {
                    nodes = fresh
                    continue
                }
                guard last < fresh.count, let again = rowContent(fresh[last])?.message else { continue }
                if again.body == read[last].body {
                    nodes = fresh
                } else if !startedOver {
                    startedOver = true
                    nodes = fresh
                    read = []
                }
            }
        }
        let rows = read.filter { !$0.body.isEmpty || $0.unanswered }
        return !rows.isEmpty && rows.allSatisfy(\.unanswered) ? nil : (rows, misses)
    }

    /// The outcome for a read left unanswered before the room's window is bound; a lock is named instead.
    func unanswered(_ cmd: String, _ room: String) throws -> Abort {
        clock.sleep(config.lockReportDelay)
        _ = try runningVersion(cmd)
        return elementUnanswered(cmd, room)
    }

    /// `draft_recorded`: the input box may still hold this tool's draft.
    func elementUnanswered(_ cmd: String, _ room: String) -> Abort {
        again(cmd, room, "element_unanswered", [
            "draft_recorded": store.load(room)?.draftText != nil, "unanswered_read": driver.lastUnanswered ?? (lastMiss.isEmpty ? NSNull() : lastMiss as Any),
        ])
    }

    /// The outcome for a read left unanswered; a lock or a changed title is named instead.
    func unanswered(_ cmd: String, _ b: Bound) throws -> Abort {
        try confirmStillReadable(cmd, b)
        return elementUnanswered(cmd, b.state.room)
    }

    /// A person may be using this very window: the app is frontmost, this window is its focused
    /// window, and there was input within the threshold — or the idle time cannot be read.
    func checkPresence(_ cmd: String, _ b: Bound) throws {
        if case .screenLocked = driver.appState() { _ = try runningVersion(cmd) }
        guard personIsAt(b) else { return }
        throw abort(cmd, .inputBusy, "person_active", ["room": b.state.room, "idle_seconds": driver.secondsSinceLastInput() ?? NSNull()])
    }

    func personIsAt(_ b: Bound) -> Bool {
        guard case .running(_, let front) = driver.appState(), front,
              driver.windows().first(where: { $0.windowID == b.window.windowID })?.isFocused ?? true else { return false }
        return driver.secondsSinceLastInput().map { $0 < config.personIdleThreshold } ?? true
    }

    func mutate(_ room: String, locked: Bool = false, _ f: (inout RoomState) -> Void) throws {
        func body() throws {
            guard var s = store.load(room) else { return }
            f(&s)
            try store.save(s)
        }
        if locked { try body() } else { try store.withLock(room, body) }
    }

    /// True when the input already holds `text` as this tool's recorded draft; throws when it holds anything else.
    /// For `send`, an empty box whose record is a draft of this same text also throws: the draft left the box
    /// without this tool, so a person may have sent it.
    func inputIsOwnDraftOrEmpty(_ cmd: String, _ b: Bound, _ text: String) throws -> Bool {
        let want = normalize(text)
        let cur = normalize(try inputText(cmd, b))
        let recorded = b.state.draftText.map { normalize($0) == want } ?? false
        if cur.isEmpty {
            if cmd == "send", recorded { throw draftLeft(cmd, b) }
            return false
        }
        if cur == want, recorded { return true }
        throw abort(cmd, .inputBusy, "input_busy", ["room": b.state.room, "input_length": cur.count])
    }

    /// The text in the input box; "" where the element says it has none. Throws where it does not
    /// answer, which leaves open what the box holds.
    func inputText(_ cmd: String, _ b: Bound) throws -> String {
        guard let text = answered({ b.input.stringValue }) else { throw try unanswered(cmd, b) }
        return text ?? ""
    }

    /// Puts `text` into an empty input box and reads it back. Returns "drafted" or "already_drafted".
    /// Text that the app says it took is this tool's, also where the read-back goes unanswered; where it
    /// reads back otherwise, what is there is removed, or recorded while it stays, so `clear` can remove
    /// it. Text that the app does not say it took is this tool's only once it is read back.
    /// Runs under the room's lock, and writes the record only after the box: neither a wait for the lock nor
    /// a write to a file comes between a look at the box and the set that rests on it.
    func placeDraft(_ cmd: String, _ b: Bound, _ text: String) throws -> String {
        let room = b.state.room
        if try inputIsOwnDraftOrEmpty(cmd, b, text) { return "already_drafted" }
        let setReported = b.input.setStringValue(text)
        let back = answered { normalize(b.input.stringValue ?? "") }
        let landed = back == normalize(text)
        var left = false
        if setReported, !landed, let altered = back, !altered.isEmpty {
            left = !normalize(try emptyBox(cmd, b, holding: altered)).isEmpty
        } else {
            // The box was empty, so what an earlier draft left in the record is over.
            let ours = landed || (back == nil && setReported)
            try mutate(room, locked: true) { $0.draftText = ours ? text : nil }
            if landed { return "drafted" }
            guard let other = back else { throw try unanswered(cmd, b) }
            guard other.isEmpty else {
                throw abort(cmd, .inputBusy, "input_changed", ["room": room, "input_length": other.count])
            }
        }
        throw abort(cmd, .notVerified, "draft_mismatch",
                    ["room": room, "set_reported": setReported, "input_left": left])
    }

    /// Empties the box, which holds `own`, this tool's text, and gives what it reads afterwards. `own` is
    /// the record until something else is read there.
    func emptyBox(_ cmd: String, _ b: Bound, holding own: String) throws -> String {
        _ = b.input.setStringValue("")
        let read = answered { b.input.stringValue ?? "" }
        let stays = read.map { normalize($0) == normalize(own) } ?? true
        try mutate(b.state.room, locked: true) { $0.draftText = stays ? own : nil }
        guard let left = read else { throw try unanswered(cmd, b) }
        return left
    }

    /// Throws unless the box holds `expected` before the press.
    func confirmDraft(_ cmd: String, _ b: Bound, _ expected: String) throws {
        let cur = normalize(try inputText(cmd, b))
        if cur.isEmpty { throw draftLeft(cmd, b) }
        guard cur == normalize(expected) else {
            throw abort(cmd, .inputBusy, "input_changed", ["room": b.state.room, "input_length": cur.count])
        }
    }

    /// The outcome for a draft that left an empty box before the press, whose record ends here. A person
    /// may have sent it, so it is told as an unconfirmed send and not as a reason to try again.
    func draftLeft(_ cmd: String, _ b: Bound) -> Abort {
        try? mutate(b.state.room, locked: true) { $0.draftText = nil }
        return abort(cmd, .sendUnconfirmed, "send_unconfirmed", [
            "room": b.state.room, "press_reported": false, "input_cleared": true,
            "reason": "the draft left the box before the press",
        ])
    }

    /// For `send` without text: the input must hold the text that `accepted` names or, without it, this tool's
    /// recorded draft. An empty box where one of the two is expected is a draft that left it.
    func existingDraft(_ cmd: String, _ b: Bound, accepted: String?) throws -> String {
        let cur = try inputText(cmd, b)
        let rec = b.state.draftText
        guard !normalize(cur).isEmpty else {
            if rec != nil || accepted != nil { throw draftLeft(cmd, b) }
            throw abort(cmd, .draftChanged, "no_draft", ["room": b.state.room])
        }
        let id = editedID(cur)
        guard accepted.map({ $0 == id }) ?? (rec.map(normalize) == normalize(cur)) else {
            throw abort(cmd, .draftChanged, "draft_changed", [
                "room": b.state.room, "input_length": normalize(cur).count, "draft_recorded": rec != nil,
                "edited_id": id,
            ])
        }
        return cur
    }

    // MARK: commands

    func handshake(_ room: String, _ given: Hints, for cmd: String = "handshake") throws -> Outcome {
        let version = try runningVersion(cmd)
        let hints = given.over(store.load(room)?.hints)
        let wins = try appWindows(cmd)
        let matches = wins.filter { $0.title == room }
        guard matches.count == 1 else {
            throw abort(cmd, .roomNotUnique, "room_not_unique",
                        ["room": room, "matches": matches.count, "window_titles": wins.compactMap(\.title)])
        }
        let cg = driver.cgTitleCount(room)
        if let n = cg, n != 1 {
            throw abort(cmd, .roomNotUnique, "room_not_unique", ["room": room, "matches": 1, "cg_matches": n])
        }
        let w = matches[0]
        let els = try elements(cmd, room, w, hints, allElements)
        var missing = els.missing
        if w.windowID == nil { missing.insert("window_id", at: 0) }
        var body: [String: Any] = [
            "room": room,
            "kakao_version": version,
            "hints": hints.asJSON,
            "checks": [
                "window_id": w.windowID == nil ? "missing" : "ok",
                "input": els.input.check,
                "send_button": els.sendButton.check,
                "message_list": els.messageList.check,
                "cg_cross_check": cg == nil ? "unreadable" : "ok",
            ],
        ]
        if let id = w.windowID { body["window_id"] = Int(id) }
        guard missing.isEmpty, let id = w.windowID else {
            body["missing"] = missing
            body["candidates"] = els.candidates
            body["walk_truncated"] = els.truncated
            throw abort(cmd, .handshakeIncomplete, "handshake_incomplete", body)
        }
        try store.withLock(room) {
            let prior = store.load(room)
            try store.save(RoomState(
                room: room, windowID: id, appVersion: version, hints: hints, handshakeAt: clock.now(),
                lastSendAt: prior?.lastSendAt,
                draftText: prior?.windowID == id ? prior?.draftText : nil))
        }
        try OpenLeaseStore(stateDir: config.stateDir).release(room)
        return outcome(cmd, .ok, "ok", body)
    }

    /// Binds the room as `handshake` does; gives its window's id.
    func bind(_ cmd: String, _ room: String) throws -> UInt32 {
        _ = try handshake(room, Hints(), for: cmd)
        guard let id = store.load(room)?.windowID else { throw again(cmd, room, "no_handshake") }
        return id
    }

    /// Without `given` the room is bound first.
    func read(_ room: String, _ given: UInt32?, _ after: String?, _ limit: Int) throws -> Outcome {
        let window = try given ?? bind("read", room)
        let b = try resolve("read", room, window, needs: ["message_list"])
        guard let (msgs, misses) = try loadedRows("read", b) else { throw try unanswered("read", b) }
        try confirmStillReadable("read", b)
        var body: [String: Any] = ["room": room, "window_id": Int(window), "total_rows": msgs.count]
        // The rows to hand out; a marker that is not placed gives every loaded row, whatever the limit.
        var picked = msgs[...]
        var more: String?
        if let a = after {
            let position = place(a, in: msgs)
            body["marker_found"] = position != nil
            if let i = position {
                // Page forward: the oldest new rows first; the marker ends at the last row returned.
                picked = msgs[i...].prefix(limit)
                if msgs.count - i > limit { more = "newer" }
            } else if listJumpedBack(from: a, to: msgs) {
                body["list_jumped"] = true
            }
        } else if msgs.count > limit {
            picked = msgs.suffix(limit)
            more = "older"
        }
        if let m = more {
            body["limited"] = true
            body["more"] = m
        }
        // The marker stands before the first row that did not answer, so the next read asks for it again. Over no
        // row at all there is none: it would stand at the top of whatever is loaded next.
        let missing = picked.firstIndex(where: \.unanswered)
        let end = missing ?? picked.endIndex
        if end > 0 { body["marker"] = marker(for: Array(msgs[..<end])) }
        body["messages"] = picked.map(\.asJSON)
        if missing != nil { body["unanswered_rows"] = picked.filter(\.unanswered).count }
        if !misses.isEmpty { body["unanswered_reads"] = misses }
        return outcome("read", .ok, missing == nil ? "ok" : "partial", body)
    }

    func draft(_ room: String, _ window: UInt32, _ text: String) throws -> Outcome {
        let status = try store.withLock(room) {
            let b = try resolve("draft", room, window, needs: ["input"])
            try checkPresence("draft", b)
            return try placeDraft("draft", b, text)
        }
        return outcome("draft", .ok, status, ["room": room, "window_id": Int(window), "length": text.count])
    }

    func send(_ room: String, _ window: UInt32, _ text: String?, _ accepted: String?) throws -> Outcome {
        let cmd = "send"
        // Only when a wait lies ahead: fail fast now; the same checks run again after it.
        if let last = store.load(room)?.lastSendAt, last + config.minInterval > clock.now() {
            try store.withLock(room) {
                let b = try resolve(cmd, room, window, needs: allElements)
                try checkPresence(cmd, b)
                if let t = text { _ = try inputIsOwnDraftOrEmpty(cmd, b, t) } else { _ = try existingDraft(cmd, b, accepted: accepted) }
            }
        }

        var bound: Bound?
        var expected = text ?? ""
        var waited = 0.0
        var before: [Message] = []
        var draft: String?
        var pressReported = false
        try store.withLock(room) {
            // Wait first, so a drafted text never sits in the box through the interval.
            if let last = store.load(room)?.lastSendAt {
                let w = last + config.minInterval - clock.now()
                if w > 0 { clock.sleep(w); waited = w }
            }
            let b = try resolve(cmd, room, window, needs: allElements)
            try checkPresence(cmd, b)
            var placedNow = false
            if let t = text {
                placedNow = try placeDraft(cmd, b, t) == "drafted"
            } else {
                expected = try existingDraft(cmd, b, accepted: accepted)
            }
            try confirmDraft(cmd, b, expected)
            // The app enables the button a moment after the value changes.
            let enableDeadline = clock.now() + config.enableTimeout
            while !b.sendButton.isEnabled && clock.now() < enableDeadline { clock.sleep(config.enablePoll) }
            guard let rows = everyRow(b) else { throw try unanswered(cmd, b) }
            before = rows
            // The last looks before the press, after the walk over the rows, which can take seconds.
            _ = try runningVersion(cmd)
            try checkPresence(cmd, b)
            try confirmTitle(cmd, b)
            try confirmDraft(cmd, b, expected)
            guard let enabled = answered({ b.sendButton.isEnabled }) else { throw try unanswered(cmd, b) }
            guard enabled else {
                var cleared = false
                if placedNow { cleared = normalize(try emptyBox(cmd, b, holding: expected)).isEmpty }
                throw abort(cmd, .notVerified, "send_button_disabled", ["room": room, "cleared_own_draft": cleared])
            }
            try mutate(room, locked: true) { $0.lastSendAt = clock.now() }
            draft = store.load(room)?.draftText
            pressReported = b.sendButton.press()
            bound = b
        }
        let b = bound!

        let deadline = clock.now() + config.confirmTimeout
        var inputCleared = false
        var boxLastRead: String?
        var appeared = false
        while true {
            // One look at a long list can outlast the timeout, so the last look is one that begins after it.
            let last = clock.now() >= deadline
            // After the press an unanswered read is no confirmation, and never a reason to send again.
            // The box is asked last: a bubble seen before it is still there, an empty box may fill again.
            appeared = everyRow(b).map { sentAppeared(before: before, after: $0, sent: expected) } ?? false
            let box = answered { normalize(b.input.stringValue ?? "") }
            inputCleared = box?.isEmpty ?? false
            boxLastRead = box ?? boxLastRead
            if (inputCleared && appeared) || last { break }
            clock.sleep(config.pollInterval)
        }
        let body: [String: Any] = [
            "room": room, "window_id": Int(window),
            "waited_seconds": (waited * 10).rounded() / 10,
            "press_reported": pressReported, "input_cleared": inputCleared, "text_appeared": appeared,
        ]
        // The record ends where the box was last read without the draft, whether or not the bubble was
        // seen. A write that fails here must not hide that the button was pressed.
        if let box = boxLastRead, box != normalize(expected) {
            try? mutate(room) { if $0.draftText == draft { $0.draftText = nil } }
        }
        guard inputCleared && appeared else { return outcome(cmd, .sendUnconfirmed, "send_unconfirmed", body) }
        return outcome(cmd, .ok, "sent", body)
    }

    func clear(_ room: String, _ window: UInt32) throws -> Outcome {
        let cmd = "clear"
        return try store.withLock(room) {
            let b = try resolve(cmd, room, window, needs: ["input"])
            let cur = try inputText(cmd, b)
            if normalize(cur).isEmpty {
                try mutate(room, locked: true) { $0.draftText = nil }
                return outcome(cmd, .ok, "nothing_to_clear", ["room": room])
            }
            guard let rec = b.state.draftText, normalize(cur) == normalize(rec) else {
                throw abort(cmd, .inputBusy, "not_own_text", ["room": room, "input_length": normalize(cur).count])
            }
            try checkPresence(cmd, b)
            guard normalize(try emptyBox(cmd, b, holding: rec)).isEmpty else {
                throw abort(cmd, .notVerified, "clear_failed", ["room": room])
            }
            return outcome(cmd, .ok, "cleared", ["room": room])
        }
    }
}
