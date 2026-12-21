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
    static func read(_ image: CGImage, size: CGSize) async -> PhoneHatsReading {
        // The picture is made once and only read from here on.
        nonisolated(unsafe) let image = image
        return await withCheckedContinuation { done in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = false
                request.automaticallyDetectsLanguage = true
                try? VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
                let lines = (request.results ?? []).compactMap { line(of: $0, in: size) }
                done.resume(returning: PhoneHatsReading(lines: lines.sorted { ($0.frame.minY, $0.frame.minX) < ($1.frame.minY, $1.frame.minX) }, size: size))
            }
        }
    }

    /// One line in window points. Vision boxes each word but not each letter, so a letter's place across its word is
    /// worked out from the system font's widths, which follow a proportional face closely enough to land a hat on
    /// its letter.
    private static func line(of observation: VNRecognizedTextObservation, in size: CGSize) -> PhoneHatsReading.Line? {
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let text = candidate.string
        let units = text.utf16.count
        guard units > 0 else { return nil }
        let toWindow = { (box: CGRect) in
            CGRect(x: box.minX * size.width, y: (1 - box.maxY) * size.height,
                   width: box.width * size.width, height: box.height * size.height)
        }
        let frame = toWindow(observation.boundingBox)
        var centers = [CGFloat](repeating: frame.midX, count: units)
        var boxes = [CGRect](repeating: frame, count: units)
        var index = text.startIndex
        while index < text.endIndex {
            guard !text[index].isWhitespace else { index = text.index(after: index); continue }
            let end = text[index...].firstIndex(where: \.isWhitespace) ?? text.endIndex
            let word = String(text[index..<end])
            let box = (try? candidate.boundingBox(for: index..<end)).map { toWindow($0.boundingBox) } ?? frame
            let font = UIFont.systemFont(ofSize: max(box.height * 0.8, 4))
            let full = max((word as NSString).size(withAttributes: [.font: font]).width, 1)
            let first = text.utf16.distance(from: text.utf16.startIndex, to: index.samePosition(in: text.utf16) ?? text.utf16.startIndex)
            var before: CGFloat = 0
            for (offset, unit) in word.utf16.enumerated() {
                let one = (String(utf16CodeUnits: [unit], count: 1) as NSString).size(withAttributes: [.font: font]).width
                centers[first + offset] = box.minX + (before + one / 2) / full * box.width
                boxes[first + offset] = box
                before += one
            }
            index = end
        }
        return PhoneHatsReading.Line(text: text, frame: frame, centers: centers, boxes: boxes)
    }
}
