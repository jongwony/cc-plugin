// Tests on a fake phone and a fake passcode only. Started by run.sh.
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
var failed = 0
func expect(_ name: String, _ ok: Bool) { print(ok ? "ok    \(name)" : "FAIL  \(name)"); if !ok { failed += 1 } }
func stopped(_ work: () throws -> Void) -> String? { do { try work(); return nil } catch { return (error as? Stop)?.message ?? "\(error)" } }

// What the Mac's text recognition read off the real screens (iOS 27.2.1, Korean)
let keypad = ["2", "ABC", "3", "DEF", "4", "GHI", "5", "JKL", "6", "M N O", "7", "PQRS", "8", "TUV", "9", "WXYZ"]
let lockScreen = Screen(words: ["100% 충전됨", "11:13"], corner: [], sideways: false)
let empty = Screen(words: ["암호 입력", "Face ID를 활성화하려면", "사용자 암호가 필요합니다."] + keypad + ["긴급 상황", "취소"], corner: ["취소"], sideways: false)
let split = Screen(words: ["위로 쓸어올려서 Face ID 사용 또는 암호", "입력", "0", "0", "0"] + keypad + ["긴급 상황", "취소"], corner: ["취소"], sideways: false)
let standBy = Screen(words: ["오후 5시", "3개의 이벤트"], corner: [], sideways: true)

final class FakePhone: Phone {
    var isLocked = true, isLit = false, screens = [lockScreen, empty], log: [String] = []
    var darkAfterReads = Int.max        // the screen goes dark once, after this many reads
    var opensAfterReads = Int.max       // the phone opens after this many reads
    var down: Set<UInt16> = []
    var unlocksAfter = Int.max          // digits typed until the phone opens
    var failsAtDigit = Int.max          // the key-up of this digit fails once
    var lostAnswers: ClosedRange<Int>?  // lock-state reads, counted from the first digit on, that fail
    var reads = 0
    var typed = 0, onDigit: () -> Void = {}
    func locked() throws -> Bool {
        if typed > 0 { reads += 1 }
        if lostAnswers?.contains(reads) == true { throw Stop("no answer") }
        if typed > 0, reads == slowLockRead { time += 6 }
        return isLocked
    }
    func lit() -> Bool { isLit }
    func pressHome() { isLit = true; log.append("home") }
    var picture = 0, lostPicture = 0    // the picture that cannot be taken, counted from 1
    var time = 0.0, slowPicture = 0, slowLockRead = 0       // the picture, and the lock-state read after the first digit, that take 6 s
    func screen() throws -> Screen {
        picture += 1
        if picture == lostPicture { throw Stop("no picture") }
        if picture == slowPicture { time += 6 }
        darkAfterReads -= 1
        if darkAfterReads == 0 { isLit = false }
        opensAfterReads -= 1
        if opensAfterReads == 0 { isLocked = false }
        return screens.count > 1 ? screens.removeFirst() : screens[0]
    }
    func key(_ usage: UInt16, down isDown: Bool) throws {
        if isDown { onDigit(); down.insert(usage); typed += 1; log.append("key \(usage)"); return }
        if typed == failsAtDigit { failsAtDigit = .max; throw Stop("send failed") }
        down.remove(usage)
        if typed >= unlocksAfter { isLocked = false }
    }
    func pause(_ seconds: Double) {}
    var runs = true, presses: [CGPoint] = []
    func press(_ point: CGPoint) { presses.append(point) }
    func running(_ bundle: String) -> Bool { runs && bundle == "com.example.app" }
}

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
func fresh() -> Attempts { Attempts(file: folder.appendingPathComponent(UUID().uuidString)) }
let code: [UInt8] = [1, 2, 3, 4, 9, 0]          // made up

