import Foundation
import Testing
@testable import InfinitaryKit

/// INA-167's approved plan for reading a card aloud: what is read and in what order, the voice picked for the card's
/// language, and when reading starts, pauses and stops. The speech engine and the screen are the journey's.
struct CardReadingTests {
    // MARK: What is read

    /// The strip's speed is written in the phone's own decimal mark (docs/i18n.md).
    @Test func theReadingSpeedUsesThePhonesDecimalMark() {
        #expect(PhoneFormats.decimal(1.25, locale: Locale(identifier: "de_DE")) == "1,25")
        #expect(PhoneFormats.decimal(1.25, locale: Locale(identifier: "en_US")) == "1.25")
        #expect(PhoneFormats.decimal(2, locale: Locale(identifier: "fr_FR")) == "2")
    }

    @Test func theTitleComesFirstAndTheChoicesLastNamingTheDefault() {
        let lines = CardReadingPlan.lines(
            title: "Merge the footer fix",
            body: [.init(text: "It moves the footer.")],
            choices: [.init(label: "Merge", isDefault: true), .init(label: "Not yet", isDefault: false)])
        #expect(lines.map(\.text) == ["Merge the footer fix", "It moves the footer.", "Choices", "Merge, the default", "Not yet"])
    }

    @Test func aRecommendedOptionSaysSo() {
        let lines = CardReadingPlan.lines(
            title: "Plan",
            body: [.init(text: "Where should it ship?"), .init(text: "iPhone only", recommended: true),
                   .init(text: "Both")],
            choices: [])
        #expect(lines.map(\.text) == ["Plan", "Where should it ship?", "iPhone only, recommended", "Both"])
    }

    @Test func emptyAndWhitespaceLinesAreDroppedAndRunsOfSpaceFold() {
        let lines = CardReadingPlan.lines(title: "  A \n title ", body: [.init(text: "   "), .init(text: "One   two\nthree")], choices: [])
        #expect(lines.map(\.text) == ["A title", "One two three"])
    }

