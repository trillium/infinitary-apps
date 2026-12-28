import Foundation
import Testing
@testable import InfinitaryKit

/// FORK-1503, the captain: "the areas in red [reduced] to give more room for the cards. The area in yellow ... default to
/// hidden until we swipe up", with the approved plan's two switches on by default and its 24-point swipe and 15-second
/// clock. The scroller readings are an iPhone 16's long card, as `PhoneBarsRecedeTests` reads it.
@Suite struct PhoneRoomierTests {
    private func suite(_ name: String) -> UserDefaults {
        let suite = "phone-roomier-\(name)-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        return defaults
    }

    private func reading(_ offset: Double) -> PhoneBarsRecede.Reading {
        PhoneBarsRecede.Reading(scroller: "face", offset: offset, limit: 900, room: 520, byPerson: true)
    }

    @Test func bothSwitchesShipOnAndKeepTheirOwnChoice() {
        let defaults = suite("switches")
        #expect(PhoneRoomier.fullWidthSaved(in: defaults))
        #expect(PhoneRoomier.topBarHiddenSaved(in: defaults))
        PhoneRoomier.saveFullWidth(false, in: defaults)
        #expect(!PhoneRoomier.fullWidthSaved(in: defaults))
        #expect(PhoneRoomier.topBarHiddenSaved(in: defaults))
        PhoneRoomier.saveTopBarHidden(false, in: defaults)
        PhoneRoomier.saveFullWidth(true, in: defaults)
        #expect(PhoneRoomier.fullWidthSaved(in: defaults))
        #expect(!PhoneRoomier.topBarHiddenSaved(in: defaults))
    }

    /// A journey launches the app with `-phone-full-width-cards NO`, which a defaults read returns as the string NO.
    @Test func aLaunchArgumentWordNoTurnsASwitchOff() {
        let defaults = suite("argument")
        defaults.set("NO", forKey: "phone-full-width-cards")
        defaults.set("NO", forKey: "phone-top-bar-hidden")
        #expect(!PhoneRoomier.fullWidthSaved(in: defaults))
        #expect(!PhoneRoomier.topBarHiddenSaved(in: defaults))
        defaults.set("YES", forKey: "phone-full-width-cards")
        #expect(PhoneRoomier.fullWidthSaved(in: defaults))
    }

    @Test func theTopBarStartsHiddenWithTheSwitchOn() {
        let bar = PhoneTopBar()
        #expect(bar.away(hiddenOnHome: true, scrolledAway: false))
        #expect(!bar.away(hiddenOnHome: false, scrolledAway: false))
    }

    @Test func withTheSwitchOffTheBarFollowsTheScroll() {
        let bar = PhoneTopBar()
        #expect(bar.away(hiddenOnHome: false, scrolledAway: true))
    }

    @Test func aTwentyFourPointSwipeUpShowsTheBarAndAShorterOneDoesNot() {
        var bar = PhoneTopBar()
        let short = bar.swiped(by: -23)
        #expect(!short)
        #expect(!bar.revealed)
        let down = bar.swiped(by: 60)
        #expect(!down)
        #expect(!bar.revealed)
        let enough = bar.swiped(by: -24)
        #expect(enough)
        #expect(!bar.away(hiddenOnHome: true, scrolledAway: false))
    }

    @Test func aPullPastTheCardsTopShowsTheBar() {
        var bars = PhoneBarsRecede()
        var bar = PhoneTopBar()
        for offset in [0.0, -4, -9] { bars.read(reading(offset)); bar.follow(bars) }
        #expect(bar.revealed)
    }

    @Test func readingBackUpTwentyFourPointsShowsTheBarAndReadingDownHidesIt() {
        var bars = PhoneBarsRecede()
        var bar = PhoneTopBar()
        for offset in [0.0, 100, 300] { bars.read(reading(offset)); bar.follow(bars) }
        #expect(!bar.revealed)
        for offset in [290.0, 270] { bars.read(reading(offset)); bar.follow(bars) }
        #expect(bar.revealed)
        for offset in [270.0, 290, 300, 320] { bars.read(reading(offset)); bar.follow(bars) }
        #expect(!bar.revealed)
    }

    @Test func aShortWayBackUpLeavesTheBarHidden() {
        var bars = PhoneBarsRecede()
        var bar = PhoneTopBar()
        for offset in [0.0, 100, 300, 290] { bars.read(reading(offset)); bar.follow(bars) }
        #expect(!bar.revealed)
    }

    @Test func theLastTurnFloatsWhileTypingAndForTheClockAfterAReply() {
        #expect(PhoneRoomier.lastTurnFloats(typing: true, arrived: false, faded: true))
        #expect(PhoneRoomier.lastTurnFloats(typing: false, arrived: true, faded: false))
        #expect(!PhoneRoomier.lastTurnFloats(typing: false, arrived: true, faded: true))
        #expect(!PhoneRoomier.lastTurnFloats(typing: false, arrived: false, faded: false))
    }
}