// The screen
expect("empty passcode screen passes", (try? empty.isEmptyPasscodeScreen()) == true)
expect("a prompt split over two lines passes", (try? split.isEmptyPasscodeScreen()) == true)
expect("an English passcode screen passes", (try? Screen(words: ["Enter Passcode"] + keypad + ["Emergency", "Cancel"], corner: ["Cancel"], sideways: false).isEmptyPasscodeScreen()) == true)
expect("the Lock Screen is not it", (try? lockScreen.isEmptyPasscodeScreen()) == false)
expect("a notification with the prompt's words is not it", (try? Screen(words: ["11:13", "암호 입력", "취소"], corner: ["취소"], sideways: false).isEmptyPasscodeScreen()) == false)
expect("no Cancel is not it", (try? Screen(words: ["암호 입력"] + keypad, corner: [], sideways: false).isEmptyPasscodeScreen()) == false)
expect("digits already in stop it", stopped { _ = try Screen(words: ["암호 입력"] + keypad + ["긴급 상황", "삭제"], corner: ["삭제"], sideways: false).isEmptyPasscodeScreen() }?.contains("이미 숫자") == true)
expect("Cancel elsewhere does not make up for an unread corner", (try? Screen(words: ["취소", "암호 입력"] + keypad, corner: [], sideways: false).isEmptyPasscodeScreen()) == false)
let lockout = Screen(words: ["iPhone을 사용할 수 없음", "5분 후에 다시 시도", "긴급 상황"], corner: [], sideways: false)
let notification = Screen(words: ["11:13", "업로드 실패, 다시 시도하세요"], corner: [], sideways: false)
expect("StandBy stops it", stopped { _ = try standBy.isEmptyPasscodeScreen() }?.contains("StandBy") == true)

