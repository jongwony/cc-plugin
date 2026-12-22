// The push button: a one-time address on this Mac that only one phone on the personal tailnet can use.
import Foundation

/// Decides whether a request is the press. Opens once; a refused request leaves it as it was.
struct Gate {
    let nonce: String, device: String
    private(set) var used = false
    init(nonce: String, device: String) { self.nonce = nonce; self.device = device }

    /// `peer` names the Tailscale device the connection came from; asked only for a request with the right nonce.
    mutating func accepts(_ request: String, peer: () -> String?) -> Bool {
        let line = request.prefix { !$0.isNewline }.split(separator: " ", omittingEmptySubsequences: false)
        guard !used, line.count == 3, line[0] == "POST", line[2].hasPrefix("HTTP/1."),
              Self.same(String(line[1]), "/" + nonce), peer() == device else { return false }
        used = true
        return true
    }

    private static func same(_ a: String, _ b: String) -> Bool {    // takes as long for a near miss as for a far one
        let a = Array(a.utf8), b = Array(b.utf8)
        return a.count == b.count && zip(a, b).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    static func newNonce() -> String { (0..<32).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined() }
}

/// Listens on 127.0.0.1 only. tailnet-inbound's tailscaled hands it the tailnet's connections.
struct Listener {
    static let buttonPort: UInt16 = 8791        // the ACL lets the pressing phone reach this port (README)
    let socket: Int32, port: UInt16

    /// `port` 0 takes any free port.
    init(port: UInt16 = 0) throws {
        let fd = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        var reuse: Int32 = 1        // a fixed port is free again at once; a second listener is still refused
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))
        var address = sockaddr_in(), size = socklen_t(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        address.sin_port = port.bigEndian
        let listening = withUnsafeMutablePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(fd, $0, size) == 0 && listen(fd, 8) == 0 && getsockname(fd, $0, &size) == 0
            }
        }
        guard fd >= 0, listening else {
            let taken = errno == EADDRINUSE
            close(fd)
            throw Stop(taken ? "이미 다른 버튼이 \(port) 포트에서 누름을 기다리고 있어 푸시를 보내지 않았습니다. 그 버튼을 누르거나, 만료되거나, 그 버튼을 띄운 명령을 끝낸 뒤 다시 하세요." : "누름을 받을 자리를 열지 못했습니다.")
        }
        (self.socket, self.port) = (fd, UInt16(bigEndian: address.sin_port))
    }

    /// Waits for the press and stops listening. False: the time ran out.
    /// `peer` is asked about the connection's own source, "127.0.0.1:<port>"; a connection from any other address is refused.
    func waitForPress(_ gate: inout Gate, until end: Date, peer: (String) -> String?) -> Bool {
        defer { close(socket) }
        while Self.readable(socket, until: end) {
            var address = sockaddr_in(), size = socklen_t(MemoryLayout<sockaddr_in>.size)
            let client = withUnsafeMutablePointer(to: &address) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { accept(socket, $0, &size) }
            }
            guard client >= 0 else { continue }
            defer { close(client) }
            var on: Int32 = 1
            setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
            let from = address.sin_addr.s_addr == inet_addr("127.0.0.1") ? "127.0.0.1:\(UInt16(bigEndian: address.sin_port))" : nil
            let pressed = gate.accepts(Self.head(client)) { from.flatMap(peer) } && end.timeIntervalSinceNow > 0
            let answer = Array("HTTP/1.1 \(pressed ? "200 OK" : "404 Not Found")\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)
            _ = write(client, answer, answer.count)
            if pressed { return true }
        }
        return false
    }

    /// The request's head: at most 8 KB, at most 3 s, so a stuck client holds up no one for long.
    private static func head(_ client: Int32) -> String {
        var bytes: [UInt8] = [], part = [UInt8](repeating: 0, count: 1024)
        let end = Date(timeIntervalSinceNow: 3)
        while bytes.count < 8192, readable(client, until: end) {
            let n = read(client, &part, part.count)
            guard n > 0 else { return "" }
            bytes += part[0..<n]
            if let text = String(bytes: bytes, encoding: .utf8), text.contains("\r\n\r\n") { return text }
        }
        return ""
    }

    private static func readable(_ fd: Int32, until end: Date) -> Bool {
        while end.timeIntervalSinceNow > 0 {
            var wait = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
            if poll(&wait, 1, Int32(min(end.timeIntervalSinceNow * 1000 + 1, 60_000))) > 0 { return true }
        }
        return false
    }
}

/// This Mac on the personal tailnet, through the tailnet-inbound plugin's tailscaled.
struct Tailnet {
    static let cli = NSHomeDirectory() + "/.local/tailnet-inbound/bin/tailscale"
    let address: String

    /// Stops unless `device`, the one that will press, is another device on this tailnet.
    init(presser device: String) throws {
        guard FileManager.default.isExecutableFile(atPath: Self.cli) else { throw Stop("tailnet-inbound가 설치되어 있지 않습니다(\(Self.cli) 없음).") }
        let status = try? Self.ask(["status", "--json"])
        guard status?["BackendState"] as? String == "Running", let address = ((status?["Self"] as? [String: Any])?["TailscaleIPs"] as? [String])?.first(where: { $0.contains(".") }) else {
            throw Stop("개인 tailnet에 연결되어 있지 않습니다. tailnet-inbound를 켜세요.")
        }
        guard (status?["Peer"] as? [String: [String: Any]] ?? [:]).values.contains(where: { $0["ID"] as? String == device }) else {
            throw Stop("--device가 개인 tailnet에 있는 다른 기기의 StableID가 아닙니다. 푸시를 보내지 않았습니다.")
        }
        self.address = address
    }

    /// The StableID of the device behind a connection that reached this Mac from `source`; nil for a local one.
    static func device(from source: String) -> String? {
        ((try? ask(["whois", "--json", "--proto", "tcp", source]))?["Node"] as? [String: Any])?["StableID"] as? String
    }

    private static func ask(_ arguments: [String]) throws -> [String: Any]? {
        let socket = NSHomeDirectory() + "/Library/Application Support/tailnet-inbound/tailscaled.sock"
        return try JSONSerialization.jsonObject(with: run([cli, "--socket", socket] + arguments)) as? [String: Any]
    }
}

/// One notification on ntfy.sh; sending again replaces it. The topic is a secret: no error names it.
struct Push {
    let topic: String
    let sequence = "iphone-unlock-" + Gate.newNonce().prefix(12)

    func send(_ title: String, _ message: String, priority: Int, button: String? = nil) async throws {
        var body: [String: Any] = ["topic": topic, "sequence_id": sequence, "title": title, "message": message, "priority": priority]
        if let button { body["actions"] = [["action": "http", "label": "잠금 풀기", "url": button, "method": "POST"]] }
        var request = URLRequest(url: URL(string: "https://ntfy.sh/")!, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let response = try? await URLSession(configuration: .ephemeral).data(for: request).1
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Stop("ntfy에 푸시를 보내지 못했습니다.") }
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