    @Test func aThreadReadsWhoWroteEachMessageThenItsWords() {
        #expect(CardReadingPlan.lines(title: "Merge the footer fix", thread: [.init(who: "First mate", words: "Done."), .init(who: "You", words: "Thanks")]).map(\.text)
            == ["Merge the footer fix", "First mate:", "Done.", "You:", "Thanks"])
    }

    // MARK: Where each line stands (the captain's ask: "The read aloud should highlight the section being read, sentence per sentence")

    @Test func eachLineNamesWhereItStandsOnTheScreenThoughOthersAreLeftOut() {
        let card = CardReadingPlan.lines(
            title: "Merge the footer fix",
            body: [.init(text: "It moves the footer."), .init(text: " "), .init(text: "Nothing else moves.")],
            choices: [.init(label: "", isDefault: false), .init(label: "Merge", isDefault: true)])
        #expect(card.map(\.place) == [.title, .body(0), .body(2), .unwritten, .choice(1)])
        let thread = CardReadingPlan.lines(title: "Merge the footer fix", thread: [.init(who: "You", words: " "), .init(who: "First mate", words: "Done.")])
        #expect(thread.map(\.place) == [.threadTitle, .who(0), .who(1), .words(1)])
        #expect(CardReadingPlan.lines(message: .init(who: "First mate", words: "Done."), at: 4).map(\.place) == [.who(4), .words(4)])
    }

    // MARK: The voice

    private let voices: [CardVoice.Candidate] = [
        .init(id: "alex", language: "en-US", quality: 1), .init(id: "samantha-enhanced", language: "en-US", quality: 2),
        .init(id: "daniel-premium", language: "en-GB", quality: 3), .init(id: "thomas", language: "fr-FR", quality: 1),
        .init(id: "kyoko", language: "ja-JP", quality: 2),
    ]

    @Test func theBestInstalledVoiceForTheCardsLanguageWinsAndPremiumBeatsEnhancedBeatsDefault() {
        #expect(CardVoice.best(voices, for: "fr", phone: "en-US") == "thomas")
        #expect(CardVoice.best(voices, for: "ja", phone: "en-US") == "kyoko")
        // English words read in the phone's own English first.
        #expect(CardVoice.best(voices, for: "en", phone: "en-US") == "samantha-enhanced")
        #expect(CardVoice.best(voices, for: "en", phone: "en-GB") == "daniel-premium")
    }

    @Test func chineseByScriptFindsTheVoiceNamedByRegion() {
        let chinese: [CardVoice.Candidate] = [.init(id: "tingting", language: "zh-CN", quality: 1), .init(id: "meijia", language: "zh-TW", quality: 1),
                                              .init(id: "sinji", language: "zh-HK", quality: 1)]
        #expect(CardVoice.best(chinese, for: "zh-Hans", phone: "en-US") == "tingting")
        #expect(CardVoice.best(chinese, for: "zh-Hant", phone: "en-US") == "meijia")
        #expect(CardVoice.best(chinese, for: nil, phone: "zh-Hant-HK") == "sinji")
        #expect(CardVoice.best(chinese, for: nil, phone: "zh-Hans-US") == "tingting")
    }

    @Test func aLanguageWithNoVoiceFallsBackToThePhonesLanguage() {
        #expect(CardVoice.best(voices, for: "de", phone: "ja-JP") == "kyoko")
        #expect(CardVoice.best(voices, for: nil, phone: "fr-FR") == "thomas")
        #expect(CardVoice.best(voices, for: "de", phone: "ar-SA") == nil)
    }

    @Test func theLanguageOfWordsIsRecognisedWhenTheyAreLongEnough() {
        #expect(CardVoice.language(of: "Un bouton haut-parleur est sur chaque carte, et la carte est lue à voix haute dans la langue du téléphone.")?.hasPrefix("fr") == true)
        #expect(CardVoice.language(of: "The speaker button reads the whole card aloud in the phone's own voice.") == "en")
    }

    // MARK: Starting, pausing and stopping

    private func body(_ lines: String...) -> [CardReadingPlan.Line] {
        lines.enumerated().map { .init(text: $0.element, place: .body($0.offset)) }
    }

    private func started(card: String = "c1") -> CardReading {
        var reading = CardReading()
        #expect(reading.start(card: card, lines: body("Title", "One", "Two"), enabled: true) == .speak(0))
        return reading
    }

    @Test func nothingStartsWhileReadCardsAloudIsOffOrThereIsNothingToRead() {
        var reading = CardReading()
        #expect(reading.start(card: "c1", lines: body("Title"), enabled: false) == .none)
        #expect(reading.start(card: "c1", lines: [], enabled: true) == .none)
        #expect(reading.phase == .idle)
    }

    @Test func eachLineEndingSpeaksTheNextAndTheLastEndsTheReading() {
        var reading = started()
        #expect(reading.finished(0) == .speak(1))
        #expect(reading.finished(1) == .speak(2))
        #expect(reading.finished(2) == .halt)
        #expect(reading.phase == .idle && reading.card == nil && reading.lines.isEmpty)
    }

    @Test(arguments: [
        CardReading.Event.stop, .answered(card: "c1"), .closed(card: "c1"), .front(card: "c2"), .front(card: nil),
        .clipStarted, .revised(card: "c1"), .switchedOff,
    ])
    func eachStopRuleEndsTheReading(_ event: CardReading.Event) {
        var reading = started()
        #expect(reading.apply(event) == .halt)
        #expect(reading.phase == .idle && reading.card == nil)
    }

    @Test(arguments: [
        CardReading.Event.answered(card: "c2"), .closed(card: "c2"), .revised(card: "c2"), .front(card: "c1"),
    ])
    func whatHappensToAnotherCardLeavesTheReadingAlone(_ event: CardReading.Event) {
        var reading = started()
        #expect(reading.apply(event) == .none)
        #expect(reading.phase == .reading)
    }

    @Test(arguments: [CardReading.Event.interrupted, .headphonesUnplugged, .leftFront])
    func aCallUnpluggedHeadphonesOrLeavingTheFrontPausesAndPlayGoesOnFromTheSameLine(_ event: CardReading.Event) {
        var reading = started()
        _ = reading.finished(0)
        #expect(reading.apply(event) == .halt)
        #expect(reading.phase == .paused && reading.index == 1)
        #expect(reading.play() == .speak(1))
        #expect(reading.phase == .reading)
    }

    @Test func aLineEndingAfterStopOrPauseOrAJumpIsLetGo() {
        var reading = started()
        _ = reading.jump(to: 2)
        #expect(reading.finished(0) == .none)
        #expect(reading.index == 2)
        _ = reading.pause()
        #expect(reading.finished(2) == .none)
        _ = reading.play()
        _ = reading.apply(.stop)
        #expect(reading.finished(2) == .none)
        #expect(reading.phase == .idle)
    }

    @Test func backAndForwardStepALineAndStayInsideTheCard() {
        var reading = started()
        #expect(reading.back() == .none)
        #expect(reading.forward() == .speak(1))
        #expect(reading.forward() == .speak(2))
        #expect(reading.forward() == .none)
        #expect(reading.back() == .speak(1))
    }

    @Test func aStepWhilePausedMovesTheLineAndWaitsForPlay() {
        var reading = started()
        _ = reading.pause()
        #expect(reading.forward() == .none)
        #expect(reading.index == 1)
        #expect(reading.play() == .speak(1))
    }

    @Test func speedCyclesThroughTheStripsFourStepsAndRestartsTheLineBeingSaid() {
        var reading = started()
        var seen: [Double] = []
        for _ in 0..<4 { #expect(reading.cycleSpeed() == .speak(0)); seen.append(reading.speed) }
        #expect(seen == [1.25, 1.5, 2, 1])
    }

    @Test func startingAgainReplacesTheReadingAndEventsWhileIdleDoNothing() {
        var reading = started()
        #expect(reading.start(card: "c2", lines: body("Other"), enabled: true) == .speak(0))
        #expect(reading.card == "c2" && reading.lines == body("Other"))
        _ = reading.apply(.stop)
        #expect(reading.apply(.stop) == .none)
        #expect(reading.pause() == .none && reading.play() == .none)
    }

    // MARK: The sentence being said (the captain's ask: "sentence per sentence")

    /// The words the light is on, or nil when nothing is lit.
    private func lit(_ reading: CardReading) -> String? {
        guard let light = reading.light else { return nil }
        let units = Array(light.line.text.utf16)
        return String(decoding: units[light.sentence], as: UTF16.self)
    }

    @Test func theLightFollowsTheVoiceFromSentenceToSentenceAndLineToLine() {
        var reading = CardReading()
        #expect(lit(reading) == nil)
        _ = reading.start(card: "c1", lines: body("The footer moved. Nothing else did.", "Merge it?"), enabled: true)
        #expect(lit(reading) == "The footer moved.")
        // Words inside the sentence keep it; "Nothing" is at 18.
        reading.heard(0, at: 11)
        #expect(lit(reading) == "The footer moved.")
        reading.heard(0, at: 18)
        #expect(lit(reading) == "Nothing else did.")
        _ = reading.finished(0)
        #expect(lit(reading) == "Merge it?" && reading.light?.card == "c1" && reading.light?.line.place == .body(1))
        _ = reading.finished(1)
        #expect(lit(reading) == nil)
    }

    @Test func aPauseKeepsTheLightAndPlayGoesBackToTheLinesFirstSentence() {
        var reading = CardReading()
        _ = reading.start(card: "c1", lines: body("The footer moved. Nothing else did."), enabled: true)
        reading.heard(0, at: 18)
        _ = reading.pause()
        #expect(lit(reading) == "Nothing else did.")
        // A word the voice said as it was stopped.
        reading.heard(0, at: 0)
        #expect(lit(reading) == "Nothing else did.")
        _ = reading.play()
        #expect(lit(reading) == "The footer moved.")
    }

    @Test func aWordOfALineAlreadyLeftMovesNoLight() {
        var reading = CardReading()
        _ = reading.start(card: "c1", lines: body("The footer moved. Nothing else did.", "Merge it? Or wait?"), enabled: true)
        _ = reading.forward()
        reading.heard(0, at: 18)
        #expect(lit(reading) == "Merge it?")
    }

    // MARK: The Siri phrase (INA-167: "Siri says reading is off while the switch is off")

    @Test func theSiriPhraseSaysOffBeforeAnythingElseAndReadsTheFirstWaitingCardWhenOn() {
        #expect(CardReadAsk.outcome(enabled: false, joined: true, firstCard: "card-1") == .off)
        #expect(CardReadAsk.outcome(enabled: false, joined: false, firstCard: nil) == .off)
        #expect(CardReadAsk.outcome(enabled: true, joined: false, firstCard: nil) == .notJoined)
        #expect(CardReadAsk.outcome(enabled: true, joined: true, firstCard: nil) == .none)
        #expect(CardReadAsk.outcome(enabled: true, joined: true, firstCard: "card-1") == .read(card: "card-1"))
    }

    @Test func anAskStartsOnlyTheAskedCardAndOnlyWithinFifteenSeconds() {
        let asked = Date(timeIntervalSince1970: 1_000_000)
        let ask = (card: "card-1", at: asked)
        #expect(CardReadAsk.starts(card: "card-1", asked: ask, now: asked.addingTimeInterval(14)))
        #expect(!CardReadAsk.starts(card: "card-1", asked: ask, now: asked.addingTimeInterval(16)))
        #expect(!CardReadAsk.starts(card: "card-2", asked: ask, now: asked.addingTimeInterval(1)))
        #expect(CardReadAsk.expired(at: asked, now: asked.addingTimeInterval(16)))
        #expect(!CardReadAsk.expired(at: asked, now: asked.addingTimeInterval(14)))
    }
}
