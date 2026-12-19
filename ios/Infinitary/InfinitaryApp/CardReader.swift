@preconcurrency import AVFoundation
import InfinitaryKit
import SwiftUI

/// Reading a card aloud (docs/ios.md, "Reading a card aloud"): the one reading in the app, started only by the speaker
/// button, ⌥⌘S, a message's Read aloud or the Siri phrase, and only while Read cards aloud is on in Settings. What is
/// read and when it stops are `CardReading`'s; this class carries them to the speech engine and to the screen. It is the
/// app's one sound with `CardSound`: a clip or demo stops it, and it stops a clip.
@MainActor @Observable final class CardReader: NSObject {
    static let shared = CardReader()
    /// Settings' Read cards aloud switch, this device's own, on until a person turns it off. A key never set reads as on,
    /// and a launch argument's string reads through `bool(forKey:)` as the `@AppStorage` rows read it.
    static let enabledKey = "phone.readCardsAloud"
    static var enabled: Bool { UserDefaults.standard.object(forKey: enabledKey) == nil || UserDefaults.standard.bool(forKey: enabledKey) }
    /// Settings' switch for lighting the sentence being said, this device's own, on at first.
    static let highlightKey = "phone.readHighlight"
    static func savedHighlight(_ defaults: UserDefaults = .standard) -> Bool { defaults.object(forKey: highlightKey) as? Bool ?? true }
    /// The reading's own id for words that belong to no card, such as a first mate reply.
    static let messageID = "message"

    private(set) var reading = CardReading()
    /// Whether the sentence being said is lit. Turned off while reading, its light goes at once and the reading goes on.
    var highlights = CardReader.savedHighlight() {
        didSet { UserDefaults.standard.set(highlights, forKey: Self.highlightKey) }
    }
    /// The card Siri asked to read, until its body has drawn and it starts, and when it asked.
    private(set) var waiting: (card: String, at: Date)?
    /// Whether the reading is of a card's body, whose lines a tap on the body can name.
    private(set) var readsBody = false
    /// The card in front, so a message read from its thread stops with it.
    private(set) var front: String?
    @ObservationIgnored private var language: String?
    /// A new one for each line spoken or stop, so a line that ends late after a stop, pause or jump is let go.
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private let speech: CardSpeech
    /// The phone's one sound session as a reading takes it and gives it back.
    @ObservationIgnored private let session: CardSound.Session
    /// Whether a call with the first mate is on. A call holds that session as play and record, with its microphone
    /// (`PhoneCallSound`): taking it for playback would turn the microphone off, and giving it back would end the
    /// call's sound and, off screen, let iOS suspend the app. So a reading touches the session only at a moment when no
    /// call is on, as a sound clip does (`CardSound`), and is heard through the session as the call left it.
    @ObservationIgnored var onCall: @MainActor () -> Bool = { false }

