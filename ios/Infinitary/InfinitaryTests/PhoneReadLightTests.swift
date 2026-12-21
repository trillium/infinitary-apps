import InfinitaryKit
import UIKit
import XCTest
@testable import Infinitary

/// The captain's ask, "The read aloud should highlight the section being read, sentence per sentence": the sentence lit is
/// kept where it can be seen, without taking the card from someone who scrolls it. Which sentence is lit is
/// `CardReadingTests`' (InfinitaryKit); how it is drawn is the cards-read-aloud part's.
@MainActor final class PhoneReadLightTests: XCTestCase {
    /// Keeps whether each move it was asked for is animated.
    private final class Scroller: UIScrollView {
        private(set) var animations: [Bool] = []
        var dragged = false
        override var isDragging: Bool { dragged }
        override func setContentOffset(_ offset: CGPoint, animated: Bool) {
            animations.append(animated)
            super.setContentOffset(offset, animated: animated)
        }
    }

    /// An iPhone's screen with a long card on it, and the words of three sentences: on the first screen, and far below it.
    @MainActor private struct Card {
        let window = UIWindow(frame: CGRect(x: 0, y: 0, width: 390, height: 800))
        let scroller = Scroller(frame: CGRect(x: 0, y: 0, width: 390, height: 800))
        let words = UIView(frame: CGRect(x: 0, y: 0, width: 390, height: 4000))
        let follow: PhoneReadFollow

