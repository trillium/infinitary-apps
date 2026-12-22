import InfinitaryKit
import UIKit
import Vision

/// The words in frame, read from the screen (docs/hats.md, "On the iPhone"). iOS hands an app neither the words its
/// own labels draw nor where their letters sit, so the phone takes a picture of its window, which leaves the hats'
/// own window out, and reads the words in it on the device with Vision. A line keeps each word's box and where each
/// of its characters sits, so a hat can sit over its own letter.
struct PhoneHatsReading: Sendable {
    struct Line: Sendable {
        let text: String
        let frame: CGRect
        /// Each UTF-16 unit's centre across the line and the box of the word it is in, in window points.
        let centers: [CGFloat]
        let boxes: [CGRect]
    }
    let lines: [Line]
    /// The window's size the reading was taken at, so a reading taken before a turn is never drawn after it.
    let size: CGSize
}

enum PhoneHatsScanner {
    /// The window as it shows now, at no more than twice its points, which Vision reads small words at; nil while the
    /// window has no size.
    @MainActor static func picture(of window: UIWindow) -> CGImage? {
        let bounds = window.bounds
        guard bounds.width > 0, bounds.height > 0 else { return nil }
        let format = UIGraphicsImageRendererFormat()
        format.scale = min(window.screen.scale, 2)
        format.opaque = true
        let image = UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in
            window.drawHierarchy(in: bounds, afterScreenUpdates: false)
        }
        return image.cgImage
    }

    /// Reads the words in the picture, off the main thread. Accurate recognition without language correction keeps
    /// each word as drawn, names and numbers included; the fast level misreads them.
    static func read(_ image: CGImage, size: CGSize, icons: [CGRect]) async -> PhoneHatsReading {
        // The picture is made once and only read from here on.
        nonisolated(unsafe) let image = image
        return await withCheckedContinuation { done in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = false
                request.automaticallyDetectsLanguage = true
                let letters = VNDetectTextRectanglesRequest()
                letters.reportCharacterBoxes = true
                try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request, letters])
                let boxes = (letters.results ?? []).flatMap { $0.characterBoxes ?? [] }.map { window($0.boundingBox, size) }
                let lines = (request.results ?? []).compactMap { line(of: $0, letters: boxes, icons: icons, in: size) }
                done.resume(returning: PhoneHatsReading(lines: lines.sorted { ($0.frame.minY, $0.frame.minX) < ($1.frame.minY, $1.frame.minX) }, size: size))
            }
        }
    }

    /// A box Vision gives, from its unit square with the origin at the bottom, in window points.
    private static func window(_ box: CGRect, _ size: CGSize) -> CGRect {
        CGRect(x: box.minX * size.width, y: (1 - box.maxY) * size.height,
               width: box.width * size.width, height: box.height * size.height)
    }

    /// One line in window points. Reading boxes each word but not each letter, so a letter sits where the letter boxes
    /// Vision finds apart from reading put it, when the word's box holds one for each of its characters. Otherwise its
    /// place across the word is worked out from the system font's widths, which miss on a monospaced word or a
    /// ligature by up to half a letter.
    /// Reading takes some icons for characters, such as the Tasks tab's list for "0-", a chevron for "<" or the gear for
    /// "203". A word read over one of `icons`, the symbol and template pictures UIKit draws and the icons marked with
    /// `phoneHatIcon`, is such an icon whatever reading made of it; so is a word with no letter that no letter box falls
    /// in, as another icon SwiftUI draws is. Either is left out of the line as spaces, which keeps each character's place,
    /// and gets no hat; a line of nothing else gives none. Any other word with a letter stays, since the letter boxes miss
    /// some words, such as white words on a coloured button.
    private static func line(of observation: VNRecognizedTextObservation, letters: [CGRect], icons: [CGRect],
                             in size: CGSize) -> PhoneHatsReading.Line? {
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let read = candidate.string
        let units = read.utf16.count
        guard units > 0 else { return nil }
        let toWindow = { (box: CGRect) in window(box, size) }
        let frame = toWindow(observation.boundingBox)
        var centers = [CGFloat](repeating: frame.midX, count: units)
        var boxes = [CGRect](repeating: frame, count: units)
        var shown = Array(read.utf16)
        var index = read.startIndex
        while index < read.endIndex {
            guard !read[index].isWhitespace else { index = read.index(after: index); continue }
            let end = read[index...].firstIndex(where: \.isWhitespace) ?? read.endIndex
            let word = String(read[index..<end])
            let box = (try? candidate.boundingBox(for: index..<end)).map { toWindow($0.boundingBox) } ?? frame
            let first = read.utf16.distance(from: read.utf16.startIndex, to: index.samePosition(in: read.utf16) ?? read.utf16.startIndex)
            let found = letters.filter { box.contains(CGPoint(x: $0.midX, y: $0.midY)) }.sorted { $0.minX < $1.minX }
            if icons.contains(where: { $0.contains(CGPoint(x: box.midX, y: box.midY)) })
                || found.isEmpty && !word.contains(where: \.isLetter) {
                shown.replaceSubrange(first..<(first + word.utf16.count), with: repeatElement(UInt16(0x20), count: word.utf16.count))
                index = end
                continue
            }
            if found.count == word.count {
                var offset = first
                for (character, letter) in zip(word, found) {
                    for _ in 0..<character.utf16.count {
                        centers[offset] = letter.midX
                        boxes[offset] = box
                        offset += 1
                    }
                }
                index = end
                continue
            }
            let font = UIFont.systemFont(ofSize: max(box.height * 0.8, 4))
            let full = max((word as NSString).size(withAttributes: [.font: font]).width, 1)
            var before: CGFloat = 0
            for (offset, unit) in word.utf16.enumerated() {
                let one = (String(utf16CodeUnits: [unit], count: 1) as NSString).size(withAttributes: [.font: font]).width
                centers[first + offset] = box.minX + (before + one / 2) / full * box.width
                boxes[first + offset] = box
                before += one
            }
            index = end
        }
        let text = String(decoding: shown, as: UTF16.self)
        guard text.contains(where: { !$0.isWhitespace }) else { return nil }
        return PhoneHatsReading.Line(text: text, frame: frame, centers: centers, boxes: even(boxes, letters: letters, in: frame))
    }

    /// The line's word boxes from its letters' baseline and capital height, so its hats share one size and one height
    /// over the letters. Vision's word boxes are no measure of the font: two rows of the same words in the same font
    /// can come back one and a half times as tall as each other. A capital is about
    /// seven tenths of the font's size; a line with fewer than three letters boxed keeps Vision's boxes.
    private static func even(_ boxes: [CGRect], letters: [CGRect], in frame: CGRect) -> [CGRect] {
        let inside = letters.filter { frame.contains(CGPoint(x: $0.midX, y: $0.midY)) }
        guard inside.count >= 3 else { return boxes }
        let bottoms = inside.map(\.maxY).sorted()
        let baseline = bottoms[bottoms.count / 2]
        // The tallest letter stands a capital high, so a hat clears the one capital of a word like "Done", which stands
        // about 1.4 times its small letters. A letter standing far above the line's usual height is a joined pair or a
        // mark and is left out.
        let heights = inside.map { baseline - $0.minY }.sorted()
        let usual = heights[Int(Double(heights.count - 1) * 0.85)]
        let tallest = heights[heights.count - 1]
        let capital = tallest <= usual * 1.6 ? tallest : usual
        guard capital > 0 else { return boxes }
        return boxes.map { CGRect(x: $0.minX, y: baseline - capital, width: $0.width, height: capital / 0.7) }
    }
}
