import InfinitaryKit
import SwiftUI
import UIKit
import WebKit
import XCTest
@testable import Infinitary

/// A program's place on the shown card holds while the card settles at the size its ask brought (docs/screens.md, "Moving
/// what a screen shows"). Readings: the screens part's chart card on an iPad on its side, 2643.5 points of content in a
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

    /// The scroller puts its offset on the screen's pixel grid, so a held place reads within one pixel of where it went:
    /// on an iPhone's three pixels a point 2247.5 reads 2247.67, and on an iPad's two 1321.75 reads 1322.
    private func assertPlace(_ scroller: UIScrollView, _ place: CGFloat, file: StaticString = #filePath,
                             line: UInt = #line) throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        XCTAssertEqual(scroller.contentOffset.y, place, accuracy: 1 / scene.screen.scale, file: file, line: line)
    }

    /// The iPad screens part's failure: a program restored the card just after the person maximized it and asked for its
    /// end; the place went on while the scroller was still maximized, and the restored card stood at 0.95.
    func testAPlaceHoldsAsTheScrollerTakesItsRestoredHeight() throws {
        let (scroller, body) = card(height: 503.5)
        body.heldPlace.hold(.end, glides: false, now: 100)
        body.heldPlace.keep(now: 100.016)
        try assertPlace(scroller, 2140)
        scroller.frame.size.height = 396
        body.heldPlace.keep(now: 100.1)
        try assertPlace(scroller, 2247.5)
    }

    /// A person's own move within the hold stands, as any press or key ends the Mac's hold: a program put the restored card
    /// at half of everything it holds, and Command-J then steps to a question 40 points tall, 2400 points down the body, which comes to the
    /// middle of the 396-point room.
    func testAPersonsStepToAQuestionEndsTheHold() throws {
        let (scroller, body) = card(height: 396)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true; scroller.removeFromSuperview() }
        window.frame = CGRect(x: 0, y: 0, width: 857, height: 396)
        window.addSubview(scroller)
        body.heldPlace.hold(.fraction(0.5), glides: false, now: 100)
        body.heldPlace.keep(now: 100.016)
        try assertPlace(scroller, 1321.75)
        body.reveal(CGRect(x: 0, y: 2400, width: 1, height: 40), animated: false)
        body.heldPlace.keep(now: 100.1)
        try assertPlace(scroller, 2222)
    }

    /// The hold is the ask's alone: two seconds on, the scroller stays where a later change of size leaves it.
    func testAPlaceStopsHoldingTwoSecondsAfterItsAsk() throws {
        let (scroller, body) = card(height: 503.5)
        body.heldPlace.hold(.end, glides: false, now: 100)
        body.heldPlace.keep(now: 100.016)
        scroller.frame.size.height = 396
        body.heldPlace.keep(now: 102)
        try assertPlace(scroller, 2140)
    }

    /// "the ability to smooth scroll to a point": the card passes through places on its way, half of it at half time, and
    /// rests at the place asked; the person's own move on the way leaves it where it is.
    func testAGlideArrivesAndThePersonStopsIt() throws {
        let (scroller, body) = card(height: 503.5)
        body.heldPlace.hold(.end, glides: true, now: 100)
        body.heldPlace.keep(now: 100 + PhoneHeldPlace.glide / 2)
        try assertPlace(scroller, 1070)
        body.heldPlace.keep(now: 100 + PhoneHeldPlace.glide)
        try assertPlace(scroller, 2140)

        body.heldPlace.hold(.top, glides: true, now: 200)
        body.heldPlace.keep(now: 200 + PhoneHeldPlace.glide / 2)
        body.heldPlace.release()
        body.heldPlace.keep(now: 200 + PhoneHeldPlace.glide)
        try assertPlace(scroller, 1070)
    }

    /// Review of this change: a maximize was answered with the place from before it, since the card stood at rest until the
    /// new height reached its scroller frames later: 396 of 2643.5 points in view restored, 503.5 maximized.
    func testAPlaceSettlesOnceTheNewSizeReachesTheScroller() async {
        func scrolled(height: CGFloat) -> PhoneCardPlace.Scrolled {
            .init(ScrollGeometry(contentOffset: .zero, contentSize: CGSize(width: 857, height: 2643.5), contentInsets: EdgeInsets(),
                                 containerSize: CGSize(width: 857, height: height)))
        }
        let place = PhoneCardPlace()
        place.scrolled(scrolled(height: 396))
        await place.settles()
        XCTAssertEqual(place.rested?.bottom, 0.15)
        Task { try? await Task.sleep(for: .milliseconds(100)); place.scrolled(scrolled(height: 503.5)) }
        await place.settles()
        XCTAssertEqual(place.rested?.bottom, 0.19)
    }
}
