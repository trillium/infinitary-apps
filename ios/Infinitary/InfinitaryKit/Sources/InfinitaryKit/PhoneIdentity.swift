import CryptoKit
import Foundation
import InfinitaryGlance
import Security
import X509

/// Device-only identity. Never uses a Mac's keychain or iCloud, and no access group but the fork's own shared one
/// (FORK-479, docs/ios.md, "One shared place for the stable and the alpha"), which only the fork's stable and alpha builds
/// name.
public struct PhoneIdentity: @unchecked Sendable {
    public let identity: SecIdentity
    public let certificate: SecCertificate
    static let label = "com.getinfinitary.infinitary.phone-identity"

    public static func loadOrCreate() throws -> PhoneIdentity {
        #if os(iOS)
        let variant = PhoneVariant.current
        guard let shared = variant.sharedKeychainGroup else { return try loadOrCreate(in: nil) }
        try copyKey(from: variant.ownKeychainGroup, to: shared)
        return try loadOrCreate(in: shared)
        #else
        // Unit tests on macOS exercise certificate and pin logic without touching its keychain.
        // i18n-exempt: thrown only in macOS unit tests, never shown
        throw PhoneError.refused("Phone identities can only be created on iOS.")
        #endif
    }

    #if os(iOS)
    /// The first open of a build that shares: where the shared group keeps no phone key and the build's own group does,
    /// the key is copied up with its tag and label, never moved, and `loadOrCreate(in:)` makes the certificate again from
    /// it, which has the same pin the home trusts. A group with a key already, or no key of the build's own, copies nothing.
    private static func copyKey(from own: String, to shared: String) throws {
        func keyQuery(_ group: String) -> [String: Any] {
            [kSecClass as String: kSecClassKey, kSecAttrApplicationTag as String: Data(label.utf8),
             kSecAttrAccessGroup as String: group, kSecReturnRef as String: true]
        }
        var sharedKey: CFTypeRef?
        let sharedStatus = SecItemCopyMatching(keyQuery(shared) as CFDictionary, &sharedKey)
        if sharedStatus == errSecSuccess { return }
        guard sharedStatus == errSecItemNotFound else { throw storageError(sharedStatus) }
        var ownKey: CFTypeRef?
        let ownStatus = SecItemCopyMatching(keyQuery(own) as CFDictionary, &ownKey)
        if ownStatus == errSecItemNotFound { return }
        guard ownStatus == errSecSuccess, let ownKey, let bytes = SecKeyCopyExternalRepresentation(ownKey as! SecKey, nil) as Data?
        else { throw storageError(ownStatus) }
        var error: Unmanaged<CFError>?
        guard let copy = SecKeyCreateWithData(bytes as CFData, [kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
            kSecAttrKeyClass as String: kSecAttrKeyClassPrivate, kSecAttrKeySizeInBits as String: 256] as CFDictionary, &error)
        else { throw storageError() }
        let stored = SecItemAdd([kSecClass as String: kSecClassKey, kSecValueRef as String: copy, kSecAttrLabel as String: label,
            kSecAttrApplicationTag as String: Data(label.utf8), kSecAttrAccessGroup as String: shared,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecAttrSynchronizable as String: false] as CFDictionary, nil)
        // Another build copied the same key at the same moment: the shared group has it.
        guard stored == errSecSuccess || stored == errSecDuplicateItem else { throw storageError(stored) }
    }

