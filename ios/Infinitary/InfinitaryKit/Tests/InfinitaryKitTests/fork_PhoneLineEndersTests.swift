import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's ask (FORK-1494): a message ending in one of their line enders sends what stands before it, as on the
/// computer. The phrases are the desktop's own table (`scripts/fork_generate-phone-line-enders.ts`), so the two agree.
@MainActor
struct PhoneLineEndersTests {
    private struct Table: Decodable {
        struct Case: Decodable { let text: String; let rest: String? }
        let words: [String]
        let cases: [Case]
    }

    private static let table: Table = {
        let url = Bundle.module.url(forResource: "fork_PhoneLineEnders.generated", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONDecoder().decode(Table.self, from: Data(contentsOf: url))
    }()

    @Test func theDesktopsPhrasesMatchTheSameWay() {
        #expect(Self.table.cases.count > 10)
        for item in Self.table.cases {
            #expect(PhoneLineEnders.match(item.text, words: Self.table.words)?.rest == item.rest, Comment(rawValue: item.text))
        }
    }

    @Test func noWordsMatchNothing() {
        #expect(PhoneLineEnders.match("status bravely", words: []) == nil)
    }

    @Test func theWaitIsOneSecond() {
        #expect(PhoneLineEnders.wait == 1)
    }

    /// A wait whose timer a test runs by hand, and whose clock a test moves.
    @MainActor private final class Rig {
        var text = ""
        var blocked = false
        var settings: PhoneLineEnderSettings? = PhoneLineEnderSettings(enabled: true, words: ["bravely", "lap"])
        var sent: [String] = []
        var runs: [@MainActor () -> Void] = []
        var stopped = 0
        var clock = Date(timeIntervalSince1970: 1_798_672_726)
        lazy var wait: PhoneLineEnderWait = {
            let wait = PhoneLineEnderWait(now: { [unowned self] in clock }) { [unowned self] _, fire in
                runs.append(fire)
                return { [unowned self] in stopped += 1 }
            }
            wait.reading = { [unowned self] in .init(text: text, settings: settings, blocked: blocked) }
            wait.send = { [unowned self] in sent.append($0); text = $0 }
            return wait
        }()

        func type(_ value: String) { let old = text; text = value; wait.edited(value, from: old) }
        func runTimer() { runs.last?() }
    }

    @Test func aTypedEnderTintsThenSendsTheRest() {
        let rig = Rig()
        rig.type("status, bravely.")
        #expect(rig.wait.waiting)
        rig.runTimer()
        #expect(rig.sent == ["status."])
        #expect(!rig.wait.waiting)
    }

    /// A correction earlier in a draft that already ends in an ender starts no wait.
    @Test func anEditBeforeTheEnderStartsNoWait() {
        let rig = Rig()
        rig.text = "fix the tpyo bravely"
        rig.type("fix the typo bravely")
        #expect(!rig.wait.waiting)
        rig.type("fix the typo bravely.")
        #expect(rig.wait.waiting)
    }

    /// Dictating ' bravely' after a word that also ends in y is an edit at the end, not one earlier in the draft.
    @Test func anInsertionAtTheEndInTheLettersTheBoxEndedInStartsAWait() {
        let rig = Rig()
        rig.text = "Ship it today"
        rig.type("Ship it today bravely")
        #expect(rig.wait.waiting)
        #expect(PhoneLineEnders.editEnd(old: "bravelyy", new: "bravely") == 7)
    }

    @Test func aFurtherEditEndsTheWait() {
        let rig = Rig()
        rig.type("status bravely")
        rig.type("status bravely and")
        #expect(!rig.wait.waiting)
        rig.runTimer()
        #expect(rig.sent.isEmpty)
    }

    @Test func aTimerThatRunsAfterTheTextChangedSendsNothing() {
        let rig = Rig()
        rig.type("status bravely")
        rig.text = "status lap"
        rig.runTimer()
        #expect(rig.sent.isEmpty)
    }

    @Test func escapeEndsTheWaitAndTheSameWordDoesNotStartAnother() {
        let rig = Rig()
        rig.type("status bravely")
        #expect(rig.wait.escape())
        #expect(!rig.wait.escape())
        rig.type("status bravely ")
        #expect(!rig.wait.waiting)
        rig.type("status bravely and then lap")
        #expect(rig.wait.waiting)
    }

    @Test func aDraftReplacedFromOutsideEndsTheWaitAndStartsNone() {
        let rig = Rig()
        rig.type("status bravely")
        rig.wait.replaced("")
        #expect(!rig.wait.waiting)
        rig.wait.replaced("restored lap")
        #expect(!rig.wait.waiting)
    }

    /// Each case types a text of its own: setting the same text again is no edit and would start nothing anyway.
    @Test func nothingStartsWhileBlockedOrSwitchedOff() {
        let rig = Rig()
        rig.blocked = true
        rig.type("status bravely")
        #expect(!rig.wait.waiting)
        rig.blocked = false
        rig.settings = PhoneLineEnderSettings(enabled: false, words: ["bravely"])
        rig.type("status bravely lap bravely")
        #expect(!rig.wait.waiting)
        rig.text = ""
        rig.type(Self.dictated)
        #expect(!rig.wait.waiting)
        rig.settings = nil
        rig.type("all clear bravely")
        #expect(!rig.wait.waiting)
    }

    @Test func theWordAloneSendsAnEmptyRest() {
        let rig = Rig()
        rig.type("lap")
        rig.runTimer()
        #expect(rig.sent == [""])
    }

    /// What SayType's keyboard left in the message box after its own bravely, as FORK-2117 read it on a simulator: one
    /// edit took the box from empty to these words and a line break, and the word never arrived.
    private static let dictated = "Check the harbor lights tonight.\n"

    /// The captain's ask (FORK-1494) for a keyboard that takes the word out itself: the words that came with the line
    /// break send without it.
    @Test func aLineBreakThatComesWithItsWordsSendsThem() {
        let rig = Rig()
        rig.type(Self.dictated)
        #expect(rig.wait.waiting)
        rig.runTimer()
        #expect(rig.sent == ["Check the harbor lights tonight."])
    }

    /// A field sets its text twice for one change, which that reading showed as a second edit from the text to itself.
    @Test func theSameTextSetAgainLeavesTheWaitRunning() {
        let rig = Rig()
        rig.type(Self.dictated)
        rig.wait.edited(Self.dictated, from: Self.dictated)
        #expect(rig.wait.waiting)
        #expect(rig.stopped == 0)
        rig.runTimer()
        #expect(rig.sent == ["Check the harbor lights tonight."])
    }

    /// The approved part's "Return keeps adding a line", for a Return pressed by hand: it comes alone, after the words.
    @Test func aReturnPressedAfterTheWordsAddsALine() {
        let rig = Rig()
        rig.type("Moor at the north quay")
        rig.clock += 0.4
        rig.type("Moor at the north quay\n")
        #expect(!rig.wait.waiting)
        #expect(rig.runs.isEmpty)
    }

    /// A phone may hand over a dictation keyboard's words and its line break apart, one right after the other.
    @Test func aLineBreakRightAfterItsWordsSendsThem() {
        let rig = Rig()
        rig.type("Check the harbor lights tonight.")
        rig.clock += 0.004
        rig.type(Self.dictated)
        #expect(rig.wait.waiting)
        rig.runTimer()
        #expect(rig.sent == ["Check the harbor lights tonight."])
    }

    /// A keyboard that corrects the last word as Return is pressed replaces letters, which dictation never does: in one
    /// edit with the line break, or in an edit of its own just before it.
    @Test func aReturnThatComesWithACorrectionAddsALine() {
        let together = Rig()
        together.type("Send teh")
        together.clock += 0.4
        together.type("Send the\n")
        #expect(!together.wait.waiting)

        let apart = Rig()
        apart.type("Send teh")
        apart.clock += 0.4
        apart.type("Send the")
        apart.clock += 0.004
        apart.type("Send the\n")
        #expect(!apart.wait.waiting)
    }

    /// A keyboard that finishes the last word as Return is pressed adds letters to that word and no words of their own:
    /// in one edit with the line break, or in an edit of its own just before it.
    @Test func aReturnThatComesAsTheLastWordIsFinishedAddsALine() {
        let together = Rig()
        together.type("Send tomorro")
        together.clock += 0.4
        together.type("Send tomorrow\n")
        #expect(!together.wait.waiting)

        let apart = Rig()
        apart.type("Send tomorro")
        apart.clock += 0.4
        apart.type("Send tomorrow")
        apart.clock += 0.004
        apart.type("Send tomorrow\n")
        #expect(!apart.wait.waiting)
    }

    @Test func aLineBreakInsideTheWordsStartsNoWait() {
        let rig = Rig()
        rig.type("Check the harbor lights\ntonight.")
        #expect(!rig.wait.waiting)
    }

    @Test func escapeEndsALineBreaksWaitAndKeepsTheLine() {
        let rig = Rig()
        rig.type(Self.dictated)
        #expect(rig.wait.escape())
        #expect(!rig.wait.waiting)
        rig.runTimer()
        #expect(rig.sent.isEmpty)
        #expect(rig.text == Self.dictated)
    }

    @Test func aRestoredDraftEndingInALineBreakStartsNoWait() {
        let rig = Rig()
        rig.wait.replaced(Self.dictated)
        #expect(!rig.wait.waiting)
        #expect(rig.runs.isEmpty)
    }

    @Test func whatStandsBeforeAFinalLineBreakIsWhatSends() {
        #expect(PhoneLineEnders.beforeBreak("\n") == nil)
        #expect(PhoneLineEnders.beforeBreak("status") == nil)
        #expect(PhoneLineEnders.beforeBreak("first line\nsecond line \n") == "first line\nsecond line")
    }
}
