// The unlock sequence and the failure count. Knows no device or Keychain, so tests run it on a fake phone.
import CoreGraphics
import Foundation

/// Why a run stopped. The message is shown to the user; it never holds the passcode.
struct Stop: Error { let message: String; init(_ message: String) { self.message = message } }

protocol Phone {
    func locked() throws -> Bool
    func lit() throws -> Bool
    func pressHome() throws
    func screen() throws -> Screen
    func key(_ usage: UInt16, down: Bool) throws
    func pause(_ seconds: Double)
    func press(_ point: CGPoint) throws             // one finger, 0...1 from the top left
    func running(_ bundle: String) throws -> Bool
}

/// Failed entries in a row, counted together: one small file per phone for the Lock Screen, one for the sign-in.
/// An unreadable file counts as the limit.
struct Attempts {
    static let limit = 3
    let file: URL
    var signInFile: URL { file.appendingPathExtension("signin") }

    var count: Int { failures(file) + failures(signInFile) }

    private func failures(_ file: URL) -> Int {
        guard FileManager.default.fileExists(atPath: file.path) else { return 0 }
        guard let text = try? String(contentsOf: file, encoding: .utf8), let n = Int(text), (0...99).contains(n) else { return Self.limit }
        return n
    }

    func requireRoom() throws {
        if failures(signInFile) >= Self.limit {
            throw Stop("로그인 화면의 비밀번호 입력이 \(Self.limit)번 이어서 실패해 멈췄습니다. iPhone에 비밀번호를 직접 넣어 맞는 것을 확인한 뒤 '\(signInFile.path)' 파일을 직접 지우면 다시 쓸 수 있습니다. 저장된 비밀번호가 틀렸다면 그 전에 store로 다시 저장하세요.")
        }
        if count >= Self.limit {
            throw Stop("비밀번호 입력이 \(Self.limit)번 이어서 실패해 멈췄습니다. iPhone을 직접 푼 뒤 check를 실행하면 다시 쓸 수 있습니다. 저장된 비밀번호가 틀렸다면 그 전에 store로 다시 저장하세요.")
        }
    }

    /// Reaches the disk before the first digit is typed, so a crash part-way counts as a failure.
    func add(signIn: Bool = false) throws {
        let file = signIn ? signInFile : file
        try write(failures(file) + 1, to: file)
    }

