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

    /// A wait whose timer a test runs by hand.
    @MainActor private final class Rig {
        var text = ""
        var blocked = false
        var settings: PhoneLineEnderSettings? = PhoneLineEnderSettings(enabled: true, words: ["bravely", "lap"])
        var sent: [String] = []
        var runs: [@MainActor () -> Void] = []
        var stopped = 0
        lazy var wait: PhoneLineEnderWait = {
            let wait = PhoneLineEnderWait { [unowned self] _, fire in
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

    @Test func nothingStartsWhileBlockedOrSwitchedOff() {
        let rig = Rig()
        rig.blocked = true
        rig.type("status bravely")
        #expect(!rig.wait.waiting)
        rig.blocked = false
        rig.settings = PhoneLineEnderSettings(enabled: false, words: ["bravely"])
        rig.type("status bravely")
        #expect(!rig.wait.waiting)
        rig.settings = nil
        rig.type("status bravely")
        #expect(!rig.wait.waiting)
    }

    @Test func theWordAloneSendsAnEmptyRest() {
        let rig = Rig()
        rig.type("lap")
        rig.runTimer()
        #expect(rig.sent == [""])
    }
}
