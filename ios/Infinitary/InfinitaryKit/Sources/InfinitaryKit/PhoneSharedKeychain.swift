import Foundation
import InfinitaryGlance
import Security

/// FORK-479 (docs/ios.md, "One shared place for the stable and the alpha"): a kept record that the fork's stable and alpha
/// builds read and write in one Keychain group, with the copy that fills that group from the build's own group.
///
/// A read looks in the shared group first and uses what it finds. Only where the shared group holds nothing does it look
/// in the build's own group, and a record found there is copied up, never moved: the build's own copy stays, so an older
/// build that still reads its own group keeps working. A copy that cannot be written leaves the build on its own record
/// for now, since a build with no key at all would make a second one the home does not know.
/// Every write goes to the shared group, where a replacement of a record only the own group held is added first.
struct SharedPasswordKeychain<Base: ApprovalKeychain>: ApprovalKeychain {
    let shared: Base
    let own: Base
    /// What a copied record is saved with, which is what the record's own writes use.
    let accessible: CFString

    func copy() -> (OSStatus, Data?) {
        let found = shared.copy()
        guard found.0 == errSecItemNotFound else { return found }
        let before = own.copy()
        guard before.0 == errSecSuccess, let record = before.1 else { return before.0 == errSecSuccess ? found : before }
        let copied = shared.add(record, accessible: accessible)
        // Another build copied at the same moment: its record is the shared one now.
        if copied == errSecDuplicateItem { return shared.copy() }
        return (errSecSuccess, record)
    }

    func add(_ record: Data, accessible: CFString) -> OSStatus { shared.add(record, accessible: accessible) }

    func update(_ record: Data, accessible: CFString) -> OSStatus {
        let updated = shared.update(record, accessible: accessible)
        return updated == errSecItemNotFound ? shared.add(record, accessible: accessible) : updated
    }
}

#if os(iOS)
extension SharedPasswordKeychain where Base == DeviceKeychain {
    /// The approval key's store: the shared group where the build shares one, otherwise this build's own Keychain as before.
    static func approval(variant: PhoneVariant = .current) -> some ApprovalKeychain {
        guard let sharedGroup = variant.sharedKeychainGroup else { return AnyApprovalKeychain(DeviceKeychain()) }
        let accessible = ApprovalKey.Platform.current == .device ? kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly : kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return AnyApprovalKeychain(SharedPasswordKeychain(shared: DeviceKeychain(group: sharedGroup),
                                                           own: DeviceKeychain(group: variant.ownKeychainGroup), accessible: accessible))
    }

    /// The key for joining by address: a generic password with no account, kept after the first unlock.
    static func sshKey(variant: PhoneVariant = .current) -> some ApprovalKeychain {
        let service = PhoneSSHKey.service
        guard let sharedGroup = variant.sharedKeychainGroup else { return AnyApprovalKeychain(DeviceKeychain(service: service, account: nil)) }
        return AnyApprovalKeychain(SharedPasswordKeychain(shared: DeviceKeychain(service: service, account: nil, group: sharedGroup),
                                                          own: DeviceKeychain(service: service, account: nil, group: variant.ownKeychainGroup),
                                                          accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly))
    }
}
#endif

/// A keychain behind its protocol, so the two stores can answer with either shape.
struct AnyApprovalKeychain: ApprovalKeychain {
    private let base: any ApprovalKeychain
    init(_ base: some ApprovalKeychain) { self.base = base }
    func copy() -> (OSStatus, Data?) { base.copy() }
    func add(_ record: Data, accessible: CFString) -> OSStatus { base.add(record, accessible: accessible) }
    func update(_ record: Data, accessible: CFString) -> OSStatus { base.update(record, accessible: accessible) }
}