    init(speech: CardSpeech? = nil, session: CardSound.Session? = nil) {
        self.speech = speech ?? CardSpeechFactory.make()
        self.session = session ?? CardSpeechFactory.session
        super.init()
        let center = NotificationCenter.default
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.handle(.leftFront) }
        }
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let began = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue
            if began { MainActor.assumeIsolated { self?.handle(.interrupted) } }
        }
        center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] note in
            let why = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            if why == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                MainActor.assumeIsolated { self?.handle(.headphonesUnplugged) }
            }
        }
    }

    var isReading: Bool { reading.phase != .idle }
    func isReading(_ card: String) -> Bool { isReading && reading.card == card }

    /// The sentence of `card` being said, while the switch lights it; `card` is `messageID` for words that belong to none.
    func light(_ card: String) -> CardReading.Light? {
        guard highlights, let light = reading.light, light.card == card else { return nil }
        return light
    }

    // MARK: Starting

    /// Reads `lines` as the card's, from the first, in place of any reading and any clip.
    func start(card: String, lines: [CardReadingPlan.Line], body: Bool = false) {
        waiting = nil
        readsBody = body
        CardSound.shared.stop()
        PhoneReadFollow.shared.began()
        language = CardVoice.language(of: lines.map(\.text).joined(separator: " "))
        perform(reading.start(card: card, lines: lines, enabled: Self.enabled))
    }

    /// Words that are one message's: a thread message of `card`, which the card's own reading stops follow, or, with no
    /// card, a first mate reply.
    func read(words lines: [CardReadingPlan.Line], card: String = messageID) { start(card: card, lines: lines) }

    /// Siri's ask: the card starts reading once its body has drawn.
    func read(onceDrawn card: String) { waiting = (card, Date()) }

    /// A card whose body drew tells the reader; the one Siri asked for, if the ask still holds, is read.
    func drew(card: String) -> Bool {
        guard let ask = waiting else { return false }
        if CardReadAsk.expired(at: ask.at, now: Date()) { waiting = nil; return false }
        guard CardReadAsk.starts(card: card, asked: ask, now: Date()) else { return false }
        waiting = nil
        return true
    }

    // MARK: Following the card and the phone

    func handle(_ event: CardReading.Event) {
        if case .switchedOff = event { waiting = nil }
        guard isReading else { return }
        perform(reading.apply(event))
    }

    /// The shown card changes: a reading of any other card or message stops.
    func setFront(_ card: String?) {
        front = card
        handle(.front(card: card))
    }

    // MARK: The strip's controls

    func stop() { handle(.stop) }
    func toggle() { perform(reading.phase == .paused ? reading.play() : reading.pause()) }
    func back() { perform(reading.back()) }
    func forward() { perform(reading.forward()) }
    /// The body's own line a tap named, by its place in the body script's answer.
    func jump(toBody line: Int) {
        guard let at = reading.lines.firstIndex(where: { $0.place == .body(line) }) else { return }
        perform(reading.jump(to: at))
    }
    func cycleSpeed() { perform(reading.cycleSpeed()) }

    // MARK: Speaking

    private func perform(_ effect: CardReading.Effect) {
        switch effect {
        case .none: break
        case .halt:
            turn += 1
            speech.halt()
            // After the stop on the queue they share, so the session is given back once nothing speaks.
            if !onCall() { CardSound.Output.run(session.letGo) }
        case .speak(let line):
            turn += 1
            let turn = turn
            if !onCall() { CardSound.Output.run(session.take) }
            speech.speak(reading.lines[line].text, language: language, speed: reading.speed) { [weak self] offset in
                Task { @MainActor in self?.reached(line, at: offset, turn: turn) }
            } done: { [weak self] in
                Task { @MainActor in self?.spoke(line, turn: turn) }
            }
        }
    }

    private func reached(_ line: Int, at offset: Int, turn: Int) {
        guard turn == self.turn else { return }
        // Asked word by word; only a change of sentence redraws what reads the reading.
        var next = reading
        next.heard(line, at: offset)
        if next != reading { reading = next }
    }

    private func spoke(_ line: Int, turn: Int) {
        guard turn == self.turn else { return }
        perform(reading.finished(line))
    }
}

/// What speaks one line at a time: the phone's own voices, or, in the phone check, a clock. The voice a person picks to
/// swap in later goes behind this, as another conformer; the reading rules above never change for it.
protocol CardSpeech: AnyObject, Sendable {
    /// Speaks `line`, replacing anything now speaking, and calls `done` once, off the main thread, when it has been
    /// spoken whole. On the way it calls `reached` with the place in the line it comes to, in UTF-16 units, at least as
    /// each sentence (`ReadSentences`) begins. A line stopped or replaced calls neither.
    func speak(_ line: String, language: String?, speed: Double, reached: @escaping @Sendable (Int) -> Void,
               done: @escaping @Sendable () -> Void)
    /// Stops what speaks.
    func halt()
}

enum CardSpeechFactory {
    /// The phone check's simulators run on machines with no sound device, where the speech engine waits on the system's
    /// sound service; there `INFINITARY_TEST_SPEECH_CLOCK` (the seconds one line takes at speed 1) stands in with a clock, as `INFINITARY_TEST_SOUND_CLOCK` does for a clip.
    static func make() -> CardSpeech {
        clockSeconds.map { ClockSpeech(lineSeconds: $0) } ?? PhoneSpeech()
    }

