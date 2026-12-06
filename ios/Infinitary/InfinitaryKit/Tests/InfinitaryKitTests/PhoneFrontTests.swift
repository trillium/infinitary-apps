import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's "know which card is at the forefront ... of the mobile phone" (docs/devices.md, "What is in front of
/// the captain"): the phone's report has the shape the computer's `inf:view:front` takes, and goes only when it changes.
struct PhoneFrontTests {
    private let card = PhoneFrontReport(shows: .card(id: "card-a", lifecycle: "life-1", offer: "offer-1"),
                                        inFront: true, here: true, touchedAt: 1_000)

    @Test func shapesTheArgumentAsTheComputerReadsIt() throws {
        let data = try JSONSerialization.data(withJSONObject: card.argument, options: [.sortedKeys])
        #expect(String(data: data, encoding: .utf8)
            == #"{"here":true,"inFront":true,"shows":{"cardId":"card-a","kind":"card","lifecycleId":"life-1","offerId":"offer-1"},"touchedAt":1000,"via":"window"}"#)
        let backgrounded = PhoneFrontReport(shows: .nothing, inFront: false, here: false, touchedAt: nil)
        let other = try JSONSerialization.data(withJSONObject: backgrounded.argument, options: [.sortedKeys])
        #expect(String(data: other, encoding: .utf8)
            == #"{"here":false,"inFront":false,"shows":{"kind":"nothing"},"touchedAt":null,"via":"window"}"#)
    }

    @Test func sendsEachChangeOnceAndLeavingTheFrontAtOnce() {
        var outbox = PhoneFrontOutbox()
        let start = Date(timeIntervalSince1970: 100)
        #expect(outbox.take(card, now: start) != nil)
        #expect(outbox.take(card, now: start.addingTimeInterval(1)) == nil)
        var inactive = card; inactive.inFront = false; inactive.here = false
        #expect(outbox.take(inactive, now: start.addingTimeInterval(1)) != nil)
        var other = inactive; other.shows = .pastCard(id: "card-old")
        #expect(outbox.take(other, now: start.addingTimeInterval(2)) != nil)
    }

    @Test func aTouchAloneWaitsItsInterval() {
        var outbox = PhoneFrontOutbox()
        let start = Date(timeIntervalSince1970: 100)
        _ = outbox.take(card, now: start)
        var touched = card; touched.touchedAt = 1_500
        #expect(outbox.take(touched, now: start.addingTimeInterval(1)) == nil)
        // The held touch says when it may go, so the phone sends it then instead of dropping it.
        #expect(outbox.touchDue == PhoneFrontOutbox.touchEvery - 1)
        #expect(outbox.take(touched, now: start.addingTimeInterval(PhoneFrontOutbox.touchEvery)) != nil)
        #expect(outbox.touchDue == nil)
    }

    @Test func aConnectionThatCameBackOrAFailureSendsTheNewestAgain() {
        var outbox = PhoneFrontOutbox()
        let start = Date(timeIntervalSince1970: 100)
        _ = outbox.take(card, now: start)
        outbox.reconnected()
        #expect(outbox.take(card, now: start.addingTimeInterval(1)) != nil)
        outbox.failed()
        #expect(outbox.take(card, now: start.addingTimeInterval(2)) != nil)
    }
}