    private func write(_ n: Int, to file: URL) throws {
        let temporary = file.appendingPathExtension("new")
        let fd = open(temporary.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
        guard fd >= 0 else { throw Stop("시도 횟수를 기록하지 못해 입력하지 않았습니다.") }
        let bytes = Array(String(n).utf8)
        let written = Foundation.write(fd, bytes, bytes.count) == bytes.count && fsync(fd) == 0
        close(fd)
        guard written, rename(temporary.path, file.path) == 0 else { throw Stop("시도 횟수를 기록하지 못해 입력하지 않았습니다.") }
    }

    /// An iPhone found unlocked clears the Lock Screen's failures only: the sign-in fails on an unlocked iPhone.
    /// `entered`: the iPhone opened on this tool's own entry, which clears both.
    func clear(entered: Bool = false) {
        for file in entered ? [file, signInFile] : [file] { try? FileManager.default.removeItem(at: file) }
    }

    /// After a sign-in that seems to have gone through: the app's screen speaks for that entry only, so earlier failures stay.
    func takeBackSignIn() {
        let n = failures(signInFile) - 1
        if n > 0 { try? write(n, to: signInFile) } else { try? FileManager.default.removeItem(at: signInFile) }
    }
}

/// `details` (devicectl's device info) is the phone whose hardware UDID is `udid`, not one a name or another identifier reaches.
func isHardware(_ details: [String: Any], _ udid: String) -> Bool {
    (details["hardwareProperties"] as? [String: Any])?["udid"] as? String == udid
}

/// Brings up an empty passcode screen. Returns false when the phone turned out to be unlocked.
func reachPasscodeScreen(_ phone: Phone) throws -> Bool {
    guard try phone.locked() else { return false }
    if try phone.lit(), try phone.screen().isEmptyPasscodeScreen() { return true }
    for _ in 1...2 {
        if try !phone.lit() {                       // dark: the first Home only lights the Lock Screen
            try phone.pressHome()
            phone.pause(1.2)
        }
        try phone.pressHome()
        for _ in 1...4 {                            // the keypad follows within about 6 s, after Face ID has looked
            phone.pause(0.7)
            guard try phone.locked() else { return false }
            guard try phone.lit() else { break }
            if try phone.screen().isEmptyPasscodeScreen() { return true }
        }
    }
    throw Stop("홈 버튼을 눌렀지만 비밀번호 화면이 나오지 않았습니다. 아무 숫자도 넣지 않았습니다. 여러 번 틀려 iPhone이 입력을 막아 둔 상태일 수도 있습니다.")
}

/// One entry. `passcode` is called only once the passcode screen has passed its checks.
func unlock(_ phone: Phone, _ attempts: Attempts, passcode: () throws -> [UInt8]) throws -> String {
    guard try phone.locked() else { attempts.clear(); return "이미 풀려 있습니다. 아무것도 누르지 않았습니다." }
    try attempts.requireRoom()
    guard try reachPasscodeScreen(phone) else { attempts.clear(); return "숫자를 넣기 전에 iPhone이 풀렸습니다." }
    let digits = try passcode()
    var failures: String { "이어진 실패 \(attempts.count)/\(Attempts.limit)번." }
    var typed = 0
    do {
        for digit in digits {
            let ready = try typed > 0 || phone.screen().isEmptyPasscodeScreen()     // slow: the lock and the light are read after it, right before the key
            guard try phone.locked() else { attempts.clear(); return "숫자 \(typed)개를 넣은 뒤 iPhone이 풀려 나머지는 넣지 않았습니다." }
            guard ready else { throw Stop("빈 비밀번호 화면이 아닙니다.") }
            guard try phone.lit() else { throw Stop("iPhone 화면이 꺼졌습니다.") }
            if typed == 0 { try attempts.add() }
            try tap(phone, digit)
            typed += 1
            phone.pause(0.15)
        }
    } catch let error as KeyUp {
        throw Stop("숫자 \(digits.count)개 중 \(typed)개를 넣었고, 한 개는 눌린 뒤 떼지 못해 들어갔는지 모릅니다. \(error.message) \(failures)")
    } catch {
        throw Stop("숫자 \(digits.count)개 중 \(typed)개를 넣고 멈췄습니다. \((error as? Stop)?.message ?? "알 수 없는 오류입니다.") \(failures)")
    }
    var answered = false
    for _ in 1...8 {
        phone.pause(0.5)
        guard let locked = try? phone.locked() else { continue }        // one lost answer says nothing about the entry
        if !locked { attempts.clear(entered: true); return "풀렸습니다." }
        answered = true
    }
    throw Stop("숫자를 모두 넣었지만 \(answered ? "아직 잠겨 있습니다." : "풀렸는지 읽지 못했습니다.") \(failures)")
}

/// A key went down and its release failed: the digit may have gone in.
struct KeyUp: Error { let message = "키 입력을 보내지 못했습니다." }

/// Presses one digit key and lifts it whatever happens in between.
func tap(_ phone: Phone, _ digit: UInt8) throws {
    let usage: UInt16 = digit == 0 ? 0x27 : 0x1D + UInt16(digit)    // HID keyboard page: 1...9 are 0x1E...0x26, 0 is 0x27
    do { try phone.key(usage, down: true) } catch {
        try? phone.key(usage, down: false)
        throw Stop("키 입력을 보내지 못했습니다.")
    }
    phone.pause(0.06)
    do { try phone.key(usage, down: false) } catch {
        try? phone.key(usage, down: false)
        throw KeyUp()
    }
}
