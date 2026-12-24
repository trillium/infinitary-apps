import SwiftUI
import WebKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The captain's ask that the iPhone alpha opens: a Release build of it closed at every launch on an iPhone 17 Pro Max,
/// its main thread's stack full while the first card drew. A simulator gives an app eight times an iPhone's stack, so
/// no journey there closes; this reads how deep the shipped workspace goes instead.
/// The phone check runs this in a Debug build, which uses more stack than the Release build an iPhone runs: after a
/// failure, read the same card in a Release build before blaming the card.
@MainActor final class PhoneCardStackTests: XCTestCase {
    /// The main thread's stack on an iPhone, as its crash report lists it: 1008K.
    private static let phoneStack = 1008 * 1024
    private static let mark: UInt64 = 0xA5A5_A5A5_A5A5_A5A5

    /// The main thread's stack: `low` is its far end, which a call reaches last.
    private var stack: (low: UnsafeMutableRawPointer, size: Int) {
        let size = pthread_get_stacksize_np(pthread_self())
        return (pthread_get_stackaddr_np(pthread_self()) - size, size)
    }

    /// Marks the stack no call is using. It stops 64K short of this call's own frame, room for what the marking calls.
    private func markUnusedStack() {
        var here: UInt8 = 0
        let (low, _) = stack
        withUnsafeMutablePointer(to: &here) { frame in
            _ = memset(low, Int32(Self.mark & 0xFF), UnsafeMutableRawPointer(frame) - low - 64 * 1024)
        }
    }

    /// The most of the stack used at once since it was marked, in bytes.
    private func deepestUse() -> Int {
        let (low, size) = stack
        let words = UnsafeRawBufferPointer(start: low, count: size).bindMemory(to: UInt64.self)
        return size - (words.firstIndex { $0 != Self.mark } ?? words.count) * MemoryLayout<UInt64>.size
    }

    /// Data: the sample's own first card. Completion: its drawn body is revealed at its height.
    func testTheFirstCardDrawsWithinAnIPhonesStack() async throws {
        let session = ReadOnlySession.sample()
        session.start()
        defer { session.stop() }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true; window.rootViewController = nil }

        markUnusedStack()
        window.rootViewController = UIHostingController(rootView: NavigationStack {
            PhoneWorkspace(session: session, tasks: PhoneTasks(session: session), composer: MessageComposer(session: session))
        })
        window.makeKeyAndVisible()
        var deadline = PhoneWaitDeadline(30)
        while !cardBodyDrawn(in: window) {
            if deadline.expired() { throw PhoneError.refused("Never saw the sample's first card drawn") }
            try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
        }

        let used = deepestUse()
        XCTAssertLessThan(used, Self.phoneStack, "Drawing the first card used \(used / 1024)K of the main thread's stack")
    }

    /// A card's web view stands in the window, its page loaded, before the page builds the body. It stops being an
    /// accessibility element of its own only once the shown card's body is drawn and revealed.
    private func cardBodyDrawn(in window: UIWindow) -> Bool {
        var waiting: [UIView] = [window]
        while let view = waiting.popLast() {
            if view is WKWebView, view.accessibilityIdentifier == "card-body", !view.isAccessibilityElement { return true }
            waiting += view.subviews
        }
        return false
    }
}
