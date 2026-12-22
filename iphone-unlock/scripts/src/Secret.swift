// The passcode: one Keychain item, service "iphone-unlock", whose account name is the iPhone's UDID.
import Foundation
import Security

enum Secret {
    private static let service: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "iphone-unlock"]

    /// The UDID the stored passcode belongs to. Reads no secret; a read that would need a prompt fails.
    static func udid() throws -> String {
        SecKeychainSetUserInteractionAllowed(false)
        defer { SecKeychainSetUserInteractionAllowed(true) }
        var found: CFTypeRef?
        let status = SecItemCopyMatching(service.merging([kSecReturnAttributes: true, kSecMatchLimit: kSecMatchLimitAll]) { $1 } as CFDictionary, &found)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Stop("키체인을 읽지 못했습니다(코드 \(status)). 아무것도 누르지 않았습니다.") }
        let accounts = (found as? [[CFString: Any]] ?? []).compactMap { $0[kSecAttrAccount] as? String }
        guard accounts.count == 1 else {
            throw Stop("저장된 비밀번호가 없거나 하나가 아닙니다. 터미널에서 iphone-unlock store <UDID>를 실행하세요.")
        }
        return accounts[0]
    }

    /// A read that would need a prompt fails instead of waiting for someone to answer it.
    static func passcode(_ udid: String) throws -> [UInt8] {
        SecKeychainSetUserInteractionAllowed(false)
        defer { SecKeychainSetUserInteractionAllowed(true) }
        var found: CFTypeRef?
        let status = SecItemCopyMatching(service.merging([kSecAttrAccount: udid, kSecReturnData: true]) { $1 } as CFDictionary, &found)
        guard status == errSecSuccess, let passcode = (found as? Data).flatMap({ digits(Array($0)) }) else {
            throw Stop("키체인에서 비밀번호를 읽지 못했습니다(코드 \(status)). 도구의 서명이 바뀌었으면 터미널에서 security delete-generic-password -s iphone-unlock 으로 예전 항목을 지운 뒤 store로 다시 저장하세요.")
        }
        return passcode
    }

    /// Asks twice on the terminal, without echo. The new item replaces whatever was stored.
    static func store(_ udid: String) throws {
        let first = try ask("시험 iPhone의 비밀번호(숫자 4자리 또는 6자리): "), second = try ask("한 번 더: ")
        guard first == second else { throw Stop("두 입력이 다릅니다. 저장하지 않았습니다.") }
        guard digits(first) != nil else { throw Stop("숫자 4자리나 6자리만 저장할 수 있습니다. 저장하지 않았습니다.") }
        var status = errSecSuccess
        while status == errSecSuccess { status = SecItemDelete(service as CFDictionary) }
        guard status == errSecItemNotFound else {       // an item stored under another signature
            throw Stop("예전에 저장한 항목을 지우지 못해 저장하지 않았습니다(코드 \(status)). security delete-generic-password -s iphone-unlock 을 실행한 뒤 다시 하세요.")
        }
        status = SecItemAdd(service.merging([kSecAttrAccount: udid, kSecValueData: Data(first)]) { $1 } as CFDictionary, nil)
        guard status == errSecSuccess else { throw Stop("키체인에 저장하지 못했습니다(코드 \(status)). 예전에 저장한 것은 지워졌습니다.") }
    }

    private static func digits(_ bytes: [UInt8]) -> [UInt8]? {
        [4, 6].contains(bytes.count) && bytes.allSatisfy { (48...57).contains($0) } ? bytes.map { $0 - 48 } : nil
    }

    private static func ask(_ prompt: String) throws -> [UInt8] {
        var buffer = [CChar](repeating: 0, count: 64)
        defer { memset_s(&buffer, buffer.count, 0, buffer.count) }
        guard readpassphrase(prompt, &buffer, buffer.count, RPP_REQUIRE_TTY | RPP_ECHO_OFF) != nil else {
            throw Stop("터미널에서 직접 실행해야 합니다. 세션의 ! 줄에는 입력할 터미널이 없습니다.")
        }
        return buffer.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }
    }
}
