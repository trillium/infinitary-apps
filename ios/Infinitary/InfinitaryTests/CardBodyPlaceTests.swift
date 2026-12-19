import UIKit
import WebKit
import XCTest
@testable import Infinitary

/// A program's place on the shown card holds while the card settles at the size its ask brought (docs/screens.md, "How a
/// screen views its card"). Readings: the screens part's chart card on an iPad on its side, 2643.5 points of content in a
/// scroller 503.5 points tall while maximized and 396 restored.
@MainActor final class CardBodyPlaceTests: XCTestCase {
    private func card(height: CGFloat) -> (scroller: UIScrollView, body: CardBodyView) {
        let scroller = UIScrollView(frame: CGRect(x: 0, y: 0, width: 857, height: height))
        scroller.contentInsetAdjustmentBehavior = .never
        scroller.contentSize = CGSize(width: 857, height: 2643.5)
        let body = CardBodyView(frame: CGRect(x: 0, y: 0, width: 825, height: 2529.4), configuration: WKWebViewConfiguration())
        scroller.addSubview(body)
        return (scroller, body)
    }

    /// The iPad screens part's failure: a program restored the card just after the person maximized it and asked for its
    /// end; the place went on while the scroller was still maximized, and the restored card stood at 0.95.
    func testAPlaceHoldsAsTheScrollerTakesItsRestoredHeight() {
        let (scroller, body) = card(height: 503.5)
        body.hold(1, now: 100)
        body.keepPlace(now: 100.016)
        XCTAssertEqual(scroller.contentOffset.y, 2140)
        scroller.frame.size.height = 396
        body.keepPlace(now: 100.1)
        XCTAssertEqual(scroller.contentOffset.y, 2247.5)
    }

    /// A person's own move within the hold stands, as any press or key ends the Mac's hold: a program put the restored card
    /// at its middle, and Command-J then steps to a question 40 points tall, 2400 points down the body, which comes to the
    /// middle of the 396-point room.
    func testAPersonsStepToAQuestionEndsTheHold() throws {
        let (scroller, body) = card(height: 396)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true; scroller.removeFromSuperview() }
        window.frame = CGRect(x: 0, y: 0, width: 857, height: 396)
        window.addSubview(scroller)
        body.hold(0.5, now: 100)
        body.keepPlace(now: 100.016)
        XCTAssertEqual(scroller.contentOffset.y, 1123.75)
        body.reveal(CGRect(x: 0, y: 2400, width: 1, height: 40), animated: false)
        body.keepPlace(now: 100.1)
        XCTAssertEqual(scroller.contentOffset.y, 2222)
    }

    /// The hold is the ask's alone: two seconds on, the scroller stays where a later change of size leaves it.
    func testAPlaceStopsHoldingTwoSecondsAfterItsAsk() {
        let (scroller, body) = card(height: 503.5)
        body.hold(1, now: 100)
        body.keepPlace(now: 100.016)
        scroller.frame.size.height = 396
        body.keepPlace(now: 102)
        XCTAssertEqual(scroller.contentOffset.y, 2140)
    }
}
