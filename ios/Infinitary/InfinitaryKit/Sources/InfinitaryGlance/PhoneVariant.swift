import Foundation

/// What a build of the phone app says about itself: the ids, link scheme and push choice its overlay set (docs/ios.md,
/// "The fork's alpha variant"). The app, its widget part and its notification part each read their own bundle's
/// Info.plist, which the build fills from the same settings, so the three agree on one Keychain prefix and base id.
public struct PhoneVariant: Equatable, Sendable {
    /// The team prefix and base id of every Keychain group, such as "Y44V95NP6K." and "com.getinfinitary.app".
    public var keychainPrefix: String
    public var baseID: String
    public var linkScheme: String
    /// True in a variant whose card pushes its computer sends to Apple itself, never through Infinitary's relay, which can
    /// push only to the App Store app (docs/phone-push.md, "The fork's own iPhone builds").
    public var ownPushes: Bool
    /// The id the fork's stable and alpha builds share, such as "com.trillium.infinitary.shared", or nil in a build that
    /// shares nothing, such as the App Store app (docs/ios.md, "One shared place for the stable and the alpha").
    public var sharedGroup: String?
    /// The word that ends this build's own Tailscale device name, such as "stable", or nil where the build keeps the name
    /// it always had (docs/ios.md, "One shared place for the stable and the alpha").
    public var deviceSuffix: String?

    /// Upstream's own values, which a build with no overlay writes into Info.plist and which stand in where no Info.plist
    /// carries the keys: the package's tests on the Mac, and an unsigned simulator build, whose `$(AppIdentifierPrefix)`
    /// the build leaves empty while its embedded entitlements name this team.
    public static let upstream = PhoneVariant(keychainPrefix: "Y44V95NP6K.", baseID: "com.getinfinitary.app",
                                              linkScheme: "infinitary", ownPushes: false)

    public static let current = PhoneVariant(info: Bundle.main.infoDictionary ?? [:], testing: ProcessInfo.processInfo.environment)

    public init(keychainPrefix: String, baseID: String, linkScheme: String, ownPushes: Bool, sharedGroup: String? = nil, deviceSuffix: String? = nil) {
        self.keychainPrefix = keychainPrefix; self.baseID = baseID; self.linkScheme = linkScheme; self.ownPushes = ownPushes
        self.sharedGroup = sharedGroup; self.deviceSuffix = deviceSuffix
    }

    // i18n-exempt: Info.plist key names, never shown
    public init(info: [String: Any]) {
        func text(_ key: String) -> String? {
            guard let value = info[key] as? String, !value.isEmpty else { return nil }
            return value
        }
        let base = Self.upstream
        keychainPrefix = text("InfinitaryKeychainPrefix") ?? base.keychainPrefix
        baseID = text("InfinitaryBaseID") ?? base.baseID
        linkScheme = text("InfinitaryLinkScheme") ?? base.linkScheme
        ownPushes = text("InfinitaryPushes")?.uppercased() == "COMPUTER"
        sharedGroup = text("InfinitarySharedGroup")
        deviceSuffix = text("InfinitaryDeviceSuffix")
    }

    /// The phone check builds the App Store app alone, so its push-own part asks that build, in a simulator only, to take
    /// its pushes as the alpha does (docs/ios.md, "Card pushes in the fork's builds").
    init(info: [String: Any], testing environment: [String: String]) {
        self.init(info: info)
        #if targetEnvironment(simulator)
        if environment["INFINITARY_ISOLATED_PHONE_TEST"] == "1", environment["INFINITARY_TEST_PUSH_OWN"] == "1" { ownPushes = true }
        #endif
    }

    /// The Keychain group named by a suffix of the base id, such as "glance" for the glance group.
    public func group(_ suffix: String) -> String { keychainPrefix + baseID + "." + suffix }

    /// The build's own Keychain group, where it kept its keys before it shared any.
    public var ownKeychainGroup: String { keychainPrefix + baseID }
    /// The Keychain group the stable and the alpha share, nil where nothing is shared.
    public var sharedKeychainGroup: String? { sharedGroup.map { keychainPrefix + $0 } }
    /// The app group whose folder holds the shared kept computers and trusted homes, nil where nothing is shared.
    public var sharedAppGroup: String? { sharedGroup.map { "group." + $0 } }
}
