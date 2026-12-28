import AppKit
import ApplicationServices
import CoreGraphics
import Foundation
import IOKit

// Private HIServices call that maps an AX window to its CGWindowID. No public API does this.
@_silgen_name("_AXUIElementGetWindow")
func _AXUIElementGetWindow(_ element: AXUIElement, _ id: UnsafeMutablePointer<CGWindowID>) -> AXError

final class AXNode: UINode {
    let element: AXUIElement
    static var unanswered = 0
    static var lastUnanswered: String?

    init(_ element: AXUIElement) { self.element = element }

    func attr(_ name: String, counted: Bool = true) -> CFTypeRef? {
        var v: CFTypeRef?
        let error = AXUIElementCopyAttributeValue(element, name as CFString, &v)
        if counted && leavesUnanswered(error.rawValue) { leftUnanswered(name, error) }
        return error == .success ? v : nil
    }

    private func leftUnanswered(_ name: String, _ error: AXError) {
        AXNode.unanswered += 1
        AXNode.lastUnanswered = "\(name) of \(knownRole ?? "an element"), AXError \(error.rawValue)"
    }

    // An element's role never changes, and the walks ask for it several times per node.
    private lazy var cachedRole: String? = { knownRole = attr(kAXRoleAttribute) as? String; return knownRole }()
    private var knownRole: String?
    var role: String? { cachedRole }
    var subrole: String? { attr(kAXSubroleAttribute) as? String }
    var title: String? { attr(kAXTitleAttribute) as? String }
    var nodeDescription: String? { attr(kAXDescriptionAttribute, counted: false) as? String }
    var identifier: String? { attr(kAXIdentifierAttribute, counted: false) as? String }
    var stringValue: String? { attr(kAXValueAttribute) as? String }
    // An element that does not report AXEnabled counts as disabled.
    var isEnabled: Bool { (attr(kAXEnabledAttribute) as? Bool) ?? false }

    var isValueSettable: Bool {
        var settable = DarwinBoolean(false)
        let error = AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &settable)
        if leavesUnanswered(error.rawValue) { leftUnanswered("settable \(kAXValueAttribute)", error) }
        return error == .success && settable.boolValue
    }

    var children: [UINode] {
        guard let kids = attr(kAXChildrenAttribute) as? [AXUIElement] else { return [] }
        return kids.map(AXNode.init)
    }

    func isSame(_ other: UINode) -> Bool { (other as? AXNode).map { CFEqual(element, $0.element) } ?? false }

    func setStringValue(_ text: String) -> Bool {
        AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, text as CFString) == .success
    }

    func press() -> Bool {
        AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
    }

    var frame: CGRect? { axFrame(element) }

    var numberValue: Double? { attr(kAXValueAttribute) as? Double }

    func setNumberValue(_ value: Double) -> Bool {
        AXUIElementSetAttributeValue(element, kAXValueAttribute as CFString, NSNumber(value: value)) == .success
    }
}

func axFrame(_ w: AXUIElement) -> CGRect? {
    var pos: CFTypeRef?
    var size: CFTypeRef?
    guard AXUIElementCopyAttributeValue(w, kAXPositionAttribute as CFString, &pos) == .success,
          AXUIElementCopyAttributeValue(w, kAXSizeAttribute as CFString, &size) == .success,
          let pv = pos, let sv = size, CFGetTypeID(pv) == AXValueGetTypeID(), CFGetTypeID(sv) == AXValueGetTypeID()
    else { return nil }
    var p = CGPoint.zero
    var s = CGSize.zero
    guard AXValueGetValue(pv as! AXValue, .cgPoint, &p), AXValueGetValue(sv as! AXValue, .cgSize, &s) else { return nil }
    return CGRect(origin: p, size: s)
}

final class AXAppDriver: AppDriver {
    let bundleID: String
    var unansweredReads: Int { AXNode.unanswered }
    var lastUnanswered: String? { AXNode.lastUnanswered }

    init(bundleID: String) {
        self.bundleID = bundleID
        // Bounds every AX call this process makes, so a stuck app cannot hang the helper.
        AXUIElementSetMessagingTimeout(AXUIElementCreateSystemWide(), 2.0)
    }

