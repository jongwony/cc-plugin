// iphone-unlock: the commands. What each one may do is in the README.
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
let usage = """
iphone-unlock store <UDID>                            비밀번호를 키체인에 저장 (터미널에서 직접)
iphone-unlock check                                   비밀번호 화면까지만 띄워 봄. 숫자는 넣지 않음
iphone-unlock unlock [<UDID>]                         비밀번호를 한 번 넣음. UDID를 주면 저장된 iPhone이 그 iPhone일 때만
iphone-unlock button --device <StableID> [--minutes N]  푸시 버튼을 보내고, 그 기기가 누르면 한 번 넣음 (ntfy 토픽은 stdin)
iphone-unlock version                                 이 도구를 빌드한 플러그인의 버전
"""

let state = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/iphone-unlock")
func attempts(_ udid: String) -> Attempts { Attempts(file: state.appendingPathComponent(udid.filter { $0.isLetter || $0.isNumber || $0 == "-" } + ".failures")) }

/// One run at a time, whichever way it was started. The lock goes with the process.
func takeTurn() throws {
    try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let fd = open(state.appendingPathComponent("run.lock").path, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
    guard fd >= 0, flock(fd, LOCK_EX | LOCK_NB) == 0 else { throw Stop("다른 iphone-unlock 실행이 진행 중입니다.") }
}

/// `expected`: the phone the yes or the button was for; another one may have been stored since.
func unlockOnce(expected: String? = nil) async throws -> String {
    try takeTurn()
    let udid = try Secret.udid()
    guard expected == nil || expected == udid else { throw Stop("저장된 iPhone이 풀기로 한 iPhone과 달라 아무것도 하지 않았습니다.") }
    let phone = try await USBPhone.connect(udid)
    return try unlock(phone, attempts(udid)) { try Secret.passcode(udid) }
}

func button(device: String, minutes: Double) async throws -> Int32 {
    let topic = (readLine() ?? "").trimmingCharacters(in: .whitespaces)
    guard topic.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil else { throw Stop("stdin으로 받은 ntfy 토픽이 올바르지 않습니다.") }
    let udid = try Secret.udid()
    try USBPhone.attached(udid)
    guard let locked = try USBPhone.lockState(udid)["passcodeRequired"] as? Bool else { throw Stop("iPhone의 잠금 상태를 읽지 못했습니다. 푸시를 보내지 않았습니다.") }
    guard locked else { throw Stop("iPhone이 이미 풀려 있어 푸시를 보내지 않았습니다.") }
    try attempts(udid).requireRoom()
    Screen.warmUp()
    let here = try Tailnet(presser: device)

    var gate = Gate(nonce: Gate.newNonce(), device: device)
    let listener = try Listener(port: Listener.buttonPort), push = Push(topic: topic), end = Date(timeIntervalSinceNow: minutes * 60)
    let clock = DateFormatter()
    (clock.timeZone, clock.dateFormat) = (TimeZone(identifier: "Asia/Seoul"), "HH:mm")
    try await push.send("시험 iPhone 잠금 풀기", "누르면 Mac이 시험 iPhone의 잠금 화면에 저장된 비밀번호를 한 번 넣습니다. \(clock.string(from: end))까지 한 번만 듣습니다. 이 기기의 Tailscale이 켜져 있어야 합니다.",
                        priority: 4, button: "http://\(here.address):\(listener.port)/\(gate.nonce)")
    print("푸시를 보냈습니다. \(clock.string(from: end))(KST)까지 누름을 기다립니다.")

    guard listener.waitForPress(&gate, until: end, peer: Tailnet.device(from:)) else {
        try? await push.send("잠금 풀기 버튼 만료", "누름이 닿지 않아 버튼을 닫았습니다.", priority: 1)
        print("시간이 지나 버튼을 닫았습니다. 이 Mac에 닿은 누름은 없었습니다.")
        return 3
    }
    let outcome: (text: String, ok: Bool)
    do { outcome = (try await unlockOnce(expected: udid), true) } catch { outcome = (describe(error), false) }
    try? await push.send(outcome.ok ? "시험 iPhone 풀림" : "시험 iPhone 못 풂", outcome.text, priority: outcome.ok ? 2 : 4)
    print("버튼이 눌렸습니다. \(outcome.text)")
    return outcome.ok ? 0 : 1
}

func describe(_ error: Error) -> String { (error as? Stop)?.message ?? "예상하지 못한 오류로 멈췄습니다(\((error as NSError).domain) \((error as NSError).code))." }

let words = Array(CommandLine.arguments.dropFirst())
do {
    switch (words.first, words.count) {
    case ("store", 2):
        try takeTurn()
        try Secret.store(words[1])
        print("키체인에 저장했습니다.")
    case ("check", 1):
        try takeTurn()
        let udid = try Secret.udid()
        if try reachPasscodeScreen(await USBPhone.connect(udid)) {
            print("비밀번호 화면이 떴고 칸이 비어 있습니다. 숫자는 넣지 않았습니다.")
        } else {
            attempts(udid).clear()
            print("iPhone이 풀려 있습니다.")
        }
    case ("unlock", 1), ("unlock", 2):
        print(try await unlockOnce(expected: words.dropFirst().first))
    case ("version", 1):
        print(pluginVersion)
    case ("button", 3), ("button", 5):
        let minutes = words.count == 5 ? (words[3] == "--minutes" ? Double(words[4]) : nil) : 30
        guard words[1] == "--device", let minutes, (1...720).contains(minutes) else { fallthrough }
        exit(try await button(device: words[2], minutes: minutes))
    default:
        print(usage)
        exit(2)
    }
} catch {
    print(describe(error))
    exit(1)
}
