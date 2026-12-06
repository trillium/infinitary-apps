import Foundation
import NaturalLanguage

/// Reading a card aloud (docs/ios.md, "Reading a card aloud"): what is read, in what order, in whose voice, and when
/// reading starts, pauses and stops. Apart from the speech engine and the screen, so the package's tests reach it.
public enum CardReadingPlan {
    /// One line the card's body script returned: its words, and whether it is a recommended option or a folded
    /// section's name. The script writes no language of its own; the phone words "recommended" here.
    public struct BodyLine: Equatable, Sendable {
        public let text: String
        public let recommended: Bool
        public let folded: Bool
        public init(text: String, recommended: Bool = false, folded: Bool = false) {
            self.text = text; self.recommended = recommended; self.folded = folded
        }
        /// From the script's answer: a list of `{text, recommended?, folded?}`.
        public init?(_ value: PhoneJSON) {
            guard let text = value["text"].text else { return nil }
            self.init(text: text, recommended: value["recommended"].flag, folded: value["folded"].flag)
        }
    }
    public struct Choice: Equatable, Sendable {
        public let label: String
        public let isDefault: Bool
        public init(label: String, isDefault: Bool) { self.label = label; self.isDefault = isDefault }
    }
    public struct Message: Equatable, Sendable {
        public let who: String
        public let words: String
        public init(who: String, words: String) { self.who = who; self.words = words }
    }

    /// The title first, the body in drawn order, then the choices in their drawn order naming the default.
    public static func lines(title: String, body: [BodyLine], choices: [Choice]) -> [String] {
        var lines = [squash(title)]
        for line in body {
            let words = squash(line.text)
            guard !words.isEmpty else { continue }
            lines.append(line.recommended ? "\(words), \(PhoneMessages.phoneReadRecommended())" : words)
        }
        let labels = choices.map { choice in
            squash(choice.label).isEmpty ? nil : (choice.isDefault ? PhoneMessages.phoneReadDefault(label: squash(choice.label)) : squash(choice.label))
        }.compactMap { $0 }
        if !labels.isEmpty { lines.append(PhoneMessages.phoneReadChoices()); lines.append(contentsOf: labels) }
        return lines.filter { !$0.isEmpty }
    }

    /// A card's thread: who wrote each message, then its words.
    public static func lines(thread: [Message]) -> [String] {
        thread.flatMap { [PhoneMessages.phoneReadSays(who: squash($0.who)), squash($0.words)] }.filter { !$0.isEmpty }
    }

    private static func squash(_ text: String) -> String {
        text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}

/// The voice a card's words are spoken in: the best installed one for the card's language.
public enum CardVoice {
    public struct Candidate: Equatable, Sendable {
        public let id: String
        /// A BCP 47 tag such as `en-GB`.
        public let language: String
        /// 1 the default voice, 2 enhanced, 3 premium.
        public let quality: Int
        public init(id: String, language: String, quality: Int) { self.id = id; self.language = language; self.quality = quality }
    }

    /// The language the card's words are in, as a BCP 47 tag, or nil when they are too short or mixed to tell.
    public static func language(of words: String) -> String? {
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(words)
        guard let best = recognizer.languageHypotheses(withMaximum: 1).first, best.value >= 0.5 else { return nil }
        return best.key.rawValue
    }

    /// Premium before enhanced before default, among the voices that speak the card's language (its region first when the
    /// phone's own language names one), falling back to the phone's language, then to nothing: the speech engine's own pick.
    public static func best(_ voices: [Candidate], for language: String?, phone rawPhone: String) -> String? {
        let phone = voiceTag(rawPhone)
        let language = language.map(voiceTag)
        func primary(_ tag: String) -> String { String(tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first ?? "").lowercased() }
        func pick(_ tag: String) -> Candidate? {
            let wanted = primary(tag)
            let matching = voices.filter { primary($0.language) == wanted }
            let exact = matching.filter { $0.language.replacingOccurrences(of: "_", with: "-").lowercased() == tag.replacingOccurrences(of: "_", with: "-").lowercased() }
            let pool = exact.isEmpty ? matching : exact
            // Stable among equals: the first voice the system lists, which is how it orders its own choice.
            return pool.enumerated().max { ($0.element.quality, -$0.offset) < ($1.element.quality, -$1.offset) }?.element
        }
        if let language, let found = pick(language == primary(language) ? regioned(language, phone: phone) : language) { return found.id }
        return pick(phone)?.id
    }

    /// The language's tag as the phone's voices write it: the language recognizer and the phone's own language name
    /// Chinese by script (`zh-Hans`, `zh-Hant`), where its voices name it by region (`zh-CN`, `zh-TW`, `zh-HK`).
    public static func voiceTag(_ tag: String) -> String {
        let parts = tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).map(String.init)
        guard parts.first?.lowercased() == "zh" else { return tag }
        // i18n-exempt: BCP 47 language tags the speech engine's voices are named by, never shown
        if parts.contains("Hans") { return "zh-CN" }
        // i18n-exempt: BCP 47 language tags the speech engine's voices are named by, never shown
        if parts.contains("Hant") { return parts.contains("HK") || parts.contains("MO") ? "zh-HK" : "zh-TW" }
        return tag
    }

