import SwiftUI
import UIKit
import XCTest
@testable import Infinitary
@testable import InfinitaryKit

/// The captain's ask (INA-171): Paste and Command-V in the message box, a card's reply field and a task's steer box add
/// pictures. The three boxes are `PhoneTextBox`, which hands pasted pictures to a loop that weighs each pasted picture with `addPhotoBytes`, the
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

    /// A box on screen, as the three boxes draw one: `PhoneTextBox` hands a pasted picture to its owner and pastes words itself.
    private func boxField(takes: Bool, onPictures: @escaping ([NSItemProvider]) -> Void) async throws -> (UIWindow, PhoneTextBox.Field) {
        struct Host: View {
            let takes: Bool
            let onPictures: ([NSItemProvider]) -> Void
            @State var text = ""
            @State var focused = false
            var body: some View {
                PhoneTextBox(text: $text, isFocused: $focused, placeholder: "box", identifier: "paste-test-box",
                             takesPictures: { takes }, onPictures: onPictures)
            }
        }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: Host(takes: takes, onPictures: onPictures))
        window.makeKeyAndVisible()
        func find() -> PhoneTextBox.Field? {
            var queue: [UIView] = [window]
            while let view = queue.popLast() {
                queue.append(contentsOf: view.subviews)
                if let field = view as? PhoneTextBox.Field { return field }
            }
            return nil
        }
        for _ in 0..<50 where find() == nil { try await Task.sleep(for: .milliseconds(100)) }
        let field = try XCTUnwrap(find())
        field.becomeFirstResponder()
        return (window, field)
    }

    func testPasteWithAPictureOnThePasteboardHandsItToTheBoxAndTypesNothing() async throws {
        var handed: [NSItemProvider] = []
        let (window, field) = try await boxField(takes: true) { handed = $0 }
        defer { window.isHidden = true; window.rootViewController = nil; UIPasteboard.general.items = [] }
        UIPasteboard.general.image = UIImage(data: try png(.red))
        XCTAssertTrue(field.canPerformAction(#selector(UIResponderStandardEditActions.paste(_:)), withSender: nil))
        field.paste(nil)
        XCTAssertEqual(handed.count, 1)
        XCTAssertEqual(field.text, "")
    }

    func testPasteWithWordsOnThePasteboardStillPastesWords() async throws {
        var handed: [NSItemProvider] = []
        let (window, field) = try await boxField(takes: true) { handed = $0 }
        defer { window.isHidden = true; window.rootViewController = nil; UIPasteboard.general.items = [] }
        UIPasteboard.general.string = "words"
        field.paste(nil)
        for _ in 0..<50 where field.text.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(field.text, "words")
        XCTAssertTrue(handed.isEmpty)
    }

    func testAPictureWinsOverWordsWhenBothAreOnThePasteboard() async throws {
        var handed: [NSItemProvider] = []
        let (window, field) = try await boxField(takes: true) { handed = $0 }
        defer { window.isHidden = true; window.rootViewController = nil; UIPasteboard.general.items = [] }
        UIPasteboard.general.items = [["public.png": try png(.blue), "public.utf8-plain-text": "caption"]]
        field.paste(nil)
        XCTAssertEqual(handed.count, 1)
        XCTAssertEqual(field.text, "")
    }

    func testAFullBoxOffersNoPasteForAPictureAloneAndTypesNothing() async throws {
        var handed: [NSItemProvider] = []
        let (window, field) = try await boxField(takes: false) { handed = $0 }
        defer { window.isHidden = true; window.rootViewController = nil; UIPasteboard.general.items = [] }
        UIPasteboard.general.image = UIImage(data: try png(.green))
        XCTAssertFalse(field.canPerformAction(#selector(UIResponderStandardEditActions.paste(_:)), withSender: nil))
        field.paste(nil)
        XCTAssertTrue(handed.isEmpty)
    }
}
