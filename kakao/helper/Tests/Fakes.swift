import Foundation

final class FakeNode: UINode {
    private let ownRole: String?
    var role: String? { answers(&silentRole) ? ownRole : nil }
    var subrole: String?
    private var ownTitle: String?
    var title: String? {
        get { answers(&silentTitle) ? ownTitle : nil }
        set { ownTitle = newValue }
    }
    var nodeDescription: String?
    var identifier: String?
    private var value: String?
    var stringValue: String? {
        get { answers(&silentValue) && answers(&silent) ? value : nil }
        set { value = newValue }
    }
    private var enabled = true
    var isEnabled: Bool {
        get { answers(&silentEnabled) && enabled }
        set { enabled = newValue }
    }
    private var settable: Bool
    var isValueSettable: Bool { answers(&silentSettable) && settable }
    /// Runs before each read of `children`, to change the tree in the middle of a walk.
    var onChildren: (() -> Void)?
    private var kids: [UINode]
    var children: [UINode] {
        get { onChildren?(); return answers(&silent) ? kids : [] }
        set { kids = newValue }
    }
    /// The next so many reads of `children` or `stringValue` get no answer; `onSilent` runs for each.
    var silent = 0
    /// The same for `stringValue` alone, so that a walk past the node does not use it up.
    var silentValue = 0
    /// The same for `role` alone.
    var silentRole = 0
    /// The same for `title` alone.
    var silentTitle = 0
    /// The same for `isValueSettable` alone.
    var silentSettable = 0
    /// The same for `isEnabled` alone.
    var silentEnabled = 0
    var onSilent: (() -> Void)?
    private func answers(_ left: inout Int) -> Bool {
        guard left > 0 else { return true }
        left -= 1
        onSilent?()
        return false
    }
    var onSet: ((FakeNode, String) -> Bool)?
    var onPress: (() -> Bool)?
    var setCount = 0
    var pressCount = 0
    var frame: CGRect?
    var numberValue: Double = 0
    var onNumber: ((Double) -> Void)?

    init(_ role: String, title: String? = nil, desc: String? = nil, id: String? = nil,
         value: String? = nil, settable: Bool = false, children: [FakeNode] = []) {
        self.ownRole = role
        self.ownTitle = title
        self.nodeDescription = desc
        self.identifier = id
        self.value = value
        self.settable = settable
        self.kids = children
    }

    func setStringValue(_ text: String) -> Bool {
        setCount += 1
        if let f = onSet { return f(self, text) }
        stringValue = text
        return true
    }

    func press() -> Bool {
        pressCount += 1
        return onPress?() ?? true
    }

    func setNumberValue(_ value: Double) -> Bool {
        numberValue = value
        onNumber?(value)
        return true
    }
}

/// A chat window shaped like the evidence describes: bubbles are text areas inside table rows,
/// the input box is a text area outside the table, and there is a labelled send button.
final class FakeRoom {
    let input = FakeNode("AXTextArea", value: "", settable: true)
    let button = FakeNode("AXButton", title: "전송")
    let table = FakeNode("AXTable")
    let window: FakeNode

    init(messages: [String], bubblesSettable: Bool = false) {
        window = FakeNode("AXWindow", children: [
            FakeNode("AXScrollArea", children: [table]),
            FakeNode("AXScrollArea", children: [input]),
            button,
        ])
        for m in messages { append(m, settable: bubblesSettable) }
    }

    /// A bubble row; `labels` become static texts beside it (unread counter, time).
    func append(_ text: String, settable: Bool = false, labels: [String] = []) {
        table.children.append(FakeNode("AXRow", children: [
            FakeNode("AXCell", children: [FakeNode("AXTextArea", value: text, settable: settable)]
                + labels.map { FakeNode("AXStaticText", value: $0) }),
        ]))
    }

    /// The static texts of row `i`, to change counters and time labels after the fact.
    func labelNodes(row i: Int) -> [FakeNode] {
        ((table.children[i] as! FakeNode).children[0] as! FakeNode).children.compactMap {
            ($0 as! FakeNode).role == "AXStaticText" ? $0 as? FakeNode : nil
        }
    }

    /// The button behaves like a working app: the input text becomes the newest bubble.
    func wireWorkingSend(shown: ((String) -> String)? = nil) {
        button.onPress = { [unowned self] in
            let t = self.input.stringValue ?? ""
            self.append(shown?(t) ?? t)
            self.input.stringValue = ""
            return true
        }
    }
}

final class FakeDriver: AppDriver {
    var state: AppState = .running(version: "9.9.9 (1)", frontmost: false)
    var wins: [WindowInfo] = []
    var cg: Int?
    var idle: Double? = 100
    var names: Set<String> = ["KakaoTalk", "카카오톡"]
    var unansweredReads = 0

    /// `node` leaves its next `reads` reads unanswered, as one does that times out or is gone.
    func silence(_ node: FakeNode, reads: Int = 1) {
        node.silent = reads
        node.onSilent = { [unowned self] in self.unansweredReads += 1 }
    }
    func silenceValue(_ node: FakeNode, reads: Int = 1) {
        silence(node, reads: 0)
        node.silentValue = reads
    }
    func silenceRole(_ node: FakeNode, reads: Int = 1) {
        silence(node, reads: 0)
        node.silentRole = reads
    }
    func silenceTitle(_ node: FakeNode, reads: Int = 1) {
        silence(node, reads: 0)
        node.silentTitle = reads
    }
    func silenceSettable(_ node: FakeNode, reads: Int = 1) {
        silence(node, reads: 0)
        node.silentSettable = reads
    }
    func silenceEnabled(_ node: FakeNode, reads: Int = 1) {
        silence(node, reads: 0)
        node.silentEnabled = reads
    }

    func appState() -> AppState { state }
    func appNames() -> Set<String> { names }
    /// The next so many reads of the window list get no answer.
    var silentWindows = 0
    func windows() -> [WindowInfo] {
        guard silentWindows > 0 else { return wins }
        silentWindows -= 1
        unansweredReads += 1
        return []
    }
    func cgTitleCount(_ title: String) -> Int? { cg }
    func secondsSinceLastInput() -> Double? { idle }
    var captured: [(UInt32, String)] = []
    var captureResult: CaptureResult = .ok
    var screenOK = true
    var onScreen = true
    func isOnScreen(_ frame: CGRect) -> Bool { onScreen }
    func canCaptureScreen() -> Bool { screenOK }
    func capture(windowID: UInt32, to path: String) -> CaptureResult { captured.append((windowID, path)); return captureResult }
}

final class FakeClock: Clock {
    var t: Double = 1_000_000
    var slept: [Double] = []
    var onSleep: (() -> Void)?

    func now() -> Double { t }
    func sleep(_ seconds: Double) {
        slept.append(seconds)
        t += seconds
        onSleep?()
    }
}
