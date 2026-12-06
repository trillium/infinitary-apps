import InfinitaryKit
import PhotosUI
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

/// The same loop for pictures a box was handed from the pasteboard: each provider's bytes through `PhonePhoto(bytes:)`,
/// the box's budget and, for a picture the pasteboard did not hand over, the catalog's own words for a paste.
@MainActor func addPastedPhotos(_ providers: [NSItemProvider], to photos: Binding<[PhonePhoto]>, sets: Bool) async -> String? {
    await addPhotoBytes(providers.map { provider in { try await provider.phoneImageBytes() } },
                        to: photos, sets: sets, failed: PhoneMessages.phoneComposerPasteFailed())
}