    /// A bare language takes the phone's region when the phone speaks it too, so English words read in the phone's own English.
    private static func regioned(_ language: String, phone: String) -> String {
        let phoneParts = phone.split(whereSeparator: { $0 == "-" || $0 == "_" })
        return phoneParts.first?.lowercased() == language.lowercased() ? phone : language
    }
}

/// When reading starts, pauses and stops. One reading at a time: a card's lines, where it stands and how fast.
public struct CardReading: Equatable, Sendable {
    public enum Phase: Equatable, Sendable { case idle, reading, paused }
    public enum Why: Equatable, Sendable {
        case button, ended, answered, closed, putAway, anotherCard, clip, revised, switchedOff
    }
    /// What happens to the card or the phone that the reading follows.
    public enum Event: Equatable, Sendable {
        case stop
        case answered(card: String)
        case closed(card: String)
        case putAway(card: String)
        /// The card in front is now this one, or none.
        case front(card: String?)
        case clipStarted
        case revised(card: String)
        case switchedOff
        /// A call, Siri or another app took the sound.
        case interrupted
        case headphonesUnplugged
        /// The phone locked or the app left the front.
        case leftFront
    }
    /// What the speech engine does next.
    public enum Effect: Equatable, Sendable { case speak(Int), halt, none }

    public static let speeds: [Double] = [1, 1.25, 1.5, 2]

    public private(set) var phase: Phase = .idle
    public private(set) var card: String?
    public private(set) var lines: [String] = []
    public private(set) var index = 0
    public private(set) var speed: Double = 1
    public private(set) var stopped: Why?

    public init() {}

    /// Starts a card's lines from the first, replacing any reading. Off in Settings, nothing starts.
    public mutating func start(card: String, lines: [String], enabled: Bool) -> Effect {
        guard enabled, !lines.isEmpty else { return .none }
        self.card = card; self.lines = lines; index = 0; phase = .reading; stopped = nil
        return .speak(0)
    }

    public mutating func pause() -> Effect {
        guard phase == .reading else { return .none }
        phase = .paused
        return .halt
    }

    public mutating func play() -> Effect {
        guard phase == .paused else { return .none }
        phase = .reading
        return .speak(index)
    }

    /// A line's utterance ended. One for a line already left (after Stop, a jump or a pause) is let go.
    public mutating func finished(_ line: Int) -> Effect {
        guard phase == .reading, line == index else { return .none }
        if index + 1 < lines.count { index += 1; return .speak(index) }
        return end(.ended)
    }

    public mutating func back() -> Effect { move(to: index - 1) }
    public mutating func forward() -> Effect { move(to: index + 1) }
    public mutating func jump(to line: Int) -> Effect { move(to: line) }

    private mutating func move(to line: Int) -> Effect {
        guard phase != .idle, lines.indices.contains(line) else { return .none }
        index = line
        // A line moved to while paused waits for Play, and plays from there.
        return phase == .reading ? .speak(line) : .none
    }

    /// The next speed in the strip's cycle.
    public mutating func cycleSpeed() -> Effect {
        let at = Self.speeds.firstIndex(of: speed) ?? 0
        speed = Self.speeds[(at + 1) % Self.speeds.count]
        // A new speed is heard from the line now being said.
        return phase == .reading ? .speak(index) : .none
    }

    public mutating func apply(_ event: Event) -> Effect {
        guard phase != .idle else { return .none }
        switch event {
        case .stop: return end(.button)
        case .answered(let id): return id == card ? end(.answered) : .none
        case .closed(let id): return id == card ? end(.closed) : .none
        case .putAway(let id): return id == card ? end(.putAway) : .none
        case .front(let id): return id == card ? .none : end(.anotherCard)
        case .clipStarted: return end(.clip)
        case .revised(let id): return id == card ? end(.revised) : .none
        case .switchedOff: return end(.switchedOff)
        case .interrupted, .headphonesUnplugged, .leftFront: return pause()
        }
    }

    private mutating func end(_ why: Why) -> Effect {
        phase = .idle; card = nil; lines = []; index = 0; stopped = why
        return .halt
    }
}

/// What the Siri phrase "Read my Infinitary card" does, and how long its ask holds for the card's body to draw.
public enum CardReadAsk {
    public enum Outcome: Equatable, Sendable { case off, notJoined, none, read(card: String) }

    /// How long an ask holds: the app opens the card and draws its body within seconds, and an ask the card never
    /// answered must not start a reading when the card is opened much later.
    public static let waitLimit: TimeInterval = 15

    /// The phrase's outcome: the switch off says so before anything else, then no computer joined, then no card waiting.
    public static func outcome(enabled: Bool, joined: Bool, firstCard: String?) -> Outcome {
        guard enabled else { return .off }
        guard joined else { return .notJoined }
        guard let firstCard else { return .none }
        return .read(card: firstCard)
    }

    /// Whether a card whose body drew starts the reading asked at `asked`: only the asked card, and only within the limit.
    public static func starts(card: String, asked: (card: String, at: Date), now: Date) -> Bool {
        now.timeIntervalSince(asked.at) <= waitLimit && asked.card == card
    }

    /// Whether an ask made at `at` is past its limit and is dropped.
    public static func expired(at: Date, now: Date) -> Bool { now.timeIntervalSince(at) > waitLimit }
}
