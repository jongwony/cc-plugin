// What the phone shows, as text, and whether that is an empty passcode screen. Anything unrecognised is not.
import CoreGraphics
import Vision

struct Spot { let text: String, middle: CGPoint }      // 0...1 from the top left

struct Screen {
    let words: [String]         // recognised lines, top to bottom
    let corner: [String]        // those at the bottom right, where the passcode screen's last key is
    let sideways: Bool
    var spots: [Spot] = []      // the same lines, with where they are

    /// False: not the passcode screen (yet). Throws where typing would be wrong however long one waits.
    func isEmptyPasscodeScreen() throws -> Bool {
        if sideways {
            throw Stop("iPhone 화면이 가로입니다. StandBy 시계가 떠 있으면 홈 버튼이 듣지 않습니다. 설정 → 스탠바이를 끄세요.")
        }
        func plain(_ lines: [String]) -> [String] { lines.map { $0.trimmingCharacters(in: .whitespaces).lowercased() } }
        let lines = plain(words), key = Set(plain(corner))
        let text = lines.joined().filter { !$0.isWhitespace }       // a prompt may break across lines
        // The prompt alone could be a notification's text; six keypad digits could not.
        guard ["암호입력", "enterpasscode"].contains(where: text.contains), Set(lines).intersection((1...9).map(String.init)).count >= 6 else { return false }
        if !key.isDisjoint(with: ["삭제", "지우기", "delete"]) {
            throw Stop("비밀번호 칸에 이미 숫자가 있습니다. 화면이 꺼진 뒤 다시 하세요.")
        }
        return !key.isDisjoint(with: ["취소", "cancel"])     // this key reads Delete once a digit is in
    }

    static func read(_ image: CGImage) throws -> Screen {
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["ko-KR", "en-US"]
        request.usesLanguageCorrection = false
        try VNImageRequestHandler(cgImage: image).perform([request])
        let found = (request.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        func words(_ lines: [VNRecognizedTextObservation]) -> [String] { lines.compactMap { $0.topCandidates(1).first?.string } }
        return Screen(words: words(found), corner: words(found.filter { $0.boundingBox.midX > 0.6 && $0.boundingBox.midY < 0.15 }),
                      sideways: image.width > image.height,
                      spots: found.compactMap { line in line.topCandidates(1).first.map { Spot(text: $0.string, middle: CGPoint(x: line.boundingBox.midX, y: 1 - line.boundingBox.midY)) } })
    }

    /// A new build's first recognition takes about 17 s, longer than the iPhone keeps its Lock Screen lit.
    static func warmUp() {
        let blank = CGContext(data: nil, width: 64, height: 64, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?.makeImage()
        if let blank { _ = try? read(blank) }
    }
}