    /// The session a reading takes: none under the clock, since those simulators' sound service waits minutes on any
    /// session change (`CardSound.Session.untouched`).
    static var session: CardSound.Session { clockSeconds == nil ? .spoken : .untouched }

    private static var clockSeconds: Double? {
        ProcessInfo.processInfo.environment["INFINITARY_TEST_SPEECH_CLOCK"].flatMap(Double.init)
    }
}

extension CardSound.Session {
    /// Playback in spoken-audio mode, so a reading speaks with the silent switch on.
    static let spoken = CardSound.Session(take: {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .spokenAudio)
        try? session.setActive(true)
    }, letGo: {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    })
}

/// AVSpeechSynthesizer, used only on the queue the reader takes and gives back the sound session on
/// (`CardSound.Session.spoken`): the sound service can stall a start, and the screen keeps answering meanwhile.
final class PhoneSpeech: NSObject, CardSpeech, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    private let queue = CardSound.Output.queue
    private var synthesizer: AVSpeechSynthesizer?
    private var pending: [ObjectIdentifier: (reached: @Sendable (Int) -> Void, done: @Sendable () -> Void)] = [:]
    private var picked: [String: String?] = [:]

    func speak(_ line: String, language: String?, speed: Double, reached: @escaping @Sendable (Int) -> Void,
               done: @escaping @Sendable () -> Void) {
        queue.async {
            let synthesizer = self.synthesizer ?? { let made = AVSpeechSynthesizer(); made.delegate = self; return made }()
            self.synthesizer = synthesizer
            // A line replaced here is cancelled, and a cancelled line never calls its `done`.
            self.pending.removeAll()
            synthesizer.stopSpeaking(at: .immediate)
            let utterance = AVSpeechUtterance(string: line)
            utterance.voice = self.voice(for: language)
            utterance.rate = min(AVSpeechUtteranceMaximumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * Float(speed))
            self.pending[ObjectIdentifier(utterance)] = (reached, done)
            synthesizer.speak(utterance)
        }
    }

    func halt() {
        queue.async {
            self.pending.removeAll()
            self.synthesizer?.stopSpeaking(at: .immediate)
        }
    }

    /// The best installed voice for the card's language, then the phone's: premium, then enhanced, then default.
    private func voice(for language: String?) -> AVSpeechSynthesisVoice? {
        let key = language ?? ""
        if let known = picked[key] { return known.flatMap { AVSpeechSynthesisVoice(identifier: $0) } }
        let candidates = AVSpeechSynthesisVoice.speechVoices().map { voice in
            CardVoice.Candidate(id: voice.identifier, language: voice.language,
                                quality: voice.quality == .premium ? 3 : voice.quality == .enhanced ? 2 : 1)
        }
        let id = CardVoice.best(candidates, for: language, phone: Locale.preferredLanguages.first ?? "en-US")
        picked[key] = id
        return id.flatMap { AVSpeechSynthesisVoice(identifier: $0) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, willSpeakRangeOfSpeechString range: NSRange, utterance: AVSpeechUtterance) {
        nonisolated(unsafe) let speaking = utterance
        queue.async { self.pending[ObjectIdentifier(speaking)]?.reached(range.location) }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        // Held strongly until the block runs, so a freed address cannot match a later line's key.
        nonisolated(unsafe) let finished = utterance
        queue.async { self.pending.removeValue(forKey: ObjectIdentifier(finished))?.done() }
    }
}

/// The phone check's stand-in: each line takes a fixed time, shorter at a higher speed, with no sound device, and its
/// sentences share that time evenly.
final class ClockSpeech: CardSpeech, @unchecked Sendable {
    private let queue = DispatchQueue(label: "infinitary.card-reading-clock")
    private var current = 0
    private let lineSeconds: Double

    init(lineSeconds: Double) { self.lineSeconds = lineSeconds }

