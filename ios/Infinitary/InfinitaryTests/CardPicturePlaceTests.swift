import SwiftUI
import WebKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// FORK-1214: a part cut out of a card's picture shows at its own place in the full-screen viewer. The shipped viewer shows
/// a picture the size of a card's wide screenshot, 900 by 420, read from the computer by the name a card gives it, and each
/// test looks for the part's own pixels on the drawn window. A viewer that stays empty, zooms to another part or draws the
/// picture at the wrong size leaves the part missing or out of place.
@MainActor final class CardPicturePlaceTests: XCTestCase {
    private static let size = CGSize(width: 900, height: 420)
    /// Parts of the picture, in its own pixels: one with room on every side, one at the left edge, one in the last corner.
    private static let middle = CGRect(x: 384, y: 180, width: 132, height: 60)
    private static let leftEdge = CGRect(x: 0, y: 60, width: 132, height: 60)
    private static let lastCorner = CGRect(x: 768, y: 360, width: 132, height: 60)

    /// Fitted, the whole picture shows across the viewer, so each part sits at its own share of it.
    func testEachPartSitsAtItsPlaceInTheFittedPicture() async throws {
        let (window, viewer) = try await shown()
        defer { close(window) }
        let (fitted, corner) = Self.fit(viewer.bounds.size)
        for part in [Self.middle, Self.leftEdge, Self.lastCorner] {
            try await expect(part, drawnAt: fitted, CGPoint(x: corner.x + part.minX * fitted, y: corner.y + part.minY * fitted), viewer, window)
        }
    }

    /// A double-tap on a part with room around it shows it at its own size in the middle of the viewer.
    func testADoubleTapOnAPartPutsItInTheMiddle() async throws {
        try await doubleTap(Self.middle) { room in room.width / 2 - 66 }
    }

    /// The picture's left edge stops at the viewer's left edge, so a part there keeps its own distance from it.
    func testADoubleTapAtTheLeftEdgeKeepsThePartAgainstIt() async throws {
        try await doubleTap(Self.leftEdge) { _ in 0 }
    }

    /// The last corner's part ends where the viewer does.
    func testADoubleTapInTheLastCornerKeepsThePartAgainstTheRightEdge() async throws {
        try await doubleTap(Self.lastCorner) { room in room.width - 132 }
    }

    /// The search itself: each part is found where it was cut from, and an empty viewer holds none.
    func testAPartIsFoundOnlyWhereItWasCut() throws {
        let picture = try XCTUnwrap(Shades(Self.picture, size: Self.size))
        for part in [Self.middle, Self.leftEdge, Self.lastCorner] {
            XCTAssertEqual(picture.find(try XCTUnwrap(Shades(Self.picture, size: Self.size, part: part)), within: Self.sameShade), part.origin)
        }
        let blank = UIGraphicsImageRenderer(size: Self.size).image { context in
            UIColor.black.setFill(); context.fill(CGRect(origin: .zero, size: Self.size))
        }
        XCTAssertNil(try XCTUnwrap(Shades(blank, size: Self.size))
            .find(try XCTUnwrap(Shades(Self.picture, size: Self.size, part: Self.middle)), within: Self.sameShade))
    }

    // MARK: The viewer

    /// Double-taps the middle of `part` through the viewer's own handler, then looks for the part at the picture's own size:
    /// `left` across, and down the screen in the middle, or short of it where the page stops scrolling first.
    private func doubleTap(_ part: CGRect, left: (CGSize) -> CGFloat) async throws {
        let (window, viewer) = try await shown()
        defer { close(window) }
        let room = viewer.bounds.size
        let (fitted, corner) = Self.fit(room)
        // A double-tap goes to twice fitted, not to the picture's own size, where the two are this close (`doubleTapScale`).
        try XCTSkipIf(1 / fitted <= 1.05, "This screen already shows the picture at its own size")
        let place = CGPoint(x: corner.x + part.minX * fitted, y: corner.y + part.minY * fitted)
        // Until the page has drawn, the scroll view has nothing to zoom.
        try await expect(part, drawnAt: fitted, place, viewer, window)
        let twice = try XCTUnwrap(viewer.gestureRecognizers?.compactMap { $0 as? UITapGestureRecognizer }
            .first { $0.numberOfTapsRequired == 2 && $0.delegate is WKNavigationDelegate }, "The viewer hears a double-tap")
        let tap = Tap(at: CGPoint(x: place.x + part.width * fitted / 2, y: place.y + part.height * fitted / 2), on: viewer)
        (twice.delegate as? NSObject)?.perform(NSSelectorFromString("doubleTapped:"), with: tap)
        // Fitted, the page is as tall as the viewer, so enlarged it scrolls only by what it grew. An iPad 834 points wide
        // grows this picture 1.08 times, too little to bring a part near its top or bottom to the middle.
        let page = room.height / fitted
        let top = (page - Self.size.height) / 2 + part.minY
        let scrolled = min(max(top + part.height / 2 - room.height / 2, 0), page - room.height)
        try await expect(part, drawnAt: 1, CGPoint(x: left(room), y: top - scrolled), viewer, window)
    }

