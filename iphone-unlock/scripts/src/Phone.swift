// The real iPhone. Reads go through Xcode's devicectl; Home and digit keys through the private CoreDevice framework.
import CoreDevice
import Foundation
import ImageIO

struct USBPhone: Phone {
    let udid: String
    private let button: any HIDButton
    private let keyboard: any HIDKeyboard
    private let finger: (any HIDDigitizer)?         // for the sign-in only
    private let assertion: DeviceUsageAssertion     // held while in use: keeps the phone's developer services up

    static func connect(_ udid: String, touch: Bool = false) async throws -> USBPhone {
        let id = try attached(udid)
        Screen.warmUp()
        let manager = DeviceManager.shared
        await manager.awaitFullInitialization()
        for _ in 1...40 {
            if let device = manager.devices[id],
               let assertion = try? await device.acquireDeviceUsageAssertion(
                   withReason: "iphone-unlock", options: UsageAssertionOptions(requiredPreparedness: .developerDiskImageServicesEnabled)),
               let button = try? await device.getImplementation(for: .hid.button),
               let keyboard = try? await device.getImplementation(for: .hid.keyboard) {
                let finger = touch ? try? await device.getImplementation(for: .hid.digitizer) : nil
                if touch, finger == nil { try await Task.sleep(for: .milliseconds(250)); continue }
                try attached(udid)      // again: connecting takes time, and the cable may have dropped
                for signal in [SIGINT, SIGTERM, SIGHUP] { Foundation.signal(signal, SIG_IGN) }     // no key may stay down
                return USBPhone(udid: udid, button: button, keyboard: keyboard, finger: finger, assertion: assertion)
            }
            try await Task.sleep(for: .milliseconds(250))
        }
        throw Stop("iPhone의 버튼·키 입력 기능을 열지 못했습니다. USB 연결과 개발자 모드를 확인하세요.")
    }

    /// Stops unless the phone whose hardware UDID is `udid` is on USB. Returns the identifier CoreDevice knows it by.
    @discardableResult
    private static func attached(_ udid: String) throws -> UUID {
        let details = try devicectl(["device", "info", "details", "--device", udid])
        guard let id = (details["identifier"] as? String).flatMap(UUID.init) else { throw Stop("devicectl이 iPhone의 식별자를 주지 않았습니다.") }
        guard (details["connectionProperties"] as? [String: Any])?["transportType"] as? String == "wired" else {
            throw Stop("iPhone이 USB로 연결되어 있지 않습니다. 아무것도 누르지 않았습니다.")
        }
        guard isHardware(details, udid) else {
            throw Stop("저장된 UDID가 연결된 iPhone의 하드웨어 UDID와 다릅니다. 플러그인 설정값 device_udid를 xcrun devicectl list devices가 (UDID)로 표시하는 값으로 바꾸고, 같은 값으로 store를 다시 실행하세요. 아무것도 누르지 않았습니다.")
        }
        return id
    }

    func locked() throws -> Bool {
        guard let locked = try Self.devicectl(["device", "info", "lockState", "--device", udid])["passcodeRequired"] as? Bool else { throw Stop("iPhone의 잠금 상태를 읽지 못했습니다.") }
        return locked
    }

    func lit() throws -> Bool { try Self.devicectl(["device", "info", "displays", "--device", udid])["backlightState"] as? String == "activeOn" }

    func pressHome() throws {
        defer { button.sendBarrier() }
        do {
            try button.sendCustomButton(usagePage: 0x0C, usageCode: 0x40, state: .down)
            pause(0.06)
            try button.sendCustomButton(usagePage: 0x0C, usageCode: 0x40, state: .up)
        } catch {
            try? button.sendCustomButton(usagePage: 0x0C, usageCode: 0x40, state: .up)
            throw Stop("홈 버튼을 보내지 못했습니다.")
        }
    }

    func key(_ usage: UInt16, down: Bool) throws {
        defer { keyboard.sendBarrier() }
        try keyboard.send(key: HIDKeyboardUsageCode(rawValue: usage), state: down ? .down : .up)
    }

    func press(_ point: CGPoint) throws {
        guard let finger else { throw Stop("화면을 누르는 기능을 열지 않았습니다.") }
        defer { finger.sendBarrier() }
        func send(_ type: DigitizerEventType) throws { try finger.send(pointOne: point, pointTwo: nil, eventType: type, edge: .none, target: .mainScreen) }
        do {
            try send(.start)
            pause(0.08)
            try send(.end)
        } catch {
            try? send(.end)
            throw Stop("화면을 누르지 못했습니다.")
        }
    }

    /// Whether the app itself runs, not only its widget.
    func running(_ bundle: String) throws -> Bool {
        let apps = try Self.devicectl(["device", "info", "apps", "--device", udid, "--bundle-id", bundle])["apps"] as? [[String: Any]] ?? []
        guard apps.count == 1, apps[0]["bundleIdentifier"] as? String == bundle, let url = apps[0]["url"] as? String else { return false }
        let processes = try Self.devicectl(["device", "info", "processes", "--device", udid])["runningProcesses"] as? [[String: Any]] ?? []
        return processes.contains { ($0["executable"] as? String).map { $0.hasPrefix(url) && !$0.dropFirst(url.count).contains("/") } == true }
    }

    /// The screenshot lives in a private folder only until it is in memory.
    func screen() throws -> Screen {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("iphone-unlock-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent("screen.png")
        _ = try run(["/usr/bin/xcrun", "devicectl", "device", "capture", "screenshot", "--device", udid, "--destination", file.path, "--quiet"])
        guard let data = try? Data(contentsOf: file), let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw Stop("iPhone 화면을 찍지 못했습니다.") }
        return try Screen.read(image)
    }

    func pause(_ seconds: Double) { usleep(UInt32(seconds * 1_000_000)) }

    private static func devicectl(_ arguments: [String]) throws -> [String: Any] {
        let output = try run(["/usr/bin/xcrun", "devicectl"] + arguments + ["--quiet", "--json-output", "-"])
        guard let result = (try? JSONSerialization.jsonObject(with: output) as? [String: Any])?["result"] as? [String: Any] else {
            throw Stop("iPhone에서 답을 받지 못했습니다. USB 연결을 확인하세요.")
        }
        return result
    }
}

/// Runs a command and returns its output. A command that takes over 20 s is ended.
func run(_ command: [String]) throws -> Data {
    let process = Process(), output = Pipe()
    process.executableURL = URL(fileURLWithPath: command[0])
    process.arguments = Array(command.dropFirst())
    (process.standardOutput, process.standardError, process.standardInput) = (output, FileHandle.nullDevice, FileHandle.nullDevice)
    try process.run()
    DispatchQueue.global().asyncAfter(deadline: .now() + 20) { if process.isRunning { process.terminate() } }
    defer { process.waitUntilExit() }
    return output.fileHandleForReading.readDataToEndOfFile()
}
