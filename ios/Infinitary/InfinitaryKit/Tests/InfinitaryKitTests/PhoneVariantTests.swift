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
        #expect(variant.pushes)
    }

    @Test func theAlphaOverlayNamesItsOwnTeamIdsAndScheme() {
        let variant = PhoneVariant(info: ["InfinitaryKeychainPrefix": "85PWBA3B59.", "InfinitaryBaseID": "com.trillium.infinitary",
                                          "InfinitaryLinkScheme": "infinitary-alpha", "InfinitaryPushes": "NO"])
        #expect(variant.group("glance") == "85PWBA3B59.com.trillium.infinitary.glance")
        #expect(variant.group("push") == "85PWBA3B59.com.trillium.infinitary.push")
        #expect(variant.linkScheme == "infinitary-alpha")
        #expect(!variant.pushes)
    }

    @Test func anUnexpandedOrEmptyBuildSettingFallsBackToUpstream() {
        // An unsigned simulator build leaves $(AppIdentifierPrefix) empty, and an unset setting stays as typed.
        let variant = PhoneVariant(info: ["InfinitaryKeychainPrefix": "", "InfinitaryBaseID": "$(INF_BASE_ID)"])
        #expect(variant.group("glance") == PhoneVariant.upstream.group("glance"))
    }

    @Test func aGlanceLinkOpensUnderTheVariantsSchemeOnly() throws {
        // Package tests run with no Info.plist keys, so the scheme here is upstream's; the alpha's reaches the same code through PhoneVariant.current.
        let link = PhoneGlanceLink.card(id: "c1", computer: "9f2c41d0")
        #expect(link.url.scheme == PhoneVariant.current.linkScheme)
        let other = try #require(URL(string: "infinitary-alpha://open/home"))
        #expect(PhoneGlanceLink(other) == nil)
    }
}
