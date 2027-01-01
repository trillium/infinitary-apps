import Foundation
import Testing
@testable import InfinitaryKit

/// The fork's alpha variant (docs/ios.md, "The fork's alpha variant"): what each part's Info.plist says decides its
/// Keychain groups and link scheme, and a build with no overlay keeps the App Store app's own values.
struct PhoneVariantTests {
    @Test func aBuildWithNoKeysIsTheAppStoreApp() {
        let variant = PhoneVariant(info: [:])
        #expect(variant == PhoneVariant.upstream)
        #expect(variant.group("glance") == "Y44V95NP6K.com.getinfinitary.app.glance")
        #expect(variant.group("push") == "Y44V95NP6K.com.getinfinitary.app.push")
        #expect(variant.linkScheme == "infinitary")
        #expect(!variant.ownPushes)
    }

    @Test func theAlphaOverlayNamesItsOwnTeamIdsAndScheme() {
        let variant = PhoneVariant(info: ["InfinitaryKeychainPrefix": "85PWBA3B59.", "InfinitaryBaseID": "com.trillium.infinitary",
                                          "InfinitaryLinkScheme": "infinitary-alpha", "InfinitaryPushes": "COMPUTER"])
        #expect(variant.group("glance") == "85PWBA3B59.com.trillium.infinitary.glance")
        #expect(variant.group("push") == "85PWBA3B59.com.trillium.infinitary.push")
        #expect(variant.linkScheme == "infinitary-alpha")
        #expect(variant.ownPushes)
    }

    @Test func anEmptyBuildSettingFallsBackToUpstream() {
        // An unsigned simulator build expands $(AppIdentifierPrefix) to an empty string.
        let variant = PhoneVariant(info: ["InfinitaryKeychainPrefix": "", "InfinitaryBaseID": ""])
        #expect(variant.group("glance") == PhoneVariant.upstream.group("glance"))
    }

    @Test func anUpstreamBuildOpensNoAlphaLink() throws {
        let alpha = try #require(URL(string: "infinitary-alpha://open/home"))
        #expect(PhoneGlanceLink(alpha) == nil)
        let upstream = try #require(URL(string: "infinitary://open/home"))
        #expect(PhoneGlanceLink(upstream) == .home)
    }
}
