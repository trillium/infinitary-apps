import Foundation
import NaturalLanguage

/// Reading a card aloud (docs/ios.md, "Reading a card aloud"): what is read, in what order, in whose voice, and when
/// reading starts, pauses and stops. Apart from the speech engine and the screen, so the package's tests reach it.
public enum CardReadingPlan {
    /// One line the card's body script returned: its words, and whether it is a recommended option.
    /// The script writes no language of its own; the phone words "recommended" here.
    public struct BodyLine: Equatable, Sendable {
        public let text: String
        public let recommended: Bool
        public init(text: String, recommended: Bool = false) {
            self.text = text; self.recommended = recommended
        }
        /// From the script's answer: a list of `{text, recommended?}`.
        public init?(_ value: PhoneJSON) {
            guard let text = value["text"].text else { return nil }
            self.init(text: text, recommended: value["recommended"].flag)
        }
    }
    /// Where a line's words stand on the screen, so the sentence being said can be lit there.
    public enum Place: Equatable, Sendable {
        /// The card's title on its face, and the same title over its thread: the face stays drawn behind the thread.
        case title, threadTitle
        /// A line of the drawn body, by its place in the body script's own answer.
        case body(Int)
        /// A choice, by its place among the choices the lines were made from.
        case choice(Int)
        /// Who wrote a thread message, and its words, by the message's place in the thread.
        case who(Int), words(Int)
        /// The words of one message that belongs to no card, such as a first mate reply, by its round's id.
        case message(String)
        /// Said, and written nowhere on the screen: the word that leads the choices.
        case unwritten
    }
    /// One line as it is said, and where its words stand.
    public struct Line: Equatable, Sendable {
        public let text: String
        public let place: Place
        public init(text: String, place: Place) { self.text = text; self.place = place }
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
    public static func lines(title: String, body: [BodyLine], choices: [Choice]) -> [Line] {
        var lines = [Line(text: squash(title), place: .title)]
        for (index, line) in body.enumerated() {
            let words = squash(line.text)
            guard !words.isEmpty else { continue }
            lines.append(Line(text: line.recommended ? "\(words), \(PhoneMessages.phoneReadRecommended())" : words, place: .body(index)))
        }
        let labels = choices.enumerated().compactMap { index, choice -> Line? in
            let label = squash(choice.label)
            guard !label.isEmpty else { return nil }
            return Line(text: choice.isDefault ? PhoneMessages.phoneReadDefault(label: label) : label, place: .choice(index))
        }
        if !labels.isEmpty { lines.append(Line(text: PhoneMessages.phoneReadChoices(), place: .unwritten)); lines.append(contentsOf: labels) }
        return lines.filter { !$0.text.isEmpty }
    }

    /// A card's thread: its title, then who wrote each message and its words.
    public static func lines(title: String, thread: [Message]) -> [Line] {
        ([Line(text: squash(title), place: .threadTitle)] + thread.enumerated().flatMap { lines(message: $0.element, at: $0.offset) })
            .filter { !$0.text.isEmpty }
    }

    /// One thread message, by its place in the thread: who wrote it, then its words.
    public static func lines(message: Message, at index: Int) -> [Line] {
        [Line(text: PhoneMessages.phoneReadSays(who: squash(message.who)), place: .who(index)),
         Line(text: squash(message.words), place: .words(index))].filter { !$0.text.isEmpty }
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
    /// What happens to the card or the phone that the reading follows.
    public enum Event: Equatable, Sendable {
        case stop
        case answered(card: String)
        case closed(card: String)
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

    /// The sentence being said: whose it is, where its line stands on the screen, and which part of that line it is.
    public struct Light: Equatable, Sendable {
        public let card: String
        public let line: CardReadingPlan.Line
        public let sentence: Range<Int>
        public init(card: String, line: CardReadingPlan.Line, sentence: Range<Int>) {
            self.card = card; self.line = line; self.sentence = sentence
        }
    }

    public static let speeds: [Double] = [1, 1.25, 1.5, 2]

    public private(set) var phase: Phase = .idle
    public private(set) var card: String?
    public private(set) var lines: [CardReadingPlan.Line] = []
    public private(set) var index = 0
    /// The sentence being said, in UTF-16 offsets of its line: the line's first until the voice comes to another, and kept
    /// while paused. Nil when nothing reads.
    private var sentence: Range<Int>?
    private var sentences: [Range<Int>] = []
    public private(set) var speed: Double = 1

    public init() {}

    public var light: Light? {
        guard let card, let sentence else { return nil }
        return Light(card: card, line: lines[index], sentence: sentence)
    }

    /// Starts a card's lines from the first, replacing any reading. Off in Settings, nothing starts.
    public mutating func start(card: String, lines: [CardReadingPlan.Line], enabled: Bool) -> Effect {
        guard enabled, !lines.isEmpty else { return .none }
        self.card = card; self.lines = lines; phase = .reading
        return say(0)
    }

    public mutating func pause() -> Effect {
        guard phase == .reading else { return .none }
        phase = .paused
        return .halt
    }

    public mutating func play() -> Effect {
        guard phase == .paused else { return .none }
        phase = .reading
        return say(index)
    }

    /// The voice came to a place in a line. One for a line already left changes nothing.
    public mutating func heard(_ line: Int, at offset: Int) {
        guard phase == .reading, line == index else { return }
        sentence = ReadSentences.sentence(at: offset, of: sentences)
    }

    /// A line's utterance ended. One for a line already left (after Stop, a jump or a pause) is let go.
    public mutating func finished(_ line: Int) -> Effect {
        guard phase == .reading, line == index else { return .none }
        return index + 1 < lines.count ? say(index + 1) : end()
    }

    public mutating func back() -> Effect { move(to: index - 1) }
    public mutating func forward() -> Effect { move(to: index + 1) }
    public mutating func jump(to line: Int) -> Effect { move(to: line) }

    private mutating func move(to line: Int) -> Effect {
        guard phase != .idle, lines.indices.contains(line) else { return .none }
        let speaks = say(line)
        // A line moved to while paused waits for Play, and plays from there.
        return phase == .reading ? speaks : .none
    }

    /// A line is said from its start, so its first sentence is the one to light until the voice says otherwise.
    private mutating func say(_ line: Int) -> Effect {
        index = line
        sentences = ReadSentences.ranges(in: lines[line].text)
        sentence = sentences.first
        return .speak(line)
    }

    /// The next speed in the strip's cycle.
    public mutating func cycleSpeed() -> Effect {
        let at = Self.speeds.firstIndex(of: speed) ?? 0
        speed = Self.speeds[(at + 1) % Self.speeds.count]
        // A new speed is heard from the line now being said.
        return phase == .reading ? say(index) : .none
    }

    public mutating func apply(_ event: Event) -> Effect {
        guard phase != .idle else { return .none }
        switch event {
        case .stop, .clipStarted, .switchedOff: return end()
        case .answered(let id), .closed(let id), .revised(let id): return id == card ? end() : .none
        case .front(let id): return id == card ? .none : end()
        case .interrupted, .headphonesUnplugged, .leftFront: return pause()
        }
    }

    private mutating func end() -> Effect {
        phase = .idle; card = nil; lines = []; index = 0; sentences = []; sentence = nil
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
