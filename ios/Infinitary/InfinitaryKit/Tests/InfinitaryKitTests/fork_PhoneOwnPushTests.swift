import Foundation
import Testing
@testable import InfinitaryKit

/// Card pushes in the fork's own iPhone builds (docs/ios.md, "Card pushes in the fork's builds"). Intent: the captain's
/// "Fix this for our release", and the fork's rule that a feature ships behind a switch that is on.
@MainActor struct PhoneOwnPushTests {
    private let alpha = PhoneVariant(info: ["InfinitaryBaseID": "com.trillium.infinitary", "InfinitaryPushes": "COMPUTER",
                                            "InfinitaryDeviceSuffix": "alpha"])
    private let token = "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e"
    private var address: Data { Data(stride(from: 0, to: token.count, by: 2).map { at in
        let start = token.index(token.startIndex, offsetBy: at)
        return UInt8(token[start..<token.index(start, offsetBy: 2)], radix: 16)!
    }) }
    private let studio = (pin: "studio-pin", name: "Studio")

    /// iOS allowing notifications, a Keychain in memory, and every post to the relay recorded.
    @MainActor private final class Outside {
        var held: PhonePushHeld?
        var relay: [URL] = []
        var handed: [PhonePushRegistration?] = []
        var now = Date(timeIntervalSince1970: 1_798_841_820)

        func effects() -> PhonePushEffects {
            PhonePushEffects(permission: { .on }, askPermission: { true }, registerForPushes: {}, unregisterForPushes: {},
                             post: { [weak self] url, _ in await MainActor.run { self?.relay.append(url); return 202 } },
                             load: { self.held }, save: { self.held = $0 }, askedPerson: { true }, noteAskedPerson: {},
                             delivered: { [] }, remove: { _ in }, now: { self.now })
        }

        func hand(_ registration: PhonePushRegistration?) async throws -> Bool { handed.append(registration); return registration != nil }
    }

    private func defaults() -> UserDefaults {
        let name = "fork-own-push-\(UUID().uuidString)"
        let made = UserDefaults(suiteName: name)!
        made.removePersistentDomain(forName: name)
        return made
    }

    /// The pushes over `own`, joined to one computer, once this phone wrote its grant and handed it.
    private func registered(_ own: PhoneOwnPush, _ outside: Outside) async throws -> PhonePushes {
        var made: PhonePushes?
        let pushes = PhonePushes(effects: own.effects(over: outside.effects()) { await made?.pushArrived($0) }, environment: .development)
        made = pushes
        await pushes.kept([studio])?.value
        await pushes.opened()
        await pushes.reached(computer: studio.pin, takesPushes: true, hand: outside.hand)
        await pushes.tokenArrived(address)
        for _ in 0..<1000 where outside.handed.isEmpty { await Task.yield() }
        return pushes
    }

    @Test func writesItsOwnGrantAndNeverPostsToTheRelay() async throws {
        let outside = Outside()
        _ = try await registered(PhoneOwnPush(variant: alpha, defaults: defaults()), outside)
        let handed = try #require(outside.handed.first ?? nil)
        // 30 days on, the build and the start of the push address, which the computer reads the build from.
        #expect(handed.grant == "1801433820.own-alpha-5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2")
        #expect(handed.token == token && handed.environment == .development)
        #expect(outside.relay.isEmpty)
    }

    @Test func theSwitchShipsOnAndOffTellsTheComputerToStop() async throws {
        let outside = Outside(), kept = defaults()
        let own = PhoneOwnPush(variant: alpha, defaults: kept)
        #expect(own.on)
        let pushes = try await registered(own, outside)
        await own.turn(false, pushes: pushes)
        #expect(outside.handed.count == 2 && outside.handed.last! == nil)
        #expect(pushes.permission == .off)
        #expect(!PhoneOwnPush(variant: alpha, defaults: kept).on)
        await own.turn(true, pushes: pushes)
        #expect(outside.handed.last??.token == token)
    }

    @Test func readsWhatTheComputerSaysOfItsKey() throws {
        func answer(_ json: String) throws -> PhonePushAnswer { try JSONDecoder().decode(PhonePushAnswer.self, from: Data(json.utf8)) }
        let own = PhoneOwnPush(variant: alpha, defaults: defaults())
        #expect(!own.blocked)
        #expect(own.heard(try answer(#"{"kept":true,"own":"no-key"}"#)))
        #expect(own.computer == .noKey && own.blocked)
        #expect(own.heard(try answer(#"{"kept":true,"own":"ready"}"#)))
        #expect(own.computer == .ready && !own.blocked)
        // The answer to null, and to a grant Apple refused, leaves what was heard.
        #expect(!own.heard(try answer(#"{"kept":false}"#)))
        #expect(own.computer == .ready)
        // A computer from before this change says nothing of a key.
        #expect(own.heard(try answer(#"{"kept":true}"#)))
        #expect(own.computer == .older && own.blocked)
    }

    @Test func theAppStoreAppKeepsTheRelay() async throws {
        let outside = Outside()
        let own = PhoneOwnPush(variant: .upstream, defaults: defaults())
        #expect(await own.effects(over: outside.effects()) { _ in }.post(PhonePush.register, Data()) == 202)
        #expect(outside.relay == [PhonePush.register])
        _ = own.heard(try JSONDecoder().decode(PhonePushAnswer.self, from: Data(#"{"kept":true}"#.utf8)))
        #expect(!own.blocked)
    }
}