    /// The scale that fits the picture into the viewer, never past its own pixels, and where its first corner then stands.
    private static func fit(_ room: CGSize) -> (scale: CGFloat, corner: CGPoint) {
        let scale = min(1, room.width / size.width, room.height / size.height)
        return (scale, CGPoint(x: (room.width - size.width * scale) / 2, y: (room.height - size.height * scale) / 2))
    }

    /// A double-tap at a place in the viewer, as its recognizer reads one.
    private final class Tap: UITapGestureRecognizer {
        private let place: CGPoint
        private weak var tapped: UIView?
        init(at place: CGPoint, on view: UIView) { self.place = place; tapped = view; super.init(target: nil, action: nil) }
        override var view: UIView? { tapped }
        override func location(in view: UIView?) -> CGPoint { place }
    }

    /// The sample home's end of a connection, which also answers a card's picture as the computer does.
    private final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket, bytes: String
        init(picture: Data) { bytes = picture.base64EncodedString(); socket = home.connect() }
        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message, let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                  frame["channel"] as? String == PhoneCardRequest.picture.rawValue else { return try await socket.send(message) }
            let answer: [String: Any] = ["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": ["data": bytes, "contentType": "image/png"]]
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func shown() async throws -> (UIWindow, WKWebView) {
        let bytes = try XCTUnwrap(Self.picture.pngData())
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: "picture", deviceID: "picture", name: "Mac"),
                                      phone: nil, sampleHome: nil, dialer: { Computer(picture: bytes) })
        session.start()
        addTeardownBlock { @MainActor in session.stop() }
        let presentation = PhoneJSON.object(["type": .string("image"), "index": .number(0), "pictures": .array([.object([
            "src": .string("app-frame://images/harbour-0123456789abcdef0123456789abcdef.png"), "width": .number(Self.size.width), "height": .number(Self.size.height),
            "alt": .string("Berths listed by harbour"),
        ])])])
        // The host app may still be connecting its scene when the first test starts.
        var connecting = PhoneWaitDeadline(20)
        while UIApplication.shared.connectedScenes.first(where: { $0 is UIWindowScene }) == nil, !connecting.expired() {
            try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
        }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first, "The app connected no scene")
        let window = UIWindow(windowScene: scene)
        window.overrideUserInterfaceStyle = .dark
        window.rootViewController = UIHostingController(rootView: CardMediaView(presentation: presentation, session: session))
        window.makeKeyAndVisible()
        // The page and its picture load on this wait, since all the looks for a part together get at most a minute.
        var opening = PhoneWaitDeadline(20)
        while true {
            window.layoutIfNeeded()
            if let viewer = Self.viewer(in: window), viewer.bounds.width > 0, viewer.url != nil, !viewer.isLoading { return (window, viewer) }
            if opening.expired() {
                close(window)
                XCTFail("The viewer never finished loading its page and picture")
                throw XCTestError(.timeoutWhileWaiting)
            }
            try await Task.sleep(for: .seconds(PhoneWaitDeadline.tick))
        }
    }

    private func close(_ window: UIWindow) { window.isHidden = true; window.rootViewController = nil }

    private static func viewer(in view: UIView) -> WKWebView? {
        if let web = view as? WKWebView, web.accessibilityIdentifier == "card-picture" { return web }
        for sub in view.subviews { if let found = viewer(in: sub) { return found } }
        return nil
    }

    // MARK: The search

    /// How far apart two drawings of the same part may read, of 1 for black against white: the screen's own resampling.
    private static let sameShade: Float = 0.06

    /// Looks for the part in the drawn viewer until it stands within a point of `place`, and keeps the last picture looked at.
    private func expect(_ part: CGRect, drawnAt scale: CGFloat, _ place: CGPoint, _ viewer: WKWebView, _ window: UIWindow,
                        file: StaticString = #filePath, line: UInt = #line) async throws {
        let cut = try XCTUnwrap(Shades(Self.picture, size: Self.size, part: part, scale: scale))
        // The clock counts at most two ticks a look and a look searches for a second or more, so this ends at sixty looks or
        // at the clock's own cap of a minute.
        var deadline = PhoneWaitDeadline(3)
        while true {
            let frame = viewer.convert(viewer.bounds, to: window)
            let drawn = UIGraphicsImageRenderer(bounds: frame).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
            let whole = try XCTUnwrap(Shades(drawn, size: frame.size)), limit = Self.sameShade
            // Off the main thread, which WebKit needs to start a page: searching there kept an iPad's next page from starting
            // for 48 seconds.
            let found = await Task.detached { whole.find(cut, within: limit) }.value
            let there = found.map { abs($0.x - place.x) <= 1 && abs($0.y - place.y) <= 1 } ?? false
            if there || deadline.expired() {
                let kept = XCTAttachment(image: drawn)
                kept.name = "part-\(Int(part.minX))-\(Int(part.minY))"; kept.lifetime = .keepAlways; add(kept)
                let shows = found.map { "The part shows at \($0)" } ?? "The part's own pixels show nowhere in the viewer"
                XCTAssertTrue(there, "\(shows); its place is \(place)", file: file, line: line)
                return
            }
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    /// An image's shades, one for each point, for finding a part of a picture in a drawing of it.
    private struct Shades {
        let width: Int, height: Int
        let values: [Float]

        /// `part` of an image drawn at `scale`, or the whole image, `size` points large.
        init?(_ image: UIImage, size: CGSize, part: CGRect? = nil, scale: CGFloat = 1) {
            let part = part ?? CGRect(origin: .zero, size: size)
            let width = Int((part.width * scale).rounded()), height = Int((part.height * scale).rounded())
            var bytes = [UInt8](repeating: 0, count: width * height)
            let drawn = bytes.withUnsafeMutableBytes { buffer -> Bool in
                guard let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                              space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
                context.interpolationQuality = .high
                context.translateBy(x: 0, y: CGFloat(height)); context.scaleBy(x: 1, y: -1)
                UIGraphicsPushContext(context)
                image.draw(in: CGRect(x: -part.minX * scale, y: -part.minY * scale, width: size.width * scale, height: size.height * scale))
                UIGraphicsPopContext()
                return true
            }
            guard drawn else { return nil }
            self.width = width; self.height = height
            values = bytes.map { Float($0) / 255 }
        }

        /// Where `part` fits best with its shades no further apart than `limit` on average, or nil when it fits nowhere.
        /// The part's brightest and darkest points come first, and a place is left as soon as it cannot win, since
        /// weighing every point at every place takes an unoptimized build minutes.
        func find(_ part: Shades, within limit: Float) -> CGPoint? {
            guard part.width <= width, part.height <= height else { return nil }
            let usual = part.values.sorted()[part.values.count / 2]
            let order = part.values.indices.sorted { abs(part.values[$0] - usual) > abs(part.values[$1] - usual) }
            let steps = order.map { $0 / part.width * width + $0 % part.width }, shades = order.map { part.values[$0] }
            var least = limit * Float(steps.count)
            var best: CGPoint?
            values.withUnsafeBufferPointer { whole in steps.withUnsafeBufferPointer { steps in shades.withUnsafeBufferPointer { shades in
                for top in 0...(height - part.height) { for left in 0...(width - part.width) {
                    let corner = top * width + left
                    var sum: Float = 0
                    var next = 0
                    while next < steps.count, sum < least { sum += abs(whole[corner + steps[next]] - shades[next]); next += 1 }
                    if sum < least { least = sum; best = CGPoint(x: left, y: top) }
                } }
            } } }
            return best
        }
    }

    // MARK: The picture

    /// A list as a card's screenshot shows one: a row a line, no two alike, so every part is in the picture once.
    private static let picture: UIImage = {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1; format.opaque = true
        let rows = [("Amber Quay", "berth 4 cleared", "09:12"), ("Bell Reach", "dredging, two boats held", "09:26"),
                    ("Cinder Point", "exit 1 after 3 tries", "09:31"), ("Dover Steps", "pilot aboard", "09:44"),
                    ("Elm Basin", "waiting on the tide", "10:02"), ("Fern Lock", "gate open, 6 through", "10:19"),
                    ("Gull Wharf", "crane 2 stopped", "10:37")]
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor(red: 0.08, green: 0.1, blue: 0.15, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            for (row, words) in rows.enumerated() {
                let top = CGFloat(row) * 60
                UIColor(red: 0.3 + 0.08 * CGFloat(row), green: 0.75 - 0.07 * CGFloat(row), blue: 0.6, alpha: 1).setFill()
                context.fill(CGRect(x: 0, y: top + 6, width: 14 + 6 * CGFloat(row), height: 48))
                let look: [NSAttributedString.Key: Any] = [.font: UIFont.monospacedSystemFont(ofSize: 20, weight: .semibold), .foregroundColor: UIColor.white]
                (words.0 as NSString).draw(at: CGPoint(x: 70, y: top + 16), withAttributes: look)
                (words.1 as NSString).draw(at: CGPoint(x: 360, y: top + 16), withAttributes: look)
                (words.2 as NSString).draw(at: CGPoint(x: 800, y: top + 16), withAttributes: look)
            }
        }
    }()
}
