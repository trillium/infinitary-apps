import Foundation

/// The computer's line enders (`inf:settings:line-enders:get`, docs/composer.md, "Line enders"): the switch and the
/// words, which the phone reads of a computer that lists `line-enders-settings` and otherwise leaves its boxes alone.
public struct PhoneLineEnderSettings: Codable, Equatable, Sendable {
    public let enabled: Bool
    public let words: [String]

    public init(enabled: Bool, words: [String]) { self.enabled = enabled; self.words = words }
}

/// The last word of a message that sends what stands before it. The match is the desktop's (`src/shared/lineEnders.ts`),
/// written again here and held to it by the table the desktop's tests read (`PhoneLineEndersTests`).
public enum PhoneLineEnders {
    public struct Match: Equatable, Sendable {
        /// The text that sends: without the word and the joiner that led into it; may be empty.
        public let rest: String
        /// The text up to the end of the word, which names one ender in one place.
        public let through: String
    }

    /// How long the box stays tinted before the word goes and the rest is sent.
    public static let wait: TimeInterval = Double(PhoneContract.lineEnderWaitMs) / 1000

    // `\z` is the end of the text, where the desktop's `$` is: ICU's `$` would also stop before a final line break.
    private static let lastWord = try! NSRegularExpression(
        pattern: #"(?<=^|[\s,;:!?("“‘–—])[\p{L}\p{M}\p{N}'’]+(?=[\s.,;:!?…–—-]*\z)"#)

    private static func fold(_ word: String) -> String { word.lowercased().replacingOccurrences(of: "’", with: "'") }

    /// The line ender `text` ends with, or nil.
    public static func match(_ text: String, words: [String]) -> Match? {
        let whole = text as NSString
        guard let found = lastWord.firstMatch(in: text, range: NSRange(location: 0, length: whole.length)),
              words.contains(where: { fold($0) == fold(whole.substring(with: found.range)) }) else { return nil }
        return Match(rest: tidy(whole.substring(to: found.range.location)),
                     through: whole.substring(to: found.range.location + found.range.length))
    }

    /// Where the edit that turned `old` into `new` ends in `new`, in UTF-16 units: the text after it is the same in both.
    public static func editEnd(old: String, new: String) -> Int {
        let a = Array(old.utf16), b = Array(new.utf16)
        var head = 0
        while head < a.count, head < b.count, a[head] == b[head] { head += 1 }
        // The shared tail stops at the shared head, so text added in the same letters the box ended in still counts.
        var same = 0
        while same < a.count - head, same < b.count - head, a[a.count - 1 - same] == b[b.count - 1 - same] { same += 1 }
        return b.count - same
    }

    /// Drops the joiner left in front of the word ("status, " becomes "status.") and the space. Line breaks inside stay.
    private static func tidy(_ text: String) -> String {
        var trimmed = Substring(text)
        while let last = trimmed.last, last.isWhitespace { trimmed = trimmed.dropLast() }
        let joiners: Set<Character> = [",", ";", ":", "-", "–", "—"]
        guard let last = trimmed.last, joiners.contains(last) else { return String(trimmed) }
        var bare = trimmed
        while let end = bare.last, end.isWhitespace || joiners.contains(end) { bare = bare.dropLast() }
        guard let end = bare.last else { return "" }
        return ".!?…".contains(end) ? String(bare) : String(bare) + "."
    }
}

/// One message box's wait (docs/composer.md, "Line enders"): a typed edit that leaves an ender last arms it, any further
/// edit, Escape or a draft replaced from outside ends it, and when it runs out the word goes and the rest is handed to
/// `send`. Only edits the field makes reach `edited`, so a restored, recalled or put-back draft never starts one.
@MainActor @Observable
public final class PhoneLineEnderWait {
    /// What the wait reads when it runs out, so a box that changed while it waited is judged as it stands.
    public struct Reading {
        public var text: String
        public var settings: PhoneLineEnderSettings?
        /// Something holds the box: a send under way, or a computer that takes no message now.
        public var blocked: Bool
        public init(text: String, settings: PhoneLineEnderSettings?, blocked: Bool) {
            self.text = text; self.settings = settings; self.blocked = blocked
        }
    }

    /// The box is tinted.
    public private(set) var waiting = false
    /// Something holds the box now; the box's view writes it, so `reading` never has to capture that view.
    public var blocked = false
    public var reading: () -> Reading = { Reading(text: "", settings: nil, blocked: true) }
    /// Takes the text without the word, which may be empty; it clears the box and sends what is left to send.
    public var send: (String) -> Void = { _ in }

    private var armed: (value: String, through: String)?
    /// The ender Escape turned down, which the same text never starts again.
    private var dismissed: String?
    private var stopTimer: (() -> Void)?
    private let schedule: (TimeInterval, @escaping @MainActor () -> Void) -> () -> Void

    /// `schedule` runs its closure after the wait and returns what cancels it; a test hands in its own.
    public init(schedule: @escaping (TimeInterval, @escaping @MainActor () -> Void) -> () -> Void = PhoneLineEnderWait.timer) {
        self.schedule = schedule
    }

    nonisolated public static func timer(_ seconds: TimeInterval, _ fire: @escaping @MainActor () -> Void) -> () -> Void {
        let task = Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { fire() }
        }
        return { task.cancel() }
    }

    /// The person's own edit turned `old` into `value`. Like the desktop, only an edit that ends at or after the ender
    /// starts a wait, so a correction earlier in a draft that already ends in one never sends it.
    public func edited(_ value: String, from old: String = "") {
        cancel()
        let now = reading()
        if let dismissed, !value.hasPrefix(dismissed) { self.dismissed = nil }
        guard let settings = now.settings, settings.enabled, !now.blocked,
              let match = PhoneLineEnders.match(value, words: settings.words), match.through != dismissed,
              PhoneLineEnders.editEnd(old: old, new: value) >= match.through.utf16.count else { return }
        armed = (value, match.through)
        waiting = true
        stopTimer = schedule(PhoneLineEnders.wait) { [weak self] in self?.fire() }
    }

    /// The box's text was set from outside (sent, restored, recalled, put in by a card): a wait on the old text ends.
    public func replaced(_ value: String) {
        if let armed, armed.value != value { cancel() }
    }

    /// Escape while the box waits ends the wait and takes the key; false when none waits.
    public func escape() -> Bool {
        guard let armed else { return false }
        dismissed = armed.through
        cancel()
        return true
    }

    public func cancel() {
        stopTimer?(); stopTimer = nil
        armed = nil
        waiting = false
    }

    private func fire() {
        let wait = armed
        cancel()
        let now = reading()
        // The tail is read again: only the text the wait began on, still ending in an ender, goes.
        guard let wait, now.text == wait.value, !now.blocked, let settings = now.settings, settings.enabled,
              let match = PhoneLineEnders.match(now.text, words: settings.words) else { return }
        send(match.rest)
    }
}