    /// `group` names the one Keychain access group everything is read from and kept in; nil leaves it to the build's first.
    private static func loadOrCreate(in group: String?) throws -> PhoneIdentity {
        func grouped(_ items: [String: Any]) -> [String: Any] {
            group.map { items.merging([kSecAttrAccessGroup as String: $0]) { $1 } } ?? items
        }
        let query = grouped([kSecClass as String: kSecClassIdentity,
                                   kSecAttrLabel as String: label, kSecReturnRef as String: true])
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess, let item {
            let identity = item as! SecIdentity
            var certificate: SecCertificate?
            guard SecIdentityCopyCertificate(identity, &certificate) == errSecSuccess, let certificate
            else { throw PhoneError.refused(PhoneMessages.phoneIdentityUnreadable()) }
            return PhoneIdentity(identity: identity, certificate: certificate)
        }
        guard status == errSecItemNotFound else { throw storageError(status) }
        // A crash between the two writes must not replace a key the Mac may already trust.
        var old: CFTypeRef?
        let keyStatus = SecItemCopyMatching(grouped([kSecClass as String: kSecClassKey,
            kSecAttrApplicationTag as String: Data(label.utf8), kSecReturnRef as String: true]) as CFDictionary, &old)
        let key: P256.Signing.PrivateKey
        if keyStatus == errSecSuccess, let old {
            guard let bytes = SecKeyCopyExternalRepresentation(old as! SecKey, nil) as Data?
            else { throw storageError() }
            key = try P256.Signing.PrivateKey(x963Representation: bytes)
        } else if keyStatus == errSecItemNotFound {
            key = P256.Signing.PrivateKey()
            var error: Unmanaged<CFError>?
            guard let secKey = SecKeyCreateWithData(key.x963Representation as CFData,
                [kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
                 kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
                 kSecAttrKeySizeInBits as String: 256] as CFDictionary, &error) else { throw storageError() }
            let stored = SecItemAdd(grouped([kSecClass as String: kSecClassKey,
                kSecValueRef as String: secKey, kSecAttrLabel as String: label,
                kSecAttrApplicationTag as String: Data(label.utf8),
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
                kSecAttrSynchronizable as String: false]) as CFDictionary, nil)
            guard stored == errSecSuccess else { throw storageError(stored) }
        } else { throw storageError(keyStatus) }
        let cert = try certificate(key: key)
        let certStatus = SecItemAdd(grouped([kSecClass as String: kSecClassCertificate,
            kSecValueRef as String: cert, kSecAttrLabel as String: label,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecAttrSynchronizable as String: false]) as CFDictionary, nil)
        // Keep the key on a failed certificate write so the next unlocked attempt can recover it.
        guard certStatus == errSecSuccess else { throw storageError(certStatus) }
        var restored: CFTypeRef?
        let restoredStatus = SecItemCopyMatching(query as CFDictionary, &restored)
        guard restoredStatus == errSecSuccess, let restored else { throw storageError(restoredStatus) }
        let identity = restored as! SecIdentity
        var storedCertificate: SecCertificate?
        guard SecIdentityCopyCertificate(identity, &storedCertificate) == errSecSuccess, let storedCertificate
        else { throw storageError() }
        return PhoneIdentity(identity: identity, certificate: storedCertificate)
    }
    #endif

    static func certificate(key: P256.Signing.PrivateKey) throws -> SecCertificate {
        // i18n-exempt: the certificate's subject name, not shown
        let name = try DistinguishedName { CommonName("Infinitary phone") }
        let certificate = try Certificate(version: .v3, serialNumber: .init(),
            publicKey: .init(key.publicKey),
            notValidBefore: Date(timeIntervalSince1970: 1577836800),
            notValidAfter: Date(timeIntervalSince1970: 4733510400),
            issuer: name, subject: name, signatureAlgorithm: .ecdsaWithSHA256,
            extensions: Certificate.Extensions {}, issuerPrivateKey: .init(key))
        return try SecCertificate.makeWithCertificate(certificate)
    }

    /// The Mac pins SHA-256 of DER SubjectPublicKeyInfo, not the certificate or raw EC point.
    public static func pin(of certificate: SecCertificate) -> String? {
        guard let key = SecCertificateCopyKey(certificate),
              let attrs = SecKeyCopyAttributes(key) as? [String: Any],
              attrs[kSecAttrKeyType as String] as? String == kSecAttrKeyTypeECSECPrimeRandom as String,
              attrs[kSecAttrKeySizeInBits as String] as? Int == 256,
              let point = SecKeyCopyExternalRepresentation(key, nil) as Data?, point.count == 65
        else { return nil }
        // RFC 5480 id-ecPublicKey + prime256v1, followed by the uncompressed EC point.
        let prefix: [UInt8] = [0x30,0x59,0x30,0x13,0x06,0x07,0x2a,0x86,0x48,0xce,0x3d,0x02,0x01,
                              0x06,0x08,0x2a,0x86,0x48,0xce,0x3d,0x03,0x01,0x07,0x03,0x42,0x00]
        return Data(SHA256.hash(data: Data(prefix) + point)).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func storageError(_ status: OSStatus? = nil) -> PhoneError {
        #if DEBUG
        // i18n-exempt: a debug log line
        FileHandle.standardError.write(Data("Infinitary identity storage status: \(status.map(String.init) ?? "no status")\n".utf8))
        #endif
        return .refused(PhoneMessages.phoneIdentityNotKept())
    }
}
