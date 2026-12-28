// iphone-unlock: the commands. What each one may do is in the README.
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)
let usage = """
iphone-unlock store <UDID>                            비밀번호를 키체인에 저장 (터미널에서 직접)
iphone-unlock check                                   비밀번호 화면까지만 띄워 봄. 숫자는 넣지 않음
iphone-unlock unlock [<UDID>]                         비밀번호를 한 번 넣음. UDID를 주면 저장된 iPhone이 그 iPhone일 때만
iphone-unlock signin <UDID> <bundle id> <앱 이름>     설정해 둔 앱의 Apple 로그인 시트에서 로그인을 누르고, 바로 뜬 암호 화면에 비밀번호를 한 번 넣음. 저장된 iPhone과 설정해 둔 앱의 두 값이 준 값과 같을 때만
iphone-unlock version                                 이 도구를 빌드한 플러그인의 버전
"""

let state = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/iphone-unlock")
func attempts(_ udid: String) -> Attempts { Attempts(file: state.appendingPathComponent(udid.filter { $0.isLetter || $0.isNumber || $0 == "-" } + ".failures")) }

/// Where Claude Code keeps the options the user set for this plugin.
let settings = (ProcessInfo.processInfo.environment["CLAUDE_CONFIG_DIR"].flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0) }
    ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude")).appendingPathComponent("settings.json")

/// One run at a time, whichever way it was started. The lock goes with the process.
func takeTurn() throws {
    try FileManager.default.createDirectory(at: state, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    let fd = open(state.appendingPathComponent("run.lock").path, O_RDWR | O_CREAT | O_CLOEXEC, 0o600)
    guard fd >= 0, flock(fd, LOCK_EX | LOCK_NB) == 0 else { throw Stop("다른 iphone-unlock 실행이 진행 중입니다.") }
}

/// `expected`: the phone the yes was for; another one may have been stored since.
func unlockOnce(expected: String? = nil) async throws -> String {
    try takeTurn()
    let udid = try Secret.udid()
    guard expected == nil || expected == udid else { throw Stop("저장된 iPhone이 풀기로 한 iPhone과 달라 아무것도 하지 않았습니다.") }
    let phone = try await USBPhone.connect(udid)
    return try unlock(phone, attempts(udid)) { try Secret.passcode(udid) }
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
    case ("signin", 4):
        try takeTurn()
        let app = try SignInApp(settings: try? Data(contentsOf: settings)), udid = try Secret.udid()
        guard words[1] == udid else { throw Stop("저장된 iPhone이 로그인하기로 한 iPhone과 달라 아무것도 하지 않았습니다.") }
        guard words[2] == app.bundle, words[3] == app.name else { throw Stop("설정해 둔 앱이 로그인하기로 한 앱과 달라 아무것도 하지 않았습니다.") }
        print(try signIn(await USBPhone.connect(udid, touch: true), app, attempts(udid)) { try Secret.passcode(udid) })
    case ("version", 1):
        print(pluginVersion)
    default:
        print(usage)
        exit(2)
    }
} catch {
    print(describe(error))
    exit(1)
}
