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
        return isLocked
    }
    func lit() -> Bool { isLit }
    func pressHome() { isLit = true; log.append("home") }
    func screen() -> Screen {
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

print(failed == 0 ? "all passed" : "\(failed) failed")
exit(failed == 0 ? 0 : 1)