    private var app: NSRunningApplication? {
        NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).first
    }

    func appNames() -> Set<String> {
        guard let app else { return [] }
        var names: Set<String> = []
        if let n = app.localizedName { names.insert(n) }
        if let url = app.bundleURL, let bundle = Bundle(url: url) {
            for key in ["CFBundleDisplayName", "CFBundleName"] {
                if let n = bundle.localizedInfoDictionary?[key] as? String { names.insert(n) }
                if let n = bundle.infoDictionary?[key] as? String { names.insert(n) }
            }
        }
        return names
    }

    /// The session's lock state, and the login window in front, as the window server reports them.
    private func screenLocked() -> Bool {
        if NSWorkspace.shared.frontmostApplication?.bundleIdentifier == "com.apple.loginwindow" { return true }
        guard let session = CGSessionCopyCurrentDictionary() as? [String: Any] else { return false }
        if (session["CGSSessionScreenIsLocked"] as? Bool) == true { return true }
        if let onConsole = session[kCGSessionOnConsoleKey as String] as? Bool, !onConsole { return true }
        return false
    }

    func appState() -> AppState {
        guard AXIsProcessTrusted() else { return .notTrusted }
        guard let app else { return .notRunning }
        if screenLocked() { return .screenLocked }
        var version = "unknown"
        if let url = app.bundleURL, let info = Bundle(url: url)?.infoDictionary {
            let short = info["CFBundleShortVersionString"] as? String ?? "?"
            let build = info["CFBundleVersion"] as? String ?? "?"
            version = "\(short) (\(build))"
        }
        let front = NSWorkspace.shared.frontmostApplication?.processIdentifier == app.processIdentifier
        return .running(version: version, frontmost: front)
    }

    func windows() -> [WindowInfo] {
        guard let app else { return [] }
        let pid = app.processIdentifier
        let axApp = AXNode(AXUIElementCreateApplication(pid))
        let before = AXNode.unanswered
        let focused = axApp.attr(kAXFocusedWindowAttribute)
        let focusUnknown = AXNode.unanswered != before
        guard let wins = axApp.attr(kAXWindowsAttribute) as? [AXUIElement] else { return [] }
        // The CoreGraphics list is read only if the private call fails for some window.
        var cg: [[String: Any]]?
        return wins.map { w in
            let node = AXNode(w)
            let isFocused = focused.map { CFEqual($0, w) } ?? focusUnknown
            let id = windowID(of: w, title: node.title) {
                if cg == nil { cg = self.cgWindows(pid: pid) }
                return cg!
            }
            let minimized = (node.attr(kAXMinimizedAttribute) as? Bool) ?? false
            return WindowInfo(windowID: id, title: node.title, isFocused: isFocused, isMinimized: minimized, node: node)
        }
    }

    func cgTitleCount(_ title: String) -> Int? {
        guard let app else { return nil }
        let names = cgWindows(pid: app.processIdentifier).map { $0[kCGWindowName as String] as? String }
        if names.allSatisfy({ $0 == nil }) { return nil }
        return names.filter { $0 == title }.count
    }

    func secondsSinceLastInput() -> Double? {
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOHIDSystem"))
        guard service != 0 else { return nil }
        defer { IOObjectRelease(service) }
        guard let prop = IORegistryEntryCreateCFProperty(service, "HIDIdleTime" as CFString, kCFAllocatorDefault, 0)?
            .takeRetainedValue() else { return nil }
        if let n = prop as? NSNumber { return n.doubleValue / 1_000_000_000 }
        if let d = prop as? Data, d.count >= 8 {
            return Double(d.withUnsafeBytes { $0.loadUnaligned(as: UInt64.self) }) / 1_000_000_000
        }
        return nil
    }

    func isOnScreen(_ frame: CGRect) -> Bool {
        // AX frames have a top-left origin; NSScreen frames a bottom-left one on the primary screen.
        let primaryHeight = NSScreen.screens.first?.frame.height ?? 0
        let mid = CGPoint(x: frame.midX, y: primaryHeight - frame.midY)
        return NSScreen.screens.contains { $0.frame.contains(mid) }
    }

    func canCaptureScreen() -> Bool { CGPreflightScreenCaptureAccess() }

    func capture(windowID: UInt32, to path: String) -> CaptureResult {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        p.arguments = ["-x", "-o", "-l", String(windowID), path]
        do { try p.run() } catch { return .failed("cannot run screencapture: \(error)") }
        p.waitUntilExit()
        guard p.terminationStatus == 0 else { return .failed("screencapture exited \(p.terminationStatus)") }
        let size = (try? FileManager.default.attributesOfItem(atPath: path)[.size] as? Int) ?? 0
        return size > 0 ? .ok : .failed("screencapture wrote no image")
    }

    // MARK: window ids

    private func cgWindows(pid: pid_t) -> [[String: Any]] {
        let list = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
        return list.filter {
            ($0[kCGWindowOwnerPID as String] as? Int).map { pid_t($0) } == pid
                && ($0[kCGWindowLayer as String] as? Int) == 0
        }
    }

    /// The private call first; otherwise the single same-app layer-0 window with the same bounds
    /// (and the same name, when names are readable).
    private func windowID(of w: AXUIElement, title: String?, cg: () -> [[String: Any]]) -> UInt32? {
        var id = CGWindowID(0)
        if _AXUIElementGetWindow(w, &id) == .success, id != 0 { return id }
        guard let frame = axFrame(w) else { return nil }
        let hits = cg().filter { info in
            guard let b = info[kCGWindowBounds as String] as? [String: Any],
                  let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.equalTo(frame) else { return false }
            if let name = info[kCGWindowName as String] as? String, let title { return name == title }
            return true
        }
        guard hits.count == 1, let n = hits[0][kCGWindowNumber as String] as? Int else { return nil }
        return UInt32(n)
    }
}
