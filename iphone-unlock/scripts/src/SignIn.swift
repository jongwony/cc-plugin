// The sign-in sequence: one app's "Sign in with Apple", confirmed with the passcode. Knows no device or Keychain.
import Foundation

/// The one app the sign-in serves: the plugin options signin_bundle_id and signin_app_name, read from the settings
/// the user saved. No argument chooses it.
struct SignInApp {
    let bundle: String, name: String

    init(settings: Data?) throws {
        let all = settings.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
        let plugin = (all?["pluginConfigs"] as? [String: Any])?["iphone-unlock@cc-plugin"] as? [String: Any]
        func option(_ key: String) -> String { ((plugin?["options"] as? [String: Any])?[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
        (bundle, name) = (option("signin_bundle_id"), option("signin_app_name"))
        guard !bundle.isEmpty, !squeezed(name).isEmpty else {
            throw Stop("로그인할 앱이 정해져 있지 않습니다. 플러그인 설정값 signin_bundle_id와 signin_app_name을 넣으세요. 아무것도 누르지 않았습니다.")
        }
    }
}

/// Whether the app itself runs, not only its widget. `apps` and `processes` are devicectl's listings. Stops where another
/// running app has the same name: Apple's sheet could be that one's, and devicectl does not say which app is in front.
func runs(_ bundle: String, apps: [[String: Any]], processes: [[String: Any]]) throws -> Bool {
    let executables = processes.compactMap { $0["executable"] as? String }
    func isUp(_ app: [String: Any]) -> Bool {
        guard let url = app["url"] as? String, !url.isEmpty else { return false }
        return executables.contains { $0.hasPrefix(url) && !$0.dropFirst(url.count).contains("/") }
    }
    func isIt(_ app: [String: Any]) -> Bool { app["bundleIdentifier"] as? String == bundle }
    let own = apps.filter(isIt)
    guard own.count == 1, isUp(own[0]) else { return false }
    func name(_ app: [String: Any]) -> String { squeezed(app["name"] as? String ?? "") }
    if apps.contains(where: { !isIt($0) && name($0) == name(own[0]) && isUp($0) }) {
        throw Stop("이름이 같은 다른 앱도 떠 있어 어느 앱의 로그인인지 가릴 수 없습니다. 그 앱을 끝내고 다시 하세요. 아무 숫자도 넣지 않았습니다.")
    }
    return true
}

func squeezed(_ text: String) -> String { text.filter { !$0.isWhitespace }.lowercased() }

extension Screen {
    private var plain: [String] { words.map(squeezed) }
    /// The lines of the half that Apple's sheet stands in: a banner's text or the page's behind it is no part of the sheet.
    private var lower: String { spots.filter { $0.middle.y > 0.5 }.map { squeezed($0.text) }.joined() }

    /// The middle of the button on Apple's sheet that names the app; nil on any other screen.
    func signInButton(_ app: SignInApp) -> CGPoint? {
        guard !sideways, lower.contains("apple계정을사용하여\(squeezed(app.name))에로그인하십시오") else { return nil }
        let buttons = spots.filter { squeezed($0.text) == "로그인" && $0.middle.y > 0.8 }
        return buttons.count == 1 ? buttons[0].middle : nil
    }

    func isFaceIDSheet(_ app: SignInApp) -> Bool { plain.contains("faceid") && lower.contains("\(squeezed(app.name))에로그인하십시오") }

    /// iOS leaves the field and the keypad out of screenshots: the title is all there is to read.
    var isSignInPasscode: Bool { !sideways && plain == ["암호로계속하기"] }
    var hasSignInPasscodeTitle: Bool { plain.contains("암호로계속하기") }

    /// The app under its own name, with neither the app's own button ("Apple로 …", "… with Apple", "로그인") nor Apple's sheet left.
    func showsNoSignIn(_ app: SignInApp) -> Bool {
        plain.contains(squeezed(app.name)) && !["apple로", "withapple", "apple계정을사용하여"].contains(where: plain.joined().contains) && !plain.contains("로그인") && !hasSignInPasscodeTitle
    }

    /// Whether the lines stand where they stood in the other picture. The words are left out: a dimmed line reads differently
    /// from one picture to the next. So is the status bar, which comes and goes over the sheet.
    func hasLines(of other: Screen) -> Bool {
        func heights(_ screen: Screen) -> [CGFloat] { screen.spots.map(\.middle.y).filter { $0 > 0.05 } }
        let mine = heights(self), its = heights(other)
        return mine.count == its.count && zip(mine, its).allSatisfy { abs($0 - $1) < 0.01 }
    }
}

/// One entry, into the passcode screen that this run's own press on Apple's sheet opened. `clock` is in seconds
/// and goes on while the Mac sleeps.
func signIn(_ phone: Phone, _ app: SignInApp, _ attempts: Attempts, clock: () -> Double = { Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1e9 }, passcode: () throws -> [UInt8]) throws -> String {
    let nothing = "아무 숫자도 넣지 않았습니다."
    /// Right before the press and before each digit: the calls after a picture can stall, and the Mac can sleep.
    func requireFresh(_ taken: Double) throws { guard clock() - taken <= 5 else { throw Stop("화면을 읽기 시작한 지 5초가 넘어, 그 사이에 화면이 바뀌었을 수 있습니다.") } }
    guard try !phone.locked() else { throw Stop("iPhone이 잠겨 있습니다. 먼저 잠금을 푸세요. \(nothing)") }
    try attempts.requireRoom()
    guard try phone.running(app.bundle) else { throw Stop("\(app.name) 앱이 떠 있지 않습니다. \(nothing)") }
    guard try phone.lit() else { throw Stop("iPhone 화면이 꺼져 있습니다. \(nothing)") }
    let taken = clock(), sheet = try phone.screen()
    guard let button = sheet.signInButton(app) else {
        if sheet.hasSignInPasscodeTitle { throw Stop("암호 화면이 이미 떠 있습니다. 이 실행이 연 화면이 아니라서 쓰지 않습니다. X로 닫고 다시 하세요. \(nothing)") }
        throw Stop("\(app.name)의 Apple 로그인 시트와 그 안의 로그인 단추가 보이지 않습니다. \(nothing)")
    }
    try requireFresh(taken)
    let pressed = clock()
    try phone.press(button)
    while true {
        phone.pause(0.5)
        let now = try phone.screen()
        guard clock() - pressed <= 6 else { throw Stop("로그인 단추를 누른 뒤 6초 안에 암호 화면을 확인하지 못했습니다. 늦게 뜬 암호 화면은 X로 닫으세요. \(nothing)") }
        if now.isSignInPasscode { break }
        if now.isFaceIDSheet(app) { throw Stop("Apple 시트가 Face ID로 얼굴을 찾고 있습니다. Face ID 표시를 한 번 눌러 로그인 단추가 돌아온 뒤 다시 하세요. \(nothing)") }
        guard now.signInButton(app) != nil, now.hasLines(of: sheet) else { throw Stop("로그인 단추를 누른 뒤 암호 화면이 아닌 다른 화면이 나왔거나 시트 위에 다른 것이 떴습니다. \(nothing)") }
    }
    let digits = try passcode()
    var failures: String { "이어진 실패 \(attempts.count)/\(Attempts.limit)번." }
    var typed = 0
    do {
        for digit in digits {
            let taken = clock(), now = try phone.screen()       // slow: the lock and the light are read after it, right before the key
            guard now.isSignInPasscode else { throw Stop("\(app.name) 로그인의 암호 화면이 아니거나 그 위에 다른 것이 떴습니다.") }
            guard try !phone.locked() else { throw Stop("iPhone이 잠겼습니다.") }
            guard try phone.lit() else { throw Stop("iPhone 화면이 꺼졌습니다.") }
            try requireFresh(taken)
            if typed == 0 {
                guard clock() - pressed <= 10 else { throw Stop("로그인 단추를 누른 지 10초가 지났습니다. 암호 화면은 X로 닫으세요.") }
                try attempts.add(signIn: true)
            }
            try tap(phone, digit)
            typed += 1
            phone.pause(0.15)
        }
    } catch let error as KeyUp {
        throw Stop("숫자 \(digits.count)개 중 \(typed)개를 넣었고, 한 개는 눌린 뒤 떼지 못해 들어갔는지 모릅니다. \(error.message) \(failures)")
    } catch {
        throw Stop("숫자 \(digits.count)개 중 \(typed)개를 넣고 멈췄습니다. \((error as? Stop)?.message ?? "알 수 없는 오류입니다.") \(failures)")
    }
    var last: Screen?, inRow = 0        // one screen can be misread, or caught between two
    for _ in 1...8 {
        phone.pause(1)
        guard let now = try? phone.screen() else { continue }       // one lost picture says nothing about the entry
        last = now
        guard now.showsNoSignIn(app), (try? phone.running(app.bundle)) == true, (try? phone.locked()) == false else { inRow = 0; continue }
        inRow += 1
        if inRow == 2 {
            attempts.takeBackSignIn()
            return "숫자를 모두 넣었고 \(app.name) 화면에서 로그인 단추가 사라졌습니다. 로그인이 되었는지는 앱과 서버에서 확인하세요."
        }
    }
    let state = last == nil ? "화면을 읽지 못했습니다." : last!.hasSignInPasscodeTitle ? "암호 화면이 그대로입니다." : "암호 화면의 제목이 더는 읽히지 않지만, \(app.name)에 로그인된 화면인지 확인하지 못했습니다."
    throw Stop("숫자를 모두 넣었지만 \(state) \(failures)")
}