        init(follow: PhoneReadFollow? = nil) {
            self.follow = follow ?? PhoneReadFollow(animates: { false })
            scroller.contentInsetAdjustmentBehavior = .never
            scroller.contentSize = words.frame.size
            scroller.addSubview(words); window.addSubview(scroller)
            window.isHidden = false
        }
        private func light(_ place: CardReadingPlan.Place) -> CardReading.Light {
            .init(card: "c1", line: .init(text: "A card", place: place), sentence: 0..<6)
        }
        func say(_ sentence: Int, top: CGFloat, height: CGFloat = 40, moves: PhoneReadMoves? = nil) {
            follow.lit(light(.body(sentence)), at: CGRect(x: 0, y: top, width: 300, height: height), in: words, moves: moves)
        }
        /// A message, as the app lights one: through a view of its own, the last one's having left the screen before it.
        @discardableResult func sayMessage(_ message: Int, top: CGFloat, after last: UIView? = nil, moves: PhoneReadMoves? = nil) -> UIView {
            last?.removeFromSuperview()
            let view = UIView(frame: CGRect(x: 0, y: top, width: 300, height: 40))
            words.addSubview(view)
            follow.lit(light(.words(message)), at: view.bounds, in: view, moves: moves)
            return view
        }
        /// A message's view as SwiftUI makes one: told what is said in it before it has a place on the card.
        func mark(_ message: Int, top: CGFloat) -> PhoneReadMark {
            let mark = PhoneReadMark(frame: CGRect(x: 0, y: top, width: 300, height: 40))
            mark.stands = { view in follow.lit(light(.words(message)), at: view.bounds, in: view) }
            return mark
        }
        /// The title over a thread, which stands above its scroller.
        func sayThreadTitle(after last: UIView) -> UIView {
            last.removeFromSuperview()
            let view = UIView(frame: CGRect(x: 0, y: 0, width: 300, height: 20))
            window.addSubview(view)
            follow.lit(light(.threadTitle), at: view.bounds, in: view)
            return view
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

    /// A reading started from a card's foot lit its title and left it off the screen when the title's view came late.
    func testASentenceWhoseViewComesToTheScreenLateIsBroughtIntoViewThen() async {
        let card = Card(), mark = card.mark(0, top: 1500)
        await mainQueueTurn()
        XCTAssertEqual(card.scroller.contentOffset.y, 0, "nothing moves for words that are not on the card yet")
        card.words.addSubview(mark)
        card.window.layoutIfNeeded()
        await mainQueueTurn()
        XCTAssertTrue(card.shows(1500), "its sentence is brought in from \(card.scroller.contentOffset)")
    }

    private func mainQueueTurn() async { await withCheckedContinuation { turn in DispatchQueue.main.async { turn.resume() } } }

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

    /// The lit words tell their place again at each update of their view, first the whole text's and then the sentence's
    /// own once its layout is told: a thread dragged away from the message being read went back to it on an iPhone.
    func testSomeoneWhoScrolledAwayIsLeftThereWhenTheSentenceTellsItsPlaceAgain() {
        let card = Card()
        card.say(0, top: 1500)
        card.scroller.contentOffset.y = 0
        card.say(0, top: 1520, height: 20)
        XCTAssertEqual(card.scroller.contentOffset.y, 0, "the sentence told again leaves the card where it was scrolled to")
    }

    /// The lit words told their place again while a thread was dragged away from them and still showed in part, and the
    /// thread went back to them under the finger on an iPhone.
    func testADragIsLeftWhereTheFingerTakesItThoughTheSentenceStillShows() {
        let card = Card()
        card.say(0, top: 1500)
        card.scroller.dragged = true
        card.scroller.contentOffset.y = 1520
        card.say(0, top: 1500, height: 30)
        XCTAssertEqual(card.scroller.contentOffset.y, 1520, "the card stays where the finger has dragged it")
    }

    func testAReadingGoesOnFromOneMessageToTheNextThoughEachHasAViewOfItsOwn() {
        let thread = Card()
        let first = thread.sayMessage(0, top: 100)
        let second = thread.sayMessage(1, top: 1500, after: first)
        XCTAssertTrue(thread.shows(1500), "the second message is brought in from \(thread.scroller.contentOffset)")
        thread.sayMessage(2, top: 2600, after: second)
        XCTAssertTrue(thread.shows(2600), "and the third from \(thread.scroller.contentOffset)")
    }

    func testSomeoneWhoScrolledAwayFromAMessageIsLeftThereUntilOneShowsAgain() {
        let thread = Card()
        let first = thread.sayMessage(0, top: 1500)
        thread.scroller.contentOffset.y = 0
        let second = thread.sayMessage(1, top: 1560, after: first)
        XCTAssertEqual(thread.scroller.contentOffset.y, 0, "the reading leaves the thread where it was scrolled to")
        thread.scroller.contentOffset.y = 1400
        thread.sayMessage(2, top: 2600, after: second)
        XCTAssertTrue(thread.shows(2600), "back at the message, the reading is followed again")
    }

    func testAThreadGoesFromItsTitleToItsFirstMessageWhereverItWasScrolled() {
        let thread = Card()
        let message = thread.sayMessage(4, top: 1500)
        thread.scroller.contentOffset.y = 3200
        let title = thread.sayThreadTitle(after: message)
        XCTAssertEqual(thread.scroller.contentOffset.y, 3200, "the title stands over the thread, so nothing moves for it")
        thread.sayMessage(0, top: 100, after: title)
        XCTAssertTrue(thread.shows(100), "the first message is brought in from \(thread.scroller.contentOffset)")
    }

    func testAThreadOpenedAgainIsFollowedThoughItWasScrolledAwayFromBefore() {
        let thread = Card(), again = Card(follow: thread.follow)
        thread.sayMessage(0, top: 1500)
        thread.scroller.contentOffset.y = 0
        thread.scroller.removeFromSuperview()
        again.sayMessage(1, top: 2600)
        XCTAssertTrue(again.shows(2600))
    }

    func testASentenceMovedDownWithItsCardIsFollowedWhileItShows() {
        let card = Card()
        card.say(0, top: 500)
        card.words.frame.origin.y = 1500; card.scroller.contentSize.height = 5500
        card.scroller.contentOffset.y = 1800
        card.say(1, top: 1700)
        XCTAssertEqual(card.scroller.contentOffset.y, 2820, "the next one comes to the middle of the screen")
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
        let moves = PhoneReadMoves(scroller: "c1") { left += 1; return true }
        card.say(0, top: 100, moves: moves)
        XCTAssertEqual(left, 0)
        card.say(1, top: 1500, moves: moves)
        XCTAssertEqual(left, 1)
    }

    /// An animated scroll's first frames are still at the foot, where a thread takes itself back to it.
    func testAThreadRestingAtItsFootIsLeftInOneStepAndThenScrolls() {
        let thread = Card(follow: PhoneReadFollow(animates: { true }))
        var rests = true
        let moves = PhoneReadMoves(scroller: "c1") { defer { rests = false }; return rests }
        thread.scroller.contentOffset.y = 3200
        let first = thread.sayMessage(0, top: 100, moves: moves)
        thread.sayMessage(1, top: 1500, after: first, moves: moves)
        XCTAssertEqual(thread.scroller.animations, [false, true])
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