// The sequence
do {
    let details: [String: Any] = ["identifier": "AAAA", "hardwareProperties": ["udid": "0000-TEST"]]
    expect("the stored value must be the hardware UDID", isHardware(details, "0000-TEST") && !isHardware(details, "AAAA") && !isHardware([:], "0000-TEST"))
}
do {
    let phone = FakePhone(), attempts = fresh()
    var countAtFirstDigit = -1
    phone.unlocksAfter = 6
    phone.onDigit = { if countAtFirstDigit < 0 { countAtFirstDigit = attempts.count } }
    let said = try unlock(phone, attempts) { code }
    expect("types the passcode in order after two Homes", phone.log == ["home", "home"] + [30, 31, 32, 33, 38, 39].map { "key \($0)" })
    expect("counts the attempt before the first digit", countAtFirstDigit == 1)
    expect("an unlock clears the count", said == "풀렸습니다." && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.isLocked = false
    try attempts.add()
    _ = try unlock(phone, attempts) { fatalError("passcode read") }
    expect("an unlocked phone is left alone and clears the count", phone.log.isEmpty && attempts.count == 0)
}
do {
    let phone = FakePhone()
    (phone.screens, phone.darkAfterReads) = ([lockScreen, empty], 1)
    expect("wakes the phone again when it goes dark while waiting", try reachPasscodeScreen(phone) && phone.log == ["home", "home", "home", "home"])
}
do {
    let phone = FakePhone()
    phone.screens = [notification, notification, empty]
    expect("a notification with a lockout's words does not stop it", try reachPasscodeScreen(phone))
}
for (name, screen) in [("StandBy", standBy), ("the Lock Screen only", lockScreen), ("a started entry", Screen(words: ["암호 입력"] + keypad + ["삭제"], corner: ["삭제"], sideways: false)), ("a lockout", lockout)] {
    let phone = FakePhone(), attempts = fresh()
    phone.screens = [screen]
    var read = false
    let message = stopped { _ = try unlock(phone, attempts) { read = true; return code } }
    expect("\(name): no passcode read, no key, no attempt, few presses", message != nil && !read && phone.typed == 0 && attempts.count == 0 && phone.log.count <= 4)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.unlocksAfter = 2
    _ = try unlock(phone, attempts) { code }
    expect("stops typing when the phone opens part-way", phone.typed == 2 && attempts.count == 0)
}
do {
    let attempts = fresh()
    var typed: [Int] = [], messages: [String] = []
    for _ in 1...4 {
        let phone = FakePhone()
        messages.append(stopped { _ = try unlock(phone, attempts) { code } } ?? "")
        typed.append(phone.typed)
    }
    expect("three failures, then nothing is pressed", typed == [6, 6, 6, 0] && attempts.count == 3)
    expect("no message holds the passcode", !messages.joined().contains("123490"))
    try "x".write(to: attempts.file, atomically: true, encoding: .utf8)
    expect("an unreadable count counts as the limit", attempts.count == 3)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.failsAtDigit = 3
    let message = stopped { _ = try unlock(phone, attempts) { code } }
    expect("a failed key release lifts the key, stops, stays counted and says the digit is uncertain",
           message?.contains("6개 중 2개를 넣었고") == true && message?.contains("들어갔는지 모릅니다") == true && phone.down.isEmpty && phone.typed == 3 && attempts.count == 1)
}
do {
    let phone = FakePhone(), attempts = fresh()
    let message = stopped { _ = try unlock(phone, attempts) { phone.isLit = false; return code } }
    expect("a screen gone dark before the first digit gets no digit and is not counted",
           message?.contains("6개 중 0개") == true && message?.contains("꺼졌습니다") == true && phone.typed == 0 && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.darkAfterReads = 3        // the read right before the first digit
    let message = stopped { _ = try unlock(phone, attempts) { code } }
    expect("a screen that goes dark during the last read before the first digit gets no digit and is not counted",
           message?.contains("6개 중 0개") == true && message?.contains("꺼졌습니다") == true && phone.typed == 0 && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.opensAfterReads = 3
    let said = try unlock(phone, attempts) { code }
    expect("a phone that opens during the last read before the first digit gets no digit and clears the count",
           said.contains("숫자 0개") && phone.typed == 0 && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.onDigit = { if phone.typed == 2 { phone.isLit = false } }
    let message = stopped { _ = try unlock(phone, attempts) { code } }
    expect("a screen gone dark part-way gets no further digit and stays counted",
           message?.contains("6개 중 3개") == true && message?.contains("꺼졌습니다") == true && phone.typed == 3 && phone.down.isEmpty && attempts.count == 1)
}
do {
    let phone = FakePhone(), attempts = fresh()
    let call = Screen(words: ["휴대전화", "밀어서 응답하기"], corner: [], sideways: false)
    let message = stopped { _ = try unlock(phone, attempts) { phone.screens = [call]; return code } }
    expect("a lit screen that is no longer the keypad before the first digit gets no digit and is not counted",
           message?.contains("6개 중 0개") == true && message?.contains("빈 비밀번호 화면이 아닙니다") == true && phone.typed == 0 && phone.isLit && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.lostAnswers = 3...3
    let message = stopped { _ = try unlock(phone, attempts) { code } }
    expect("an answer lost part-way stops it and says how many went in", message?.contains("6개 중 3개") == true && phone.typed == 3 && attempts.count == 1)
}
do {
    let phone = FakePhone(), attempts = fresh()
    (phone.unlocksAfter, phone.lostAnswers) = (6, 6...8)
    expect("answers lost after the last digit do not hide an unlock", try unlock(phone, attempts) { code } == "풀렸습니다." && attempts.count == 0)
}
do {
    let phone = FakePhone(), attempts = fresh()
    phone.lostAnswers = 6...99
    expect("no answer at all is not called locked", stopped { _ = try unlock(phone, attempts) { code } }?.contains("읽지 못했습니다") == true && attempts.count == 1)
}
do {
    let phone = FakePhone()
    let attempts = Attempts(file: folder.appendingPathComponent("missing/folder"))
    expect("no digit when the count cannot be written", stopped { _ = try unlock(phone, attempts) { code } } != nil && phone.typed == 0)
}

// The sign-in. What the text recognition read off the real screens (iOS 27.2.1, Korean), with a made-up app name.
func screen(_ lines: [(String, Double)]) -> Screen {
    Screen(words: lines.map(\.0), corner: [], sideways: false, spots: lines.map { Spot(text: $0.0, middle: CGPoint(x: 0.5, y: $0.1)) })
}
let behind = [("예시앱", 0.163), ("Apple로 로그인", 0.432), ("알림은 로그인하면 쓸 수 있습니다.", 0.479)]
let sentence = ("Apple 계정을 사용하여 예시앱에 로그인하십시오.", 0.717)
let sheet = screen(behind + [("Apple로 로그인", 0.639), sentence, ("홍길동", 0.815), ("로그인", 0.901)])
let faceID = screen(behind + [("Apple로 로그인", 0.639), sentence, ("홍길동", 0.815), ("Face ID", 0.956)])
let otherSheet = screen([("Apple로 로그인", 0.639), ("Apple 계정을 사용하여 다른앱에 로그인하십시오.", 0.717), ("로그인", 0.901)])
let title = screen([("암호로 계속하기", 0.235)])
let covered = screen([("메시지", 0.06), ("지금", 0.06), ("암호로 계속하기", 0.235)])
let signedIn = screen([("예시앱", 0.163), ("예약 알림", 0.381)])
let blank = screen([])
let banner = [("메시지", 0.07), ("지금", 0.07), ("내일 봐요", 0.09)]
let sheetLines = zip(sheet.spots.map(\.text), sheet.spots.map(\.middle.y)).map { ($0, Double($1)) }
let sheetWithStatusBar = screen([("11:13", 0.03), ("100", 0.04)] + sheetLines), sheetWithBanner = screen(banner + sheetLines)
let sheetUnderBanner = screen(banner + sheetLines.dropFirst(banner.count))
let sheetWithTitle = screen([("암호로 계속하기", 0.235)] + sheetLines)
let otherSheetWithText = screen([(sentence.0, 0.08), ("Apple로 로그인", 0.639), ("Apple 계정을 사용하여 다른앱에 로그인하십시오.", 0.717), ("로그인", 0.901)])
func saved(_ options: String) -> Data { Data(#"{"pluginConfigs":{"iphone-unlock@cc-plugin":{"options":\#(options)}}}"#.utf8) }
let app = try SignInApp(settings: saved(#"{"signin_bundle_id":"com.example.app","signin_app_name":"예시앱"}"#))
expect("the app comes from the user's saved options", app.bundle == "com.example.app" && app.name == "예시앱")
for (name, settings) in [("no settings", nil), ("no options", saved("{}")), ("no name", saved(#"{"signin_bundle_id":"com.example.app","signin_app_name":" "}"#)), ("no bundle id", saved(#"{"signin_app_name":"예시앱"}"#))] as [(String, Data?)] {
    expect("\(name): no app, so no sign-in", stopped { _ = try SignInApp(settings: settings) }?.contains("정해져 있지 않습니다") == true)
}

do {
    func installed(_ id: String, _ name: String) -> [String: Any] { ["bundleIdentifier": id, "name": name, "url": "file:///apps/\(id)/A.app/"] }
    func process(_ id: String, _ path: String = "A") -> [String: Any] { ["executable": "file:///apps/\(id)/A.app/\(path)"] }
    let own = installed("com.example.app", "Example"), twin = installed("com.example.app.dev", "Example"), other = installed("com.example.other", "Other")
    func up(_ apps: [[String: Any]], _ processes: [[String: Any]]) throws -> Bool { try runs("com.example.app", apps: apps, processes: processes) }
    expect("the app runs, beside another one", try up([own, other], [process("com.example.app"), process("com.example.other")]))
    expect("its widget alone is not the app", try !up([own], [process("com.example.app", "PlugIns/W.appex/W")]))
    expect("an app that is not installed does not run", try !up([other], [process("com.example.app")]))
    expect("a running app of the same name stops it", stopped { _ = try up([own, twin], [process("com.example.app"), process("com.example.app.dev")]) }?.contains("이름이 같은") == true)
    expect("so does one whose name differs in spaces or capitals only", stopped { _ = try up([own, installed("com.example.app.dev", "exam ple")], [process("com.example.app"), process("com.example.app.dev")]) } != nil)
    expect("an app of the same name that does not run is no matter", try up([own, twin], [process("com.example.app")]))
}

func openPhone(_ screens: [Screen]) -> FakePhone {
    let phone = FakePhone()
    (phone.isLocked, phone.isLit, phone.screens) = (false, true, screens)
    return phone
}
do {
    let phone = openPhone([sheet, sheetWithStatusBar] + Array(repeating: title, count: 9) + [faceID, signedIn]), attempts = fresh()
    var countAtFirstDigit = -1
    phone.onDigit = { if countAtFirstDigit < 0 { countAtFirstDigit = attempts.count } }
    let said = try signIn(phone, app, attempts, clock: { 0 }) { code }
    expect("signin: presses the sheet's button once, then types the passcode in order",
           phone.presses == [CGPoint(x: 0.5, y: 0.901)] && phone.log == [30, 31, 32, 33, 38, 39].map { "key \($0)" })
    expect("signin: counts the entry before the first digit and clears it once the app shows no sign-in", countAtFirstDigit == 1 && attempts.count == 0 && said.contains("사라졌습니다"))
}
let refusals: [(String, [Screen], Int, String)] = [
    ("another app's sheet", [otherSheet], 0, "보이지 않습니다"),
    ("another app's sheet under text that names the app", [otherSheetWithText, title], 0, "보이지 않습니다"),
    ("the app without the sheet", [screen(behind)], 0, "보이지 않습니다"),
    ("the sheet still at Face ID", [faceID], 0, "보이지 않습니다"),
    ("a passcode screen already up", [title], 0, "이미 떠 있습니다"),
    ("a passcode screen's title read together with the sheet", [sheetWithTitle, title], 0, "이미 떠 있습니다"),
    ("Face ID after the press", [sheet, faceID], 1, "Face ID"),
    ("another screen after the press", [sheet, signedIn, title], 1, "다른 화면"),
    ("a banner over the sheet after the press", [sheet, sheetWithBanner, title], 1, "다른 것이 떴습니다"),
    ("a banner in place of as many lines of the sheet", [sheet, sheetUnderBanner, title], 1, "다른 것이 떴습니다"),
    ("a picture without words after the press", [sheet, blank, title], 1, "다른 화면"),
    ("a banner over the passcode screen", [sheet, covered, title], 1, "다른 화면"),
    ("another app's sheet after the press", [sheet, otherSheet, title], 1, "다른 화면"),
]
for (name, screens, presses, words) in refusals {
    let phone = openPhone(screens), attempts = fresh()
    var read = false
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { 0 }) { read = true; return code } }
    expect("signin, \(name): no passcode read, no digit, not counted", message?.contains(words) == true && !read && phone.typed == 0 && phone.presses.count == presses && attempts.count == 0)
}
do {
    let phone = openPhone([sheet, sheet, title]), attempts = fresh()
    var time = 0.0
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { time += 4; return time }) { code } }
    expect("signin: a passcode screen that comes late gets no digit", message?.contains("6초") == true && phone.typed == 0 && attempts.count == 0)
}
do {
    let phone = openPhone([sheet, title]), attempts = fresh()
    var time = 0.0
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { time }) { time = 11; return code } }
    expect("signin: a wait after the passcode screen was read gets no digit and is not counted", message?.contains("10초") == true && message?.contains("6개 중 0개") == true && phone.typed == 0 && attempts.count == 0)
}
for (name, slowPicture, slowLockRead, typed, presses) in [("the sheet", 1, 0, 0, 0), ("the passcode screen before the first digit", 3, 0, 0, 1), ("the lock before the third digit", 0, 2, 2, 1)] {
    let phone = openPhone([sheet, title]), attempts = fresh()
    (phone.slowPicture, phone.slowLockRead) = (slowPicture, slowLockRead)
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { phone.time }) { code } }
    expect("signin: \(name) read too slowly stops it there", message?.contains("5초") == true && phone.typed == typed && phone.presses.count == presses && attempts.count == (typed > 0 ? 1 : 0))
}
for (name, change) in [("a banner", { $0.screens = [covered] }), ("a call", { $0.screens = [screen([("휴대전화", 0.1), ("밀어서 응답하기", 0.9)])] }),
                       ("a lock", { $0.isLocked = true }), ("a dark screen", { $0.isLit = false })] as [(String, (FakePhone) -> Void)] {
    let phone = openPhone([sheet, title]), attempts = fresh()
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { 0 }) { change(phone); return code } }
    expect("signin: \(name) right before the first digit gets no digit and is not counted", message?.contains("6개 중 0개") == true && phone.typed == 0 && attempts.count == 0)
}
for (name, change) in [("a banner", { $0.screens = [covered] }), ("another screen", { $0.screens = [signedIn] }), ("a lock", { $0.isLocked = true })] as [(String, (FakePhone) -> Void)] {
    let phone = openPhone([sheet, title]), attempts = fresh()
    phone.onDigit = { if phone.typed == 2 { change(phone) } }
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { 0 }) { code } }
    expect("signin: \(name) part-way gets no further digit and stays counted", message?.contains("6개 중 3개") == true && phone.typed == 3 && phone.down.isEmpty && attempts.count == 1)
}
for (name, after, lost, accepted) in [("one screen without the button, then the button", [signedIn, screen(behind)], 0, false),
                                      ("the button worded otherwise", [screen([("예시앱", 0.163), ("Apple로 계속하기", 0.432)])], 0, false),
                                      ("an English button", [screen([("예시앱", 0.163), ("Continue with Apple", 0.432)])], 0, false),
                                      ("a plain button", [screen([("예시앱", 0.163), ("로그인", 0.432)])], 0, false),
                                      ("Apple's sheet read in part", [screen([("예시앱", 0.163), sentence, ("홍길동", 0.815)])], 0, false),
                                      ("two screens without the button, a picture lost between them", [signedIn, signedIn, screen(behind)], 10, true)] as [(String, [Screen], Int, Bool)] {
    let phone = openPhone([sheet] + Array(repeating: title, count: 7) + after), attempts = fresh()
    phone.lostPicture = lost
    let message = stopped { _ = try signIn(phone, app, attempts, clock: { 0 }) { code } }
    expect("signin, after the entry, \(name): \(accepted ? "accepted" : "a failure that stays counted")", (message == nil) == accepted && phone.typed == 6 && attempts.count == (accepted ? 0 : 1))
}
for (name, change, words) in [("a locked iPhone", { $0.isLocked = true }, "잠겨"), ("a dark screen", { $0.isLit = false }, "꺼져"), ("an app that is not running", { $0.runs = false }, "떠 있지")] as [(String, (FakePhone) -> Void, String)] {
    let phone = openPhone([sheet, title])
    change(phone)
    let message = stopped { _ = try signIn(phone, app, fresh(), clock: { 0 }) { code } }
    expect("signin, \(name): nothing pressed or typed", message?.contains(words) == true && phone.presses.isEmpty && phone.typed == 0)
}
do {
    let attempts = fresh()
    func fail(_ after: Screen) -> (String, FakePhone) {
        let phone = openPhone([sheet] + Array(repeating: title, count: 7) + [after])
        return (stopped { _ = try signIn(phone, app, attempts, clock: { 0 }) { code } } ?? "", phone)
    }
    let (refused, phone) = fail(title)
    expect("signin: a passcode screen that stays is a failure, with no second entry", refused.contains("그대로") && phone.typed == 6 && attempts.count == 1)
    expect("signin: a closed sheet with the app's sign-in button still there is a failure", fail(screen(behind)).0.contains("제목이 더는 읽히지 않지만") && attempts.count == 2)
    let open = FakePhone()
    open.isLocked = false
    _ = try unlock(open, attempts) { code }
    expect("an iPhone found unlocked does not clear the sign-in's failures", attempts.count == 2)
    let locked = FakePhone()
    _ = stopped { _ = try unlock(locked, attempts) { code } }
    let more = openPhone([sheet, title])
    let message = stopped { _ = try signIn(more, app, attempts, clock: { 0 }) { code } }
    expect("unlock and signin share one count and one limit", attempts.count == 3 && message?.contains("check를 실행하면") == true && more.presses.isEmpty)
    attempts.clear()
    expect("clearing leaves the sign-in's two", attempts.count == 2)
    let good = FakePhone()
    good.unlocksAfter = 6
    _ = try unlock(good, attempts) { code }
    expect("an accepted entry clears both", attempts.count == 0)
}
do {
    let phone = openPhone([sheet] + Array(repeating: title, count: 7) + [signedIn]), attempts = fresh()
    try attempts.add()
    try attempts.add(signIn: true)
    _ = try signIn(phone, app, attempts, clock: { 0 }) { code }
    attempts.clear()
    expect("signin: one that goes through leaves earlier failures of both kinds", attempts.count == 1)
}
do {
    let phone = openPhone([sheet] + Array(repeating: title, count: 7) + [signedIn]), attempts = fresh()
    try attempts.add()
    _ = try signIn(phone, app, attempts, clock: { 0 }) { code }
    expect("signin: one that goes through leaves the Lock Screen's failure", attempts.count == 1)
}
do {
    let attempts = fresh()
    for _ in 1...3 { try attempts.add(signIn: true) }
    try "x".write(to: attempts.file, atomically: true, encoding: .utf8)
    attempts.clear()
    expect("clearing an unreadable Lock Screen count leaves the sign-in's failures", attempts.count == 3)
    try attempts.add()
    try FileManager.default.removeItem(at: attempts.file)       // what an older version does on an unlocked iPhone
    let message = stopped { try attempts.requireRoom() }
    expect("three sign-in failures outlive that, and the message names their file", attempts.count == 3 && message?.contains("'\(attempts.signInFile.path)' 파일을 직접 지우면") == true)
    try "x".write(to: attempts.signInFile, atomically: true, encoding: .utf8)
    expect("an unreadable sign-in count counts as the limit", attempts.count == 3)
}

print(failed == 0 ? "all passed" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
