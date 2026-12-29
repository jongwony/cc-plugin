import Foundation

/// One accessibility element. The AX adapter wraps AXUIElement; tests use fakes.
public protocol UINode: AnyObject {
    var role: String? { get }
    var subrole: String? { get }
    var title: String? { get }
    var nodeDescription: String? { get }
    var identifier: String? { get }
    var stringValue: String? { get }
    var isEnabled: Bool { get }
    var isValueSettable: Bool { get }
    var children: [UINode] { get }
    /// The two stand for one and the same element of the app.
    func isSame(_ other: UINode) -> Bool
    /// Sets the element's value attribute. No focus change, no key events.
    func setStringValue(_ text: String) -> Bool
    /// Performs the element's press action. No pointer events.
    func press() -> Bool
    /// The element's frame in screen points; nil when unreadable.
    var frame: CGRect? { get }
    /// A numeric value attribute (a scroll bar's position); nil when unreadable.
    var numberValue: Double? { get }
    /// Sets a numeric value attribute (a scroll bar's position). No focus change.
    func setNumberValue(_ value: Double) -> Bool
}

public struct WindowInfo {
    public let windowID: UInt32?
    public let title: String?
    /// The app's focused window (AXFocusedWindow), which is not the same as frontmost on screen.
    /// Also true where the app does not answer which window that is.
    public let isFocused: Bool
    public let isMinimized: Bool
    public let node: UINode

    public init(windowID: UInt32?, title: String?, isFocused: Bool, isMinimized: Bool = false, node: UINode) {
        self.windowID = windowID
        self.title = title
        self.isFocused = isFocused
        self.isMinimized = isMinimized
        self.node = node
    }
}

public enum AppState {
    case notTrusted
    case notRunning
    /// The login window or screen lock is in front: AX then reports every window under the
    /// app's name and window ids cannot be read.
    case screenLocked
    case running(version: String, frontmost: Bool)
}

/// Whether an attribute read that ended in `axError` leaves open what the element holds. Success is an
/// answer, and so is an attribute that is unsupported (-25205) or has no value (-25212).
public func leavesUnanswered(_ axError: Int32) -> Bool { ![0, -25205, -25212].contains(axError) }

public protocol AppDriver {
    /// How many attribute reads elements have left unanswered so far. Such a read gives nil or an
    /// empty list, as an absent attribute does; a rise in this count tells the two apart. Descriptions
    /// and identifiers, which ordinary elements may fail to give, are not counted.
    var unansweredReads: Int { get }
    /// The last of them: the attribute, the element's role and the AX error. It holds no text of the app.
    var lastUnanswered: String? { get }
    func appState() -> AppState
    /// The app's own names (display, bundle and localized), which its windows report as their
    /// title while the screen is locked.
    func appNames() -> Set<String>
    func windows() -> [WindowInfo]
    /// Layer-0 windows of the app whose CoreGraphics name equals `title`;
    /// nil when window names are unreadable (no Screen Recording permission).
    func cgTitleCount(_ title: String) -> Int?
    /// Seconds since the last keyboard or pointer input on this machine; nil if unknown.
    func secondsSinceLastInput() -> Double?
    /// Whether a frame (screen points) lies on a connected display.
    func isOnScreen(_ frame: CGRect) -> Bool
    /// Whether this process may capture window contents (Screen Recording).
    func canCaptureScreen() -> Bool
    /// Writes a PNG of one window by its id without raising it.
    func capture(windowID: UInt32, to path: String) -> CaptureResult
}

public enum CaptureResult: Equatable {
    case ok
    case failed(String)
}

public protocol Clock {
    func now() -> Double
    func sleep(_ seconds: Double)
}

public final class SystemClock: Clock {
    public init() {}
    public func now() -> Double { Date().timeIntervalSince1970 }
    public func sleep(_ seconds: Double) {
        if seconds > 0 { Thread.sleep(forTimeInterval: seconds) }
    }
}

public enum Exit: Int32 {
    case ok = 0
    case usage = 2
    case handshakeIncomplete = 3
    case handshakeAgain = 4
    case inputBusy = 5
    case notVerified = 6
    case sendUnconfirmed = 7
    case draftChanged = 8
    case unavailable = 9
    case roomNotUnique = 10
}

