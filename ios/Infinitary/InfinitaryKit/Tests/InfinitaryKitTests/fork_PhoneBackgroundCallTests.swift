import Foundation
import Testing
@testable import InfinitaryKit

/// Keep a call going in the background (`PhoneBackgroundCall`): which call goes on as the app leaves the screen, and
/// when the app then takes the leave that ends a call and lets its connection go.
@MainActor @Suite struct PhoneBackgroundCallTests {
    typealias Bench = PhoneCallTests.Bench

    /// The app as these tests stand in for it: whether it is off screen, and how often it took its leave, which ends
    /// the call that is on as `PhoneModel.active(false)` does.
    @MainActor final class App {
        var away = true
        var leaves = 0
        let bench: Bench
        let screen = PhoneCallAway()
        init(_ bench: Bench = Bench()) { self.bench = bench }
        func leftScreen(switchedOn: Bool = true) {
            away = true
            screen.left(bench.call, switchedOn: switchedOn, stillAway: { self.away }) { self.leaves += 1; self.bench.call.left() }
        }
    }

    @Test func switchStartsOnAndKeepsEachChoiceAcrossReads() {
        let name = "phone-background-call-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneBackgroundCall.saved(in: defaults))
        for on in [false, true, false] {
            PhoneBackgroundCall.save(on, in: defaults)
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneBackgroundCall.saved(in: UserDefaults(suiteName: name)!) == on)
        }
    }

    @Test func withNoCallTheAppTakesItsLeaveAtOnce() {
        let app = App()
        app.screen.left(nil, switchedOn: true, stillAway: { true }) { app.leaves += 1 }
        #expect(app.leaves == 1)
    }

    @Test func aCallStillConnectingEndsAsTheAppLeaves() async {
        let app = App()
        await app.bench.press()
        for _ in 0..<3 { await app.bench.answer() }
        #expect(app.bench.call.stage == .connecting && app.bench.sound.microphone)
        app.leftScreen()
        await app.bench.settle()
        #expect(app.leaves == 1 && !app.bench.call.on && !app.bench.sound.microphone && app.bench.call.problem == .left)
    }

    @Test func withTheSwitchOffACallEndsAsTheAppLeaves() async {
        let app = App()
        await app.bench.connect()
        app.leftScreen(switchedOn: false)
        await app.bench.settle()
        #expect(app.leaves == 1 && !app.bench.call.on && app.bench.call.problem == .left && app.bench.home.ended == ["call-1"])
    }

    @Test func aHeldCallKeepsHearingAndSpeakingAndStillEndsOnEnd() async {
        let app = App(), bench = app.bench
        await bench.connect()
        app.leftScreen()
        await bench.speak()
        #expect(bench.home.spoke.count == 1)
        bench.push(.audio(Data([1, 0, 2, 0]), reply: "reply-1"))
        #expect(bench.sound.played == [Data([1, 0, 2, 0])])
        // The call lives on through what changes meanwhile, and the app has not taken its leave.
        bench.call.toggleMute()
        bench.push(.working(1))
        await bench.settle()
        #expect(bench.call.on && bench.call.problem == nil && bench.home.ended.isEmpty && app.leaves == 0)
        bench.call.hangUp()
        await bench.settle()
        #expect(!bench.call.on && !bench.sound.microphone && bench.home.ended == ["call-1"])
    }

    @Test func theAppTakesItsLeaveOnceWhenAHeldCallEndsOffScreen() async {
        let app = App(), bench = app.bench
        await bench.connect()
        app.leftScreen()
        bench.push(.ended("provider-closed"))
        await bench.settle()
        #expect(app.leaves == 1 && !bench.sound.microphone && bench.call.problem == .dropped)
        // Nothing follows the ended call into the next one.
        app.away = false
        await bench.connect()
        bench.call.hangUp()
        await bench.settle()
        #expect(app.leaves == 1)
    }

    @Test func aHeldCallThatEndsAfterTheAppCameBackIsNoLeave() async {
        let app = App(), bench = app.bench
        await bench.connect()
        app.leftScreen()
        app.away = false
        bench.sound.lost?()
        await bench.settle()
        #expect(app.leaves == 0 && !bench.call.on && bench.call.problem == .dropped)
    }

    @Test func leavingAgainWithTheSameCallFollowsOnlyTheNewestTrip() async {
        let app = App(), bench = app.bench
        await bench.connect()
        app.leftScreen()
        app.away = false
        app.leftScreen()
        bench.push(.ended("hung-up"))
        await bench.settle()
        #expect(app.leaves == 1 && !bench.call.on)
    }
}
