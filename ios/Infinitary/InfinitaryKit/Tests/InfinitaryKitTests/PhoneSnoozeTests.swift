import Foundation
import Testing
@testable import InfinitaryKit

/// FORK-440's answer 3: the phone offers the Mac's times (`src/shared/cardSnooze.ts`) in its own time zone. The fixture is
/// generated from that file, so a change to its hours fails here until the phone's clock is regenerated.
struct PhoneSnoozeTests {
    private struct Fixture: Decodable {
        let zone: String
        let clock: Clock
        let cases: [Case]
        struct Clock: Decodable { let hourMs: Double; let dayTurnsAt: Int; let tonightAt: Int; let tonightOfferedBefore: Int; let tomorrowAt: Int }
        struct Case: Decodable { let name: String; let now: Double; let offered: [String]; let at: [String: Double?] }
    }

    private static let fixture: Fixture = {
        let url = Bundle.module.url(forResource: "PhoneSnooze.generated", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }()

    @Test func theClocksAreTheMacs() {
        let clock = Self.fixture.clock
        #expect(PhoneSnoozeClock.hourMs == clock.hourMs)
        #expect(PhoneSnoozeClock.dayTurnsAt == clock.dayTurnsAt)
        #expect(PhoneSnoozeClock.tonightAt == clock.tonightAt)
        #expect(PhoneSnoozeClock.tonightOfferedBefore == clock.tonightOfferedBefore)
        #expect(PhoneSnoozeClock.tomorrowAt == clock.tomorrowAt)
    }

    @Test func eachTimeMatchesTheMacs() throws {
        let zone = try #require(TimeZone(identifier: Self.fixture.zone))
        for item in Self.fixture.cases {
            #expect(PhoneSnooze.offered(now: item.now, zone: zone).map(\.rawValue) == item.offered, "offered at \(item.name)")
            for choice in PhoneSnooze.Choice.allCases {
                let expected = item.at[choice.rawValue] ?? nil
                #expect(PhoneSnooze.at(choice, now: item.now, zone: zone) == expected, "\(choice.rawValue) at \(item.name)")
            }
        }
    }

    @Test func theRequestCarriesThePhonesZone() {
        let sent = PhoneSnooze.request(card: "card-1", choice: .tonight, zone: "Europe/Lisbon")
        #expect(sent == [.string("card-1"), .object(["choice": .string("tonight"), "zone": .string("Europe/Lisbon")])])
    }

    @Test func noSnoozeOnAnOlderHomeOrAnEndedCard() {
        #expect(PhoneSnooze.canOpen(homeLists: true, past: false, ended: false, canChange: true))
        #expect(!PhoneSnooze.canOpen(homeLists: false, past: false, ended: false, canChange: true))
        #expect(!PhoneSnooze.canOpen(homeLists: true, past: true, ended: false, canChange: true))
        #expect(!PhoneSnooze.canOpen(homeLists: true, past: false, ended: true, canChange: true))
        #expect(!PhoneSnooze.canOpen(homeLists: true, past: false, ended: false, canChange: false))
    }

    @Test func aSnoozedCardReadsUntilItsTimeAndAPutAsideOneDoesNot() throws {
        let zone = try #require(TimeZone(identifier: "America/Los_Angeles"))
        let now = 1781560800000.0
        let line = PhoneSnooze.recordLine(minimized: true, until: 1781582400000, now: now, zone: zone, locale: Locale(identifier: "en_US"))
        // ICU writes a narrow no-break space before PM.
        #expect(line?.replacingOccurrences(of: "\u{202F}", with: " ") == "Snoozed until 9:00 PM")
        #expect(PhoneSnooze.recordLine(minimized: true, until: nil, now: now, zone: zone, locale: Locale(identifier: "en_US")) == nil)
        #expect(PhoneSnooze.recordLine(minimized: false, until: 1781582400000, now: now, zone: zone, locale: Locale(identifier: "en_US")) == nil)
    }

    @Test func aSnoozeShownAtTheTapIsAsideUntilItsTimeAndBringingItBackEndsIt() {
        let card = PhoneCard(trusted: .object(["id": .string("card-1"), "title": .string("Pick one")]))
        let snoozed = card.minimizing(true, until: 1781582400000)
        #expect(snoozed.minimized)
        #expect(snoozed.snoozedUntil == 1781582400000)
        let back = snoozed.minimizing(false)
        #expect(!back.minimized)
        #expect(back.snoozedUntil == nil)
        #expect(card.minimizing(true).snoozedUntil == nil)
    }
}
