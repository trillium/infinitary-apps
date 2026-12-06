import SwiftUI
import UIKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The captain's ask (INA-171): Paste and Command-V in the message box, a card's reply field and a task's steer box add
/// pictures. The three boxes share `phonePastesPictures`, which weighs each pasted picture with `addPhotoBytes`, the
/// weighing the library picker already uses, so these read what a box holds after a paste.
@MainActor final class PhonePastePicturesTests: XCTestCase {
    private final class Box { var photos: [PhonePhoto] = [] }

    private func png(_ color: UIColor, side: CGFloat = 40) throws -> Data {
        let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { context in
            color.setFill(); context.fill(CGRect(x: 0, y: 0, width: side, height: side))
        }
        return try XCTUnwrap(image.pngData())
    }

    private func paste(_ pictures: [Data?], into box: Box, sets: Bool) async -> String? {
        let binding = Binding(get: { box.photos }, set: { box.photos = $0 })
        return await addPhotoBytes(pictures.map { bytes in { bytes } }, to: binding, sets: sets, failed: "not added")
    }

    func testPastedPicturesJoinTheBoxInOrder() async throws {
        let box = Box()
        let words = await paste([try png(.red), try png(.blue)], into: box, sets: true)
        XCTAssertNil(words)
        XCTAssertEqual(box.photos.count, 2)
        XCTAssertTrue(box.photos[0].wire["data"] != box.photos[1].wire["data"])
    }

    func testAPastePastTheFourPictureCountOfAHomeWithoutSetsKeepsFourAndSaysSo() async throws {
        let box = Box()
        let words = await paste(try (0..<5).map { _ in try png(.green) }, into: box, sets: false)
        XCTAssertEqual(box.photos.count, PhoneLimits.images)
        XCTAssertEqual(words, "not added")
    }

    func testBytesThatAreNoPictureAddNothingAndSayTheBoxsWords() async throws {
        let box = Box()
        let words = await paste([Data("not a picture".utf8), nil], into: box, sets: true)
        XCTAssertTrue(box.photos.isEmpty)
        XCTAssertNotNil(words)
    }

    /// A box on screen, as the three boxes draw one: Paste with a picture on the pasteboard adds it, and Paste with words
    /// on it still pastes the words.
    private struct Host: View {
        let box: Box
        @State var text = ""
        @State var photos: [PhonePhoto] = []
        @State var problem: String?
        let onChange: () -> Void
        var body: some View {
            TextField("box", text: $text, axis: .vertical).accessibilityIdentifier("paste-test-box")
                .phonePastesPictures(into: $photos, problem: $problem, sets: true, failed: "not added")
                .onChange(of: photos.count) { box.photos = photos; onChange() }
                .onChange(of: text) { onChange() }
        }
    }

    func testPasteInABoxAddsAPictureAndStillPastesWords() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        let box = Box()
        var typed = ""
        let host = UIHostingController(rootView: Host(box: box, onChange: {}))
        window.rootViewController = host
        window.makeKeyAndVisible()
        defer { window.isHidden = true; window.rootViewController = nil; UIPasteboard.general.items = [] }
        func input() -> UITextView? {
            var queue: [UIView] = [window]
            while let view = queue.popLast() {
                queue.append(contentsOf: view.subviews)
                if let text = view as? UITextView { return text }
            }
            return nil
        }
        for _ in 0..<50 where input()?.pasteDelegate == nil { try await Task.sleep(for: .milliseconds(100)) }
        let field = try XCTUnwrap(input())
        XCTAssertNotNil(field.pasteDelegate)
        field.becomeFirstResponder()

        UIPasteboard.general.image = UIImage(data: try png(.red))
        field.paste(nil)
        for _ in 0..<50 where box.photos.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(box.photos.count, 1)
        typed = field.text
        XCTAssertEqual(typed, "")

        UIPasteboard.general.string = "words"
        field.paste(nil)
        for _ in 0..<50 where field.text.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(field.text, "words")
        XCTAssertEqual(box.photos.count, 1)
    }
}