    func speak(_ line: String, language: String?, speed: Double, reached: @escaping @Sendable (Int) -> Void,
               done: @escaping @Sendable () -> Void) {
        queue.async {
            self.current += 1
            let mine = self.current, start = DispatchTime.now(), whole = self.lineSeconds / speed
            let sentences = ReadSentences.ranges(in: line)
            for (index, sentence) in sentences.enumerated() {
                self.queue.asyncAfter(deadline: start + whole * Double(index) / Double(sentences.count)) {
                    if mine == self.current { reached(sentence.lowerBound) }
                }
            }
            self.queue.asyncAfter(deadline: start + whole) { if mine == self.current { done() } }
        }
    }

    func halt() { queue.async { self.current += 1 } }
}

/// The reading strip, in the sound strip's place under the card's body: the micro label with the line count, then Pause or
/// Play, Stop, a line back and forward, and the speed.
struct CardReadingStrip: View {
    let reader: CardReader

    var body: some View {
        let reading = reader.reading
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            HStack(spacing: PhoneTheme.space3) {
                Text(PhoneMessages.phoneReadWord()).font(PhoneFont.caption)
                    .foregroundStyle(PhoneTheme.secondary).fixedSize()
                Text(PhoneMessages.phoneReadLines(count: PhoneFormats.whole(reading.lines.count), current: PhoneFormats.whole(reading.index + 1)))
                    .font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary).lineLimit(1)
                    .accessibilityIdentifier("card-reading-count")
            }
            HStack(spacing: PhoneTheme.space3) {
                control(reading.phase == .paused ? "play.fill" : "pause.fill",
                        reading.phase == .paused ? PhoneMessages.uiPictureViewerPlay() : PhoneMessages.uiPictureViewerPause(),
                        "card-reading-toggle", reader.toggle)
                control("stop.fill", PhoneMessages.phoneReadStop(), "card-reading-stop", reader.stop)
                control("backward.fill", PhoneMessages.phoneReadPrevious(), "card-reading-back", reader.back)
                    .disabled(reading.index == 0)
                control("forward.fill", PhoneMessages.phoneReadNext(), "card-reading-forward", reader.forward)
                    .disabled(reading.index + 1 >= reading.lines.count)
                Spacer(minLength: 0)
                Button(action: reader.cycleSpeed) {
                    Text(verbatim: Self.rate(reading.speed)).font(PhoneFont.mono).foregroundStyle(PhoneTheme.text)
                        .frame(minWidth: 44, minHeight: 36).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(PhoneMessages.phoneReadSpeed(rate: Self.rate(reading.speed)))
                .accessibilityIdentifier("card-reading-speed")
            }
        }
        .accessibilityElement(children: .contain).accessibilityIdentifier("card-reading")
    }

    private func control(_ symbol: String, _ label: String, _ id: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: 14, weight: .semibold)).foregroundStyle(PhoneTheme.text)
                .frame(width: 36, height: 36).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel(label).accessibilityIdentifier(id)
    }

    /// 1, 1.25, 1.5 and 2, each with the multiplication sign.
    static func rate(_ speed: Double) -> String {
        PhoneFormats.decimal(speed) + "×"
    }
}

/// A message's Read aloud, only while Read cards aloud is on. `card` is the card whose thread the message is from, so its
/// reading stops and shows its strip with that card; a first mate reply belongs to none.
struct ReadAloudButton: View {
    let lines: [CardReadingPlan.Line]
    var card: String = CardReader.messageID
    var identifier = "read-aloud-message"
    @AppStorage(CardReader.enabledKey) private var enabled = true

    var body: some View {
        if enabled && !lines.isEmpty {
            Button { CardReader.shared.read(words: lines, card: card) } label: {
                Image(systemName: "speaker.wave.2").font(.system(size: 13, weight: .medium)).foregroundStyle(PhoneTheme.secondary)
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityLabel(PhoneMessages.phoneReadAloud())
            .accessibilityIdentifier(identifier)
        }
    }
}

/// The reading strip for words that belong to no card (a first mate reply), drawn where the reply is.
struct MessageReadingStrip: View {
    var body: some View {
        if CardReader.shared.isReading(CardReader.messageID) { CardReadingStrip(reader: CardReader.shared) }
    }
}
