import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// The text field of the message box, a card's reply and a task's steer box (INA-171, the captain's Approve and build,
/// "boxes: all three"): a growing text view that keeps what each SwiftUI field gave, its words, placeholder, line range,
/// type, colors, dictation, Scribble and focus, and adds what SwiftUI's own field cannot: Paste and Command-V with a
/// picture on the pasteboard hand the pictures to `onPictures`, and the box types nothing for them, as the Mac's field
/// does (`ComposerField.tsx`, `handlePaste`). Paste is offered for a picture only while `takesPictures` holds.
struct PhoneTextBox: UIViewRepresentable {
    @Binding var text: String
    @Binding var isFocused: Bool
    let placeholder: String
    var lines: ClosedRange<Int> = 1...4
    var identifier: String
    var label: String?
    /// Whether the box takes a pasted picture at this moment, asked each time the menu or Command-V does.
    var takesPictures: () -> Bool = { false }
    var onPictures: ([NSItemProvider]) -> Void = { _ in }
    /// A tap in the box, after the system has placed the caret.
    var onTap: () -> Void = {}

    func makeUIView(context: Context) -> Field {
        let field = Field()
        field.delegate = context.coordinator
        field.backgroundColor = .clear
        field.textContainerInset = .zero
        field.textContainer.lineFragmentPadding = 0
        field.isScrollEnabled = false
        field.adjustsFontForContentSizeCategory = true
        field.font = Self.font
        field.textColor = UIColor(PhoneTheme.text)
        field.tintColor = UIColor(PhoneTheme.accent)
        field.returnKeyType = .default
        field.setContentHuggingPriority(.defaultLow, for: .horizontal)
        field.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        field.placeholderLabel.textColor = UIColor(PhoneTheme.secondary)
        field.placeholderLabel.font = Self.font
        field.placeholderLabel.adjustsFontForContentSizeCategory = true
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        tap.cancelsTouchesInView = false
        tap.delegate = context.coordinator
        field.addGestureRecognizer(tap)
        return field
    }

    func updateUIView(_ field: Field, context: Context) {
        context.coordinator.parent = self
        field.accessibilityIdentifier = identifier
        field.accessibilityLabel = label ?? placeholder
        field.placeholderLabel.text = placeholder
        field.lines = lines
        field.takesPictures = takesPictures
        field.onPictures = onPictures
        if field.text != text { field.text = text }
        field.showsPlaceholder()
        field.invalidateIntrinsicContentSize()
        if isFocused != field.isFirstResponder {
            DispatchQueue.main.async { [weak field] in
                guard let field else { return }
                if isFocused, field.window != nil { field.becomeFirstResponder() }
                else if !isFocused { field.resignFirstResponder() }
            }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: Field, context: Context) -> CGSize? {
        let width = proposal.width ?? 320
        return CGSize(width: width, height: uiView.height(fitting: width))
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    /// SpaceGrotesk at 16 points scaling with the callout style, as `PhoneFont.callout` draws it.
    static var font: UIFont {
        let base = UIFont(name: "SpaceGrotesk-Light", size: 16) ?? .systemFont(ofSize: 16)
        let regular = UIFont(descriptor: base.fontDescriptor.addingAttributes(
            [.traits: [UIFontDescriptor.TraitKey.weight: UIFont.Weight.regular]]), size: 16)
        return UIFontMetrics(forTextStyle: .callout).scaledFont(for: regular)
    }

    final class Coordinator: NSObject, UITextViewDelegate, UIGestureRecognizerDelegate {
        var parent: PhoneTextBox
        init(_ parent: PhoneTextBox) { self.parent = parent }

        func textViewDidChange(_ textView: UITextView) {
            guard let field = textView as? Field else { return }
            if parent.text != field.text { parent.text = field.text }
            field.showsPlaceholder()
            field.invalidateIntrinsicContentSize()
        }
        func textViewDidBeginEditing(_ textView: UITextView) { if !parent.isFocused { parent.isFocused = true } }
        func textViewDidEndEditing(_ textView: UITextView) { if parent.isFocused { parent.isFocused = false } }
        @objc func tapped() { parent.onTap() }
        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }

    final class Field: UITextView {
        let placeholderLabel = UILabel()
        var lines: ClosedRange<Int> = 1...4
        var takesPictures: () -> Bool = { false }
        var onPictures: ([NSItemProvider]) -> Void = { _ in }

        init() {
            super.init(frame: .zero, textContainer: nil)
            placeholderLabel.numberOfLines = 1
            placeholderLabel.isAccessibilityElement = false
            placeholderLabel.translatesAutoresizingMaskIntoConstraints = false
            addSubview(placeholderLabel)
            NSLayoutConstraint.activate([
                placeholderLabel.leadingAnchor.constraint(equalTo: leadingAnchor),
                placeholderLabel.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor),
                placeholderLabel.topAnchor.constraint(equalTo: topAnchor),
            ])
        }
        required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

        func showsPlaceholder() { placeholderLabel.isHidden = !text.isEmpty }

        /// The height of `lines.lowerBound` to `lines.upperBound` lines of this type, holding the words at `width`.
        func height(fitting width: CGFloat) -> CGFloat {
            let line = (font ?? PhoneTextBox.font).lineHeight
            let words = sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
            let height = min(max(words, line * CGFloat(lines.lowerBound)), line * CGFloat(lines.upperBound))
            isScrollEnabled = words > line * CGFloat(lines.upperBound) + 0.5
            return ceil(height)
        }

        override var intrinsicContentSize: CGSize { CGSize(width: UIView.noIntrinsicMetric, height: height(fitting: bounds.width > 0 ? bounds.width : 320)) }

        /// The picture providers on the pasteboard, in order: a pasteboard that holds one is a picture paste.
        private var pastedPictures: [NSItemProvider] {
            guard UIPasteboard.general.hasImages else { return [] }
            return UIPasteboard.general.itemProviders.filter { $0.phoneImageType != nil }
        }

        override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
            if action == #selector(paste(_:)), !pastedPictures.isEmpty { return takesPictures() || UIPasteboard.general.hasStrings }
            return super.canPerformAction(action, withSender: sender)
        }

        override func paste(_ sender: Any?) {
            let pictures = pastedPictures
            guard !pictures.isEmpty, takesPictures() else { return super.paste(sender) }
            onPictures(pictures)
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            placeholderLabel.preferredMaxLayoutWidth = bounds.width
        }
    }
}

extension NSItemProvider {
    /// The first format the provider holds that the photo conversion reads: a picture type that is not a vector one.
    var phoneImageType: UTType? {
        registeredContentTypes.first { $0.conforms(to: .image) && !$0.conforms(to: .svg) }
    }

    /// The bytes of that format, as the system pasteboard offers it.
    @MainActor func phoneImageBytes() async throws -> Data? {
        guard let type = phoneImageType else { return nil }
        return try await withCheckedThrowingContinuation { continuation in
            _ = loadDataRepresentation(forTypeIdentifier: type.identifier) { data, error in
                if let error { continuation.resume(throwing: error) } else { continuation.resume(returning: data) }
            }
        }
    }
}
