import InfinitaryKit
import PhotosUI
import UniformTypeIdentifiers
import SwiftUI

/// The photos a box takes from the library picker, in order, as far as its home takes them (`PhonePictureBudget`): the
/// message box, a card's field and a task's steer box share it. `failed` is the box's own words for a photo Photos did
/// not hand over; a photo past a whole set's budget is left out with the Mac's words for that budget, and the next one
/// is still weighed, as the Mac's box weighs a paste. Returns what to say under the box, or nil.
@MainActor func addPickedPhotos(_ items: [PhotosPickerItem], to photos: Binding<[PhonePhoto]>, sets: Bool,
                                failed: String) async -> String? {
    await addPhotoBytes(items.map { item in { try await item.loadTransferable(type: Data.self) } },
                        to: photos, sets: sets, failed: failed)
}

/// The same weighing for pictures that arrive as bytes: each loader hands over one picture's bytes, or nil for one the
/// source could not give.
@MainActor func addPhotoBytes(_ loads: [() async throws -> Data?], to photos: Binding<[PhonePhoto]>, sets: Bool,
                              failed: String) async -> String? {
    var problem: String?
    for load in loads {
        guard PhonePictureBudget.hasRoom(held: photos.wrappedValue.map(\.data.count), sets: sets) else {
            return phonePicturesBudgetWords(sets: sets, failed: failed)
        }
        do {
            guard let bytes = try await load() else { throw PhoneError.refused(failed) }
            try Task.checkCancellation()
            let photo = try PhonePhoto(bytes: bytes)
            guard PhonePictureBudget.takes(photo.data.count, held: photos.wrappedValue.map(\.data.count), sets: sets) else {
                problem = phonePicturesBudgetWords(sets: sets, failed: failed)
                continue
            }
            photos.wrappedValue.append(photo)
        } catch is CancellationError { return problem }
        catch { problem = error.localizedDescription }
    }
    return problem
}

/// The words for a photo a box has no room for: the whole set's budget, in the Mac's words, where the home takes one.
@MainActor func phonePicturesBudgetWords(sets: Bool, failed: String) -> String {
    sets ? PhoneMessages.composerPicturesBudget(max: (PhoneLimits.messagePictures / (1024 * 1024)).formatted()) : failed
}

/// A box's photos as removable chips in one row that scrolls sideways, as the message box draws them.
struct PhonePhotoChips: View {
    @Binding var photos: [PhonePhoto]
    let identifier: String
    var body: some View {
        ScrollView(.horizontal) {
            HStack {
                ForEach(photos) { photo in
                    Button { photos.removeAll { $0.id == photo.id } } label: {
                        Image(uiImage: photo.image).resizable().scaledToFill()
                            .frame(width: 44, height: 44).clipped()
                            .overlay(alignment: .topTrailing) { Image(systemName: "xmark.circle.fill").foregroundStyle(PhoneTheme.text, PhoneTheme.surface) }
                    }.accessibilityLabel(PhoneMessages.phoneCommonRemovePhoto()).accessibilityIdentifier(identifier)
                }
            }
        }
    }
}

extension View {
    /// Lets Paste and Command-V in a text box add the pasted pictures to `photos`, weighed as the picker's are; words on
    /// the pasteboard still paste as words. The box it sits behind is the text input whose frame covers it. `enabled` is false where the
    /// box takes no pictures, so a picture on the pasteboard pastes nothing there.
    func phonePastesPictures(into photos: Binding<[PhonePhoto]>, problem: Binding<String?>, sets: Bool,
                             failed: String, enabled: Bool = true) -> some View {
        background(PhonePasteProbe(enabled: enabled) { providers in
            Task { @MainActor in
                let loads: [() async throws -> Data?] = providers.map { provider in { try await provider.phoneImageBytes() } }
                if let words = await addPhotoBytes(loads, to: photos, sets: sets, failed: failed) { problem.wrappedValue = words }
            }
        })
    }
}

extension NSItemProvider {
    /// The bytes of the first picture format the provider holds, as the system pasteboard offers it.
    @MainActor func phoneImageBytes() async throws -> Data? {
        guard let type = registeredContentTypes.first(where: { $0.conforms(to: .image) }) else { return nil }
        return try await withCheckedThrowingContinuation { continuation in
            _ = loadDataRepresentation(forTypeIdentifier: type.identifier) { data, error in
                if let error { continuation.resume(throwing: error) } else { continuation.resume(returning: data) }
            }
        }
    }
}

/// Finds the UIKit text input SwiftUI draws under the box it sits behind (the one whose frame covers it most), and makes it take pictures
/// from the pasteboard: the input's paste configuration accepts images as well as words, and its paste delegate hands
/// each picture to `take` and leaves words to the input's own paste.
struct PhonePasteProbe: UIViewRepresentable {
    let enabled: Bool
    let take: ([NSItemProvider]) -> Void

    func makeUIView(context: Context) -> Probe { let view = Probe(); view.isUserInteractionEnabled = false; return view }
    func updateUIView(_ view: Probe, context: Context) {
        view.enabled = enabled
        view.take = take
        view.attach()
    }

    final class Probe: UIView, UITextPasteDelegate {
        var enabled = true
        var take: ([NSItemProvider]) -> Void = { _ in }
        private weak var input: UIView?

        override func didMoveToWindow() { super.didMoveToWindow(); DispatchQueue.main.async { [weak self] in self?.attach() } }
        override func layoutSubviews() { super.layoutSubviews(); attach() }

        func attach() {
            guard let window else { return }
            let mine = convert(bounds, to: window)
            var best: (view: UIView, area: CGFloat)?
            var queue: [UIView] = [window]
            while let view = queue.popLast() {
                queue.append(contentsOf: view.subviews)
                guard view is UITextView || view is UITextField else { continue }
                let overlap = view.convert(view.bounds, to: window).intersection(mine)
                let area = overlap.isNull ? 0 : overlap.width * overlap.height
                if area > (best?.area ?? 0) { best = (view, area) }
            }
            guard let found = best?.view else { return }
            if input !== found { input = found }
            if let text = found as? UITextView {
                text.pasteDelegate = self
                text.pasteConfiguration = Self.configuration(text.pasteConfiguration)
            } else if let text = found as? UITextField {
                text.pasteDelegate = self
                text.pasteConfiguration = Self.configuration(text.pasteConfiguration)
            }
        }

        private static func configuration(_ current: UIPasteConfiguration?) -> UIPasteConfiguration {
            let types = (current?.acceptableTypeIdentifiers ?? []) + [UTType.image.identifier]
            return UIPasteConfiguration(acceptableTypeIdentifiers: Array(Set(types)))
        }

        func textPasteConfigurationSupporting(_ supporting: UITextPasteConfigurationSupporting,
                                              transform item: UITextPasteItem) {
            let provider = item.itemProvider
            let holdsWords = provider.hasItemConformingToTypeIdentifier(UTType.text.identifier)
            guard !holdsWords, provider.registeredContentTypes.contains(where: { $0.conforms(to: .image) }) else {
                item.setDefaultResult()
                return
            }
            item.setNoResult()
            if enabled { take([provider]) }
        }
    }
}
