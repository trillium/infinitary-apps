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

    /// How soon a line break must follow the words before it to count as having come with them. A dictation keyboard
    /// types its draft and its line break in one go, which reached the box as one edit on a simulator; a real phone may
    /// hand them over apart, a few thousandths of a second from each other, where a Return pressed by hand comes later.
    public static let breakFollows: TimeInterval = 0.05

    /// What the edit that turned `old` into `new` added at the end of the box, or nil when it took anything out or
    /// stopped short of the end. A keyboard's correction replaces letters, so it adds nothing here.
    public static func appended(old: String, new: String) -> Substring? {
        guard new.count > old.count, new.hasPrefix(old) else { return nil }
        return new.dropFirst(old.count)
    }

    /// Whether what an edit `added` after `old` holds words of its own. Letters that only finish the box's last word are
    /// none: a keyboard completes that word as Return is pressed, where dictation types whole words.
    public static func bringsWords(_ added: Substring, after old: String) -> Bool {
        var words = added
        while let end = words.last, end.isWhitespace { words = words.dropLast() }
        guard !words.isEmpty else { return false }
        let insideWord = old.last.map { $0.isLetter || $0.isNumber || "'’".contains($0) } ?? false
        return !insideWord || words.contains(where: \.isWhitespace)
    }

    /// The text that sends when `text` ends in a line break: what stands before the break, without the space around it.
    /// Nil when it ends in none or nothing stands before it.
    public static func beforeBreak(_ text: String) -> String? {
        guard let last = text.last, last.isNewline else { return nil }
        var rest = Substring(text)
        while let end = rest.last, end.isWhitespace { rest = rest.dropLast() }
        return rest.isEmpty ? nil : String(rest)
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
/// A line break that comes with words arms it too: a dictation keyboard with a line ender of its own, such as SayType,
/// takes the word out itself and leaves a line break, so the word never reaches the box.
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

    private var armed: (value: String, through: String, byBreak: Bool)?
    /// The ender Escape turned down, which the same text never starts again.
    private var dismissed: String?
    /// The text the last edit left when it added words of their own at the end, and when: a line break added to that
    /// text at once came with those words.
    private var wordsAdded: (value: String, at: Date)?
    private var stopTimer: (() -> Void)?
    private let now: () -> Date
    private let schedule: (TimeInterval, @escaping @MainActor () -> Void) -> () -> Void

    /// `schedule` runs its closure after the wait and returns what cancels it; a test hands in its own, and its own clock.
    public init(now: @escaping () -> Date = { Date() },
                schedule: @escaping (TimeInterval, @escaping @MainActor () -> Void) -> () -> Void = PhoneLineEnderWait.timer) {
        self.now = now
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
    /// starts a wait, so a correction earlier in a draft that already ends in one never sends it. A line break last in
    /// the box starts one only when it came with words: added by the same edit, or right after the edit that added them.
    /// A Return pressed by hand comes alone and later, so it adds a line; so does one that comes as the keyboard corrects
    /// or finishes the last word, since a correction replaces letters and a finished word brings no words of its own.
    public func edited(_ value: String, from old: String) {
        // A field sets its text twice for one change. The second, which changes nothing, must not end the first's wait.
        guard value != old else { return }
        cancel()
        let box = reading()
        if let dismissed, !value.hasPrefix(dismissed) { self.dismissed = nil }
        let added = PhoneLineEnders.appended(old: old, new: value)
        let addedWords = added.map { PhoneLineEnders.bringsWords($0, after: old) } ?? false
        let followsWords = wordsAdded.map {
            $0.value == old && now().timeIntervalSince($0.at) <= PhoneLineEnders.breakFollows
        } ?? false
        wordsAdded = addedWords ? (value, now()) : nil
        guard let settings = box.settings, settings.enabled, !box.blocked else { return }
        if let match = PhoneLineEnders.match(value, words: settings.words) {
            guard match.through != dismissed, PhoneLineEnders.editEnd(old: old, new: value) >= match.through.utf16.count else { return }
            arm(value, through: match.through, byBreak: false)
        } else if added != nil, addedWords || followsWords, PhoneLineEnders.beforeBreak(value) != nil {
            arm(value, through: value, byBreak: true)
        }
    }

    private func arm(_ value: String, through: String, byBreak: Bool) {
        armed = (value, through, byBreak)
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
        // A line break names no word to turn down: Escape leaves it in the box as a line.
        if !armed.byBreak { dismissed = armed.through }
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
        let box = reading()
        // The tail is read again: only the text the wait began on, still ending in an ender, goes.
        guard let wait, box.text == wait.value, !box.blocked, let settings = box.settings, settings.enabled,
              let rest = wait.byBreak ? PhoneLineEnders.beforeBreak(box.text)
                  : PhoneLineEnders.match(box.text, words: settings.words)?.rest
        else { return }
        send(rest)
    }
}
