import Foundation
import Testing
@testable import InfinitaryKit

/// FORK-734, the captain: "scrolling down should take away both of the option sections including the chat panel and
/// scrolling up should kind of swipe everything back". The readings are an iPhone 16's long card: a 520-point scroller
/// over a body that scrolls 900 points, which grows to 690 points once the top bar, the arrows and the message box leave.
@Suite struct PhoneBarsRecedeTests {
    private func reading(_ offset: Double, limit: Double = 900, room: Double = 520, byPerson: Bool = true,
                         scroller: String = "face") -> PhoneBarsRecede.Reading {
        PhoneBarsRecede.Reading(scroller: scroller, offset: offset, limit: limit, room: room, byPerson: byPerson)
    }

    private func drag(_ bars: inout PhoneBarsRecede, through offsets: [Double], limit: Double = 900, room: Double = 520) {
        for offset in offsets { bars.read(reading(offset, limit: limit, room: room)) }
    }

    @Test func scrollingDownTakesTheBarsAway() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 10, 20, 30])
        #expect(bars.receded)
    }

    @Test func aShortDragKeepsTheBars() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 6, 12, 18])
        #expect(!bars.receded)
    }

    @Test func scrollingUpBringsTheBarsBack() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 100, 300])
        drag(&bars, through: [300, 290, 270])
        #expect(bars.receded == false)
    }

    @Test func aShortWayBackUpKeepsThemAway() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 100, 300])
        drag(&bars, through: [300, 290])
        #expect(bars.receded)
    }

    /// The bars leave while the finger still holds the body at its end: the scroller grows by their 170 points, so its
    /// end comes 170 points sooner and the content jumps back up by that much, which the finger did not do.
    @Test func theRoomTheBarsLeaveNeverBringsThemBack() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [800, 860, 900])
        drag(&bars, through: [730, 730], limit: 730, room: 690)
        #expect(bars.receded)
    }

    @Test func aPullPastTheTopBringsTheBarsBack() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 100, 200])
        bars.read(reading(0, byPerson: false))
        drag(&bars, through: [0, -4, -12])
        #expect(bars.receded == false)
    }

    @Test func aBounceAtTheEndKeepsThemAway() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [800, 900, 960])
        drag(&bars, through: [960, 930, 900])
        #expect(bars.receded)
    }

    @Test func aCardThatFitsWholeNeverHidesThem() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 20, 40, 60], limit: 0)
        #expect(bars.receded == false)
    }

    @Test func aScrollNoFingerMadeNeverHidesThem() {
        var bars = PhoneBarsRecede()
        for offset in [0.0, 100, 300] { bars.read(reading(offset, byPerson: false)) }
        #expect(bars.receded == false)
    }

    @Test func turningToTheThreadStartsTheCountAgain() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 20])
        bars.read(reading(400, scroller: "thread"))
        bars.read(reading(410, scroller: "thread"))
        #expect(bars.receded == false)
    }

    @Test func bringingThemBackStartsTheCountAgain() {
        var bars = PhoneBarsRecede()
        drag(&bars, through: [0, 100])
        bars.bringBack()
        drag(&bars, through: [100, 110])
        #expect(bars.receded == false)
    }
}

/// The fork's rule, the captain: "When I ask for new features I would like them to be gated behind settings, but my
/// stance is that on my fork, those settings are on in every instance of a feature that I asked for." More room for
/// cards starts on and keeps each choice on this device.
struct PhoneCardsRoomTests {
    @Test func switchStartsOnAndKeepsEachChoiceAcrossReads() {
        let name = "phone-cards-room-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneCardsRoom.saved(in: defaults))
        for on in [false, true, false] {
            PhoneCardsRoom.save(on, in: defaults)
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneCardsRoom.saved(in: UserDefaults(suiteName: name)!) == on)
        }
    }
}

/// FORK-1503: the top bar shows on a pull or on reading 24 points back up, which `PhoneBarsRecede` says as `returned`.
@Suite struct PhoneBarsReturnedTests {
    private func reading(_ offset: Double) -> PhoneBarsRecede.Reading {
        PhoneBarsRecede.Reading(scroller: "face", offset: offset, limit: 900, room: 520, byPerson: true)
    }

    @Test func aPullReturnsOnlyOnItsOwnReading() {
        var bars = PhoneBarsRecede()
        bars.read(reading(0))
        #expect(!bars.returned)
        bars.read(reading(-12))
        #expect(bars.returned)
        bars.read(reading(0))
        #expect(!bars.returned)
    }

    @Test func readingDownNeverReturns() {
        var bars = PhoneBarsRecede()
        for offset in [0.0, 30, 60, 90] { bars.read(reading(offset)); #expect(!bars.returned) }
    }
}
