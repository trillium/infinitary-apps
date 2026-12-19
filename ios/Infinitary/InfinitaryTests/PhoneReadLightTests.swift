import InfinitaryKit
import UIKit
import XCTest
@testable import Infinitary

/// The captain's ask, "The read aloud should highlight the section being read, sentence per sentence": the sentence lit is
/// kept where it can be seen, without taking the card from someone who scrolls it. Which sentence is lit is
/// `CardReadingTests`' (InfinitaryKit); how it is drawn is the cards-media part's.
@MainActor final class PhoneReadLightTests: XCTestCase {
    /// An iPhone's screen with a long card on it, and the words of three sentences: on the first screen, and far below it.
    @MainActor private struct Card {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 800))
        let scroller = UIScrollView(frame: CGRect(x: 0, y: 0, width: 390, height: 800))
        let words = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 4000))
        let follow = PhoneReadFollow(animates: { false })

        init() {
            scroller.contentInsetAdjustmentBehavior = .never
            scroller.contentSize = words.frame.size
            scroller.addSubview(words); window.addSubview(scroller)
            window.isHidden = false
        }
        func say(_ sentence: Int, top: CGFloat, height: CGFloat = 40, moves: PhoneReadMoves? = nil) {
            let light = CardReading.Light(card: "c1", line: .init(text: "A card", place: .body(sentence)), sentence: 0..<6)
            follow.lit(light, at: CGRect(x: 0, y: top, width: 300, height: height), in: words, moves: moves)
        }
        func shows(_ top: CGFloat, height: CGFloat = 40) -> Bool {
            top >= scroller.contentOffset.y && top + height <= scroller.contentOffset.y + 800
        }
    }

    func testTheSentenceBeingSaidIsBroughtIntoViewAndTheNextOnesFollow() {
        let card = Card()
        card.say(0, top: 1500)
        XCTAssertTrue(card.shows(1500), "the reading's first sentence is brought in from \(card.scroller.contentOffset)")
        card.say(1, top: 2600)
        XCTAssertTrue(card.shows(2600), "the next one follows it")
    }

    func testASentenceAlreadyInViewMovesNothing() {
        let card = Card()
        card.scroller.contentOffset.y = 100
        card.say(0, top: 110); card.say(1, top: 850)
        XCTAssertEqual(card.scroller.contentOffset.y, 100)
    }

    func testSomeoneWhoScrolledAwayIsLeftThereUntilTheSentenceShowsAgain() {
        let card = Card()
        card.say(0, top: 1500)
        card.scroller.contentOffset.y = 0
        card.say(1, top: 1560)
        XCTAssertEqual(card.scroller.contentOffset.y, 0, "the reading leaves the card where it was scrolled to")
        card.scroller.contentOffset.y = 1400
        card.say(2, top: 2600)
        XCTAssertTrue(card.shows(2600), "back at the sentence, the reading is followed again")
    }

    func testANewReadingIsFollowedWhereverTheLastOneWasLeft() {
        let card = Card()
        card.say(0, top: 1500)
        card.scroller.contentOffset.y = 0
        card.follow.began()
        card.say(1, top: 2600)
        XCTAssertTrue(card.shows(2600))
    }

    func testASentenceTallerThanTheScreenShowsFromItsFirstLine() {
        let card = Card()
        card.say(0, top: 1500, height: 1000)
        XCTAssertEqual(card.scroller.contentOffset.y, 1500)
    }

    func testAThreadLeavesItsFootOnlyWhenTheReadingMovesIt() {
        let card = Card()
        var left = 0
        let moves = PhoneReadMoves(scroller: "c1") { left += 1 }
        card.say(0, top: 100, moves: moves)
        XCTAssertEqual(left, 0)
        card.say(1, top: 1500, moves: moves)
        XCTAssertEqual(left, 1)
    }

    /// The captain's standing ask: a new feature stands behind a setting that is on at first.
    func testTheLightIsOnAtFirstAndOffLightsNothingWhileTheReadingGoesOn() throws {
        let name = "PhoneReadLightTests"
        let fresh = try XCTUnwrap(UserDefaults(suiteName: name))
        fresh.removePersistentDomain(forName: name)
        XCTAssertTrue(CardReader.savedHighlight(fresh))
        fresh.set(false, forKey: CardReader.highlightKey)
        XCTAssertFalse(CardReader.savedHighlight(fresh))
        fresh.removePersistentDomain(forName: name)

        let reader = CardReader.shared, highlights = reader.highlights, enabled = UserDefaults.standard.object(forKey: CardReader.enabledKey)
        defer { reader.stop(); reader.highlights = highlights; UserDefaults.standard.set(enabled, forKey: CardReader.enabledKey) }
        UserDefaults.standard.set(true, forKey: CardReader.enabledKey)
        reader.highlights = true
        reader.start(card: "c1", lines: [.init(text: "Merge the footer fix", place: .title)])
        XCTAssertEqual(reader.light("c1")?.line.place, .title)
        XCTAssertNil(reader.light("c2"), "another card has no light")
        reader.highlights = false
        XCTAssertNil(reader.light("c1"))
        XCTAssertTrue(reader.isReading("c1"))
    }
}
