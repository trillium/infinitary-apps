import Foundation

/// What a build of the phone app says about itself: the ids, link scheme and push choice its overlay set (docs/ios.md,
/// "The fork's alpha variant"). The app, its widget part and its notification part each read their own bundle's
/// Info.plist, which the build fills from the same settings, so the three agree on one Keychain prefix and base id.
public struct PhoneVariant: Equatable, Sendable {
    /// The team prefix and base id of every Keychain group, such as "Y44V95NP6K." and "com.getinfinitary.app".
    public var keychainPrefix: String
    public var baseID: String
    public var linkScheme: String
    /// False in a variant that never asks for card pushes or calls the push relay.
    public var pushes: Bool

    /// Upstream's own values, which a build with no overlay writes into Info.plist and which stand in where no Info.plist
    /// carries the keys: the package's tests on the Mac, and an unsigned simulator build, whose `$(AppIdentifierPrefix)`
    /// the build leaves empty while its embedded entitlements name this team.
    public static let upstream = PhoneVariant(keychainPrefix: "Y44V95NP6K.", baseID: "com.getinfinitary.app",
                                              linkScheme: "infinitary", pushes: true)

    public static let current = PhoneVariant(info: Bundle.main.infoDictionary ?? [:])

    public init(keychainPrefix: String, baseID: String, linkScheme: String, pushes: Bool) {
        self.keychainPrefix = keychainPrefix; self.baseID = baseID; self.linkScheme = linkScheme; self.pushes = pushes
    }

    // i18n-exempt: Info.plist key names, never shown
    public init(info: [String: Any]) {
        func text(_ key: String) -> String? {
            guard let value = info[key] as? String, !value.isEmpty, !value.contains("$(") else { return nil }
            return value
        }
        let base = Self.upstream
        keychainPrefix = text("InfinitaryKeychainPrefix") ?? base.keychainPrefix
        baseID = text("InfinitaryBaseID") ?? base.baseID
        linkScheme = text("InfinitaryLinkScheme") ?? base.linkScheme
        pushes = text("InfinitaryPushes").map { $0.uppercased() != "NO" } ?? base.pushes
    }

    /// The Keychain group named by a suffix of the base id, such as "glance" for the glance group.
    public func group(_ suffix: String) -> String { keychainPrefix + baseID + "." + suffix }
}