public struct Outcome {
    public let exit: Exit
    public var body: [String: Any]

    public var json: String { renderJSON(body) }
}

public struct Hints: Codable, Equatable {
    public var sendLabels: [String]?
    public var inputIdentifier: String?
    public var listIdentifier: String?

    public init(sendLabels: [String]? = nil, inputIdentifier: String? = nil, listIdentifier: String? = nil) {
        self.sendLabels = sendLabels
        self.inputIdentifier = inputIdentifier
        self.listIdentifier = listIdentifier
    }

    var asJSON: [String: Any] {
        var d: [String: Any] = [:]
        if let s = sendLabels { d["send_labels"] = s }
        if let s = inputIdentifier { d["input_identifier"] = s }
        if let s = listIdentifier { d["list_identifier"] = s }
        return d
    }
}

public struct Config {
    public var stateDir: String
    public var bundleID: String
    public var minInterval: Double
    public var confirmTimeout: Double
    public var pollInterval: Double = 0.25
    /// How long `send` waits for the button to turn enabled after the box was filled.
    public var enableTimeout: Double = 3.0
    public var enablePoll: Double = 0.1
    public var personIdleThreshold: Double = 2.0
    /// Seconds between the last element read and the question whether the Mac is locked.
    public var lockReportDelay: Double = 0.25
    /// A message row that does not answer is read again after this pause, so many times, and all rows of one
    /// walk together no more often than `maxRereads`.
    public var rereadPause: Double = 0.3
    public var rereadsPerRow = 3
    public var maxRereads = 12
    public var defaultSendLabels: [String] = ["전송", "보내기", "Send"]
    /// The main window's identifier, signed in or out, and its title while signed out.
    public var mainWindowIdentifier = "Main Window"
    public var signInTitles: [String] = ["로그인", "Log in"]
    /// The main window's header text while its chat tab shows (the friends tab shows another).
    public var chatTabHeaders: [String] = ["채팅", "Chats"]
    /// How long `locate` holds the app-wide open lease for its room, until that room's handshake.
    public var openLeaseSeconds: Double = 60

    public init(stateDir: String, bundleID: String, minInterval: Double, confirmTimeout: Double) {
        self.stateDir = stateDir
        self.bundleID = bundleID
        self.minInterval = minInterval
        self.confirmTimeout = confirmTimeout
    }
}

public enum Command {
    case handshake(room: String, hints: Hints)
    case read(room: String, window: UInt32?, after: String?, limit: Int)
    case draft(room: String, window: UInt32, text: String)
    case send(room: String, window: UInt32, text: String?, accepted: String?)
    case clear(room: String, window: UInt32)
    case locate(room: String)
    case shot(room: String, window: UInt32, out: String?)
    /// The two halves of `full`, before and after the click on the full-view button (scripts/hold.mjs).
    case fullFind(room: String, cut: String)
    case fullTake(room: String, begins: String, known: [UInt32], fromEnd: Double, wait: Double)

    public var name: String {
        switch self {
        case .handshake: return "handshake"
        case .read: return "read"
        case .draft: return "draft"
        case .send: return "send"
        case .clear: return "clear"
        case .locate: return "locate"
        case .shot: return "shot"
        case .fullFind, .fullTake: return "full"
        }
    }
}

public func renderJSON(_ body: [String: Any]) -> String {
    let opts: JSONSerialization.WritingOptions = [.sortedKeys, .withoutEscapingSlashes]
    guard JSONSerialization.isValidJSONObject(body),
          let data = try? JSONSerialization.data(withJSONObject: body, options: opts),
          let s = String(data: data, encoding: .utf8) else {
        return #"{"ok":false,"status":"internal_json_error"}"#
    }
    return s
}

/// FNV-1a 64-bit, hex. Used for state file names, read markers and the ids of edited texts, not for security.
public func fnv1a64(_ s: String) -> String {
    var h: UInt64 = 0xcbf29ce484222325
    for b in s.utf8 {
        h ^= UInt64(b)
        h = h &* 0x100000001b3
    }
    return String(format: "%016llx", h)
}
