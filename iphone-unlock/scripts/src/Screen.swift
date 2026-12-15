// What the phone shows, as text, and whether that is an empty passcode screen. Anything unrecognised is not.
import CoreGraphics
import Vision

struct Screen {
    let words: [String]         // recognised lines, top to bottom
    let sideways: Bool

    /// False: not the passcode screen (yet). Throws where typing would be wrong however long one waits.
    func isEmptyPasscodeScreen() throws -> Bool {
        if sideways {
            throw Stop("iPhone 화면이 가로입니다. StandBy 시계가 떠 있으면 홈 버튼이 듣지 않습니다. 설정 → 스탠바이를 끄세요.")
        }
        let lines = words.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
        let text = lines.joined().filter { !$0.isWhitespace }       // a prompt may break across lines
        func shows(_ phrases: [String]) -> Bool { phrases.contains(where: text.contains) }
        if shows(["사용할수없", "사용불가", "보안잠금", "다시시도", "unavailable", "securitylockout", "tryagain", "isdisabled"]) {
            throw Stop("iPhone이 비밀번호 입력을 막아 둔 상태입니다(여러 번 틀림). 아무 숫자도 넣지 않았습니다.")
        }
        // The prompt alone could be a notification's text; six keypad digits could not.
        guard shows(["암호입력", "enterpasscode"]), Set(lines).intersection((1...9).map(String.init)).count >= 6 else { return false }
        if !Set(lines).isDisjoint(with: ["삭제", "지우기", "delete"]) {
            throw Stop("비밀번호 칸에 이미 숫자가 있습니다. 화면이 꺼진 뒤 다시 하세요.")
        }
        return !Set(lines).isDisjoint(with: ["취소", "cancel"])     // this key reads Delete once a digit is in
    }

    static func read(_ image: CGImage) throws -> Screen {
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["ko-KR", "en-US"]
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        let found = (request.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        return Screen(words: found.compactMap { $0.topCandidates(1).first?.string }, sideways: image.width > image.height)
    }

    /// A new build's first recognition takes about 17 s, longer than the iPhone keeps its Lock Screen lit.
    static func warmUp() {
        let blank = CGContext(data: nil, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?.makeImage()
        if let blank { _ = try? read(blank) }
    }
}
