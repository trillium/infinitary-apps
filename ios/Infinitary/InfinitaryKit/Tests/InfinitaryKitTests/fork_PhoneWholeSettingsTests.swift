import Foundation
import Testing
@testable import InfinitaryKit

/// Settings → All settings (docs/helper/fork_whole-settings.md): the page as the computer serves it, this device's
/// own switch, and what a row sends. Fixtures/fork_whole-settings.json is a page the computer's own schema accepts
/// (src/shared/fork_wholeSettings.test.ts reads the same file).
@MainActor
struct ForkPhoneWholeSettingsTests {
    private static func fixture() throws -> PhoneWholePage {
        let url = try #require(Bundle.module.url(forResource: "fork_whole-settings", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(PhoneWholePage.self, from: Data(contentsOf: url))
    }

    /// A model on defaults of its own, with the fixture's page read.
    private static func read(_ name: String = "whole-settings-tests-\(UUID().uuidString)") async throws -> (PhoneWholeSettings, UserDefaults) {
        let defaults = try #require(UserDefaults(suiteName: name))
        defaults.removePersistentDomain(forName: name)
        let whole = PhoneWholeSettings(defaults: defaults)
        let page = try fixture()
        await whole.read { page }
        return (whole, defaults)
    }

    private static func changed(_ json: String) throws -> PhoneWholeChanged {
        try JSONDecoder().decode(PhoneWholeChanged.self, from: Data(json.utf8))
    }

    @Test func readsThePageTheComputerServes() throws {
        let page = try Self.fixture()
        #expect(page.settings.map(\.id) == [
            "early-reset", "diagnostics", "window-size", "language", "window-wash", "line-enders", "account-rename",
            "account-pause", "firstmate-account", "refresh-usage", "purge",
        ])
        let size = try #require(page.settings.first { $0.id == "window-size" }?.fields.first)
        #expect(size.kind == .pick)
        #expect(size.value == .text("100"))
        #expect(size.options.map(\.id) == ["90", "100", "110"])
        let wash = try #require(page.settings.first { $0.id == "window-wash" }?.fields.first)
        #expect(wash.kind == .number)
        #expect(wash.value == .number(20))
        #expect(wash.min == 0)
        #expect(wash.max == 100)
        #expect(wash.whole)
        let words = try #require(page.settings.first { $0.id == "line-enders" }?.fields.last)
        #expect(words.value == .lines(["over"]))
        let diagnostics = try #require(page.settings.first { $0.id == "diagnostics" }?.onlySwitch)
        #expect(diagnostics.offOnly)
        #expect(diagnostics.value == .bool(false))
        #expect(page.settings.first { $0.id == "early-reset" }?.onlySwitch?.offOnly == false)
        #expect(page.settings.first { $0.id == "line-enders" }?.onlySwitch == nil)
        #expect(page.settings.first { $0.id == "purge" }?.danger == true)
    }

    @Test func listsOnlySectionsThatHoldARowAndGroupsWhatIsLeftOutUnderEverySection() throws {
        let page = try Self.fixture()
        #expect(page.offered.map(\.id) == ["general", "appearance", "subscriptions"])
        #expect(page.settings(in: "appearance").map(\.id) == ["window-size", "language", "window-wash"])
        #expect(page.leftOutGroups.map(\.title) == ["General", "Secrets"])
        #expect(page.leftOutGroups.map { $0.rows.map(\.id) } == [["hooks"], ["secret-forget"]])
    }

    @Test func saysARowsValueInWords() throws {
        let page = try Self.fixture()
        let summaries = Dictionary(uniqueKeysWithValues: page.settings.map { ($0.id, $0.summary) })
        #expect(summaries["window-size"] == "100%")
        #expect(summaries["language"] == "Deutsch")
        #expect(summaries["window-wash"] == "20")
        #expect(summaries["line-enders"] == "over")
        #expect(summaries["refresh-usage"] == "")
        // None the computer keeps is said by its word; a value the computer cannot tell says nothing, never none.
        #expect(summaries["firstmate-account"] == "Not chosen yet")
        #expect(summaries["account-rename"] == "")
        #expect(summaries["account-pause"] == "")
    }

    @Test func aValueLeftOutIsUnknownAndNoneIsAValueOfItsOwn() throws {
        let page = try Self.fixture()
        let paused = try #require(page.settings.first { $0.id == "account-pause" }?.fields.last)
        #expect(!paused.known)
        #expect(paused.value == nil)
        let account = try #require(page.settings.first { $0.id == "firstmate-account" }?.fields.first)
        #expect(account.known)
        #expect(account.value == nil)
        // A row that is one switch flips in its list only where the computer says how it stands.
        let lone = try JSONDecoder().decode(PhoneWholeSetting.self, from: Data(#"""
            {"id":"lone","section":"general","title":"Lone","danger":false,
             "fields":[{"name":"on","title":"On","kind":"switch","required":true}]}
            """#.utf8))
        #expect(lone.onlySwitch == nil)
        #expect(page.settings.first { $0.id == "early-reset" }?.onlySwitch != nil)
    }

    @Test func aChoiceWhoseListIsEmptyHasNothingToChooseUnlessNoneIsAChoice() throws {
        func field(_ json: String) throws -> PhoneWholeField { try JSONDecoder().decode(PhoneWholeField.self, from: Data(json.utf8)) }
        #expect(try field(#"{"name":"id","title":"Job","kind":"pick","required":true,"options":[]}"#).nothingToChoose)
        #expect(try !field(#"{"name":"accountId","title":"Account","kind":"pick","required":true,"none":"Not chosen yet","options":[],"value":null}"#)
            .nothingToChoose)
        #expect(try !field(#"{"name":"name","title":"Name","kind":"text","required":true}"#).nothingToChoose)
        let language = try #require(Self.fixture().settings.first { $0.id == "language" }?.fields.first)
        #expect(!language.nothingToChoose)
    }

    @Test func aFieldKindANewerComputerAddsIsTypedAsWords() throws {
        let field = try JSONDecoder().decode(PhoneWholeField.self, from: Data(
            #"{"name":"when","title":"When","kind":"clock","required":false,"value":"09:00"}"#.utf8))
        #expect(field.kind == .text)
        #expect(field.value == .text("09:00"))
    }

    @Test func switchStartsOnAndKeepsEachChoiceAcrossReads() throws {
        let name = "whole-settings-tests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        #expect(PhoneWholeSettings(defaults: defaults).on)
        for on in [false, true, false] {
            PhoneWholeSettings(defaults: defaults).on = on
            // A fresh reader of the same domain stands in for the next launch.
            #expect(PhoneWholeSettings(defaults: try #require(UserDefaults(suiteName: name))).on == on)
        }
    }

    @Test func offForgetsThePageAndAsksTheComputerNothing() async throws {
        let (whole, _) = try await Self.read()
        whole.open(.section("appearance"))
        whole.draft("window-wash", "strength", .text("40"))
        whole.on = false
        #expect(whole.page == nil)
        #expect(whole.reading == .none)
        #expect(whole.path.isEmpty)
        #expect(whole.drafts.isEmpty)
        var asked = 0
        await whole.read { asked += 1; return try Self.fixture() }
        let sent = await whole.change("early-reset", ["enabled": .bool(false)]) { _ in
            asked += 1
            return try Self.changed(#"{"ok":true,"setting":null}"#)
        }
        #expect(asked == 0)
        #expect(sent == .refused)
        #expect(whole.page == nil)
    }

    @Test func aComputerThatRefusesThePageIsToldToUpdateAndOneOutOfReachKeepsTheRowsLastRead() async throws {
        let name = "whole-settings-tests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: name))
        defer { defaults.removePersistentDomain(forName: name) }
        let whole = PhoneWholeSettings(defaults: defaults)
        await whole.read { throw PhoneError.unavailable }
        #expect(whole.reading == .none)
        await whole.read { throw PhoneError.refused("inf:whole-settings:get is not a request this computer answers.") }
        #expect(whole.reading == .updateThere)
        #expect(whole.page == nil)
        await whole.read { try Self.fixture() }
        #expect(whole.reading == .read)
        await whole.read { throw PhoneError.unavailable }
        await whole.read { throw PhoneError.refused("no") }
        #expect(whole.reading == .read)
        #expect(whole.page?.settings.count == 11)
    }

    @Test func sendsOneRowsFieldsAndKeepsTheRowTheComputerAnswers() async throws {
        let (whole, _) = try await Self.read()
        var sent: [[String: Any]] = []
        let kept = await whole.change("early-reset", ["enabled": .bool(false)]) { change in
            sent.append(change)
            #expect(whole.changing == ["early-reset"])
            return try Self.changed(#"""
            {"ok":true,"setting":{"id":"early-reset","section":"subscriptions","title":"Restart work when a limit resets early",
            "fields":[{"name":"enabled","title":"On","kind":"switch","required":true,"value":false}],"danger":false}}
            """#)
        }
        #expect(kept == .kept)
        #expect(whole.changing.isEmpty)
        #expect(sent.count == 1)
        #expect(sent.first?["id"] as? String == "early-reset")
        #expect(sent.first?["language"] as? String == PhoneWords.language)
        #expect((sent.first?["value"] as? [String: Any])?["enabled"] as? Bool == false)
        // No yes goes with a change the person was not asked about.
        #expect(sent.first?["sure"] == nil)
        #expect(whole.setting("early-reset")?.onlySwitch?.value == .bool(false))
        #expect(whole.page?.settings.count == 11)
        #expect(whole.problem == nil)
    }

    @Test func aRefusalShowsTheComputersWordsAndKeepsWhatWasTyped() async throws {
        let (whole, _) = try await Self.read()
        whole.open(.section("appearance"))
        whole.open(.setting("window-wash"))
        whole.draft("window-wash", "strength", .text("400"))
        let wash = try #require(whole.setting("window-wash"))
        let fields = try #require(whole.sending(wash))
        #expect(fields["strength"] == .some(.number(400)))
        let kept = await whole.change("window-wash", fields) { _ in
            try Self.changed(#"{"ok":false,"refusal":"Strength is 400, and at most 100 pass."}"#)
        }
        #expect(kept == .refused)
        #expect(whole.problem == "Strength is 400, and at most 100 pass.")
        #expect(whole.shown(wash, wash.fields[0]) == .text("400"))
        #expect(whole.setting("window-wash")?.fields.first?.value == .number(20))
        let lost = await whole.change("window-wash", fields) { _ in throw PhoneError.unavailable }
        #expect(lost == .refused)
        #expect(whole.problem == PhoneError.unavailable.localizedDescription)
        #expect(whole.shown(wash, wash.fields[0]) == .text("400"))
    }

    @Test func saveSendsEveryFieldAsThePageShowsItAndWaitsForOnesTheSettingNeeds() async throws {
        let (whole, _) = try await Self.read()
        let rename = try #require(whole.setting("account-rename"))
        #expect(whole.sending(rename) == nil)
        whole.draft("account-rename", "accountId", .text("acct-1"))
        #expect(whole.sending(rename) == nil)
        whole.draft("account-rename", "name", .text("  "))
        #expect(whole.sending(rename) == nil)
        whole.draft("account-rename", "name", .text("Home"))
        #expect(whole.sending(rename) == ["accountId": .text("acct-1"), "name": .text("Home")])

        let enders = try #require(whole.setting("line-enders"))
        whole.draft("line-enders", "words", .lines(["over", "", " done ", ""]))
        #expect(whole.sending(enders) == ["enabled": .bool(true), "words": .lines(["over", "done"])])

        let wash = try #require(whole.setting("window-wash"))
        #expect(whole.sending(wash) == ["strength": .number(20)])
        whole.draft("window-wash", "strength", .text("4o"))
        #expect(whole.sending(wash) == nil)
        whole.draft("window-wash", "strength", .text("12,5"))
        #expect(whole.sending(wash) == ["strength": .number(12.5)])
        whole.draft("window-wash", "strength", .text(""))
        #expect(whole.sending(wash) == nil)

        let language = try #require(whole.setting("language"))
        #expect(whole.sending(language) == ["language": .text("de")])
        // None is a choice the person can save, though the setting must be sent a value.
        #expect(language.fields[0].required)
        whole.draft("language", "language", nil)
        #expect(whole.shown(language, language.fields[0]) == nil)
        #expect(whole.showsNone(language, language.fields[0]))
        #expect(whole.sending(language) == ["language": PhoneWholeValue?.none])

        // None the computer keeps is sent as it stands; a switch it cannot tell holds Save until it is chosen.
        let firstMate = try #require(whole.setting("firstmate-account"))
        #expect(whole.showsNone(firstMate, firstMate.fields[0]))
        #expect(whole.sending(firstMate) == ["accountId": PhoneWholeValue?.none])
        let pause = try #require(whole.setting("account-pause"))
        #expect(!whole.showsNone(pause, pause.fields[0]))
        whole.draft("account-pause", "accountId", .text("acct-1"))
        #expect(whole.sending(pause) == nil)
        whole.draft("account-pause", "paused", .bool(false))
        #expect(whole.sending(pause) == ["accountId": .text("acct-1"), "paused": .bool(false)])

        #expect(whole.sending(try #require(whole.setting("refresh-usage"))) == [:])
    }

    @Test func aChangeTheComputerAsksAboutWaitsForTheYesAndThenGoesAsSure() async throws {
        let (whole, _) = try await Self.read()
        whole.open(.section("general"))
        whole.open(.setting("purge"))
        var sent: [[String: Any]] = []
        let asked = await whole.change("purge", [:]) { change in
            sent.append(change)
            return try Self.changed(#"{"ok":false,"asks":"This purges your saved task data, and it cannot be undone."}"#)
        }
        #expect(asked == .asks("This purges your saved task data, and it cannot be undone."))
        // A question is no refusal: the page shows no problem and stays as it was.
        #expect(whole.problem == nil)
        #expect(whole.path.last == .setting("purge"))
        #expect(sent.first?["sure"] == nil)
        let done = await whole.change("purge", [:], sure: true) { change in
            sent.append(change)
            return try Self.changed(#"{"ok":true,"setting":null}"#)
        }
        #expect(done == .kept)
        #expect(sent.last?["sure"] as? Bool == true)
    }

    @Test func whatACheckFoundStaysOnItsPageUntilThePageIsLeftOrChanged() async throws {
        let (whole, _) = try await Self.read()
        whole.open(.section("subscriptions"))
        whole.open(.setting("refresh-usage"))
        let kept = await whole.change("refresh-usage", [:]) { _ in
            try Self.changed(#"{"ok":true,"setting":null,"found":"Checked just now"}"#)
        }
        #expect(kept == .kept)
        #expect(whole.found == "Checked just now")
        #expect(whole.back())
        #expect(whole.found == nil)
    }

    @Test func aChoiceOfNoneGoesAsNullAndAWholeNumberAsAnInteger() async throws {
        let (whole, _) = try await Self.read()
        var sent: [String: Any] = [:]
        await whole.change("language", ["language": PhoneWholeValue?.none]) { change in
            sent = change
            return try Self.changed(#"{"ok":true,"setting":null}"#)
        }
        #expect((sent["value"] as? [String: Any])?["language"] is NSNull)
        let text = String(decoding: try JSONSerialization.data(withJSONObject: [
            PhoneWholeValue.number(40).sent, PhoneWholeValue.number(12.5).sent, PhoneWholeValue.bool(true).sent,
            PhoneWholeValue.text("110").sent, PhoneWholeValue.lines(["over"]).sent,
        ]), as: UTF8.self)
        #expect(text == #"[40,12.5,true,"110",["over"]]"#)
    }

    /// A phone the computer lets only read sends no change (`ReadOnlySession.sendCall` refuses one before it is sent),
    /// and the page's read is no change.
    @Test func theChangeRequestIsAChangeAndTheReadIsNot() {
        #expect(PhoneRequest.wholeSettingsChange.changes)
        #expect(!PhoneRequest.wholeSettings.changes)
        #expect(PhoneRequest.wholeSettings.rawValue == "inf:whole-settings:get")
        #expect(PhoneRequest.wholeSettingsChange.rawValue == "inf:whole-settings:change")
    }

    @Test func backGoesUpOnePageAndDropsWhatWasTypedInTheRowItLeaves() async throws {
        let (whole, _) = try await Self.read()
        #expect(!whole.back())
        whole.open(.section("appearance"))
        whole.open(.setting("language"))
        whole.open(.choice(setting: "language", field: "language"))
        whole.draft("language", "language", .text("en"))
        #expect(whole.deep)
        #expect(whole.back())
        #expect(whole.path == [.section("appearance"), .setting("language")])
        // The choice made on the page under it stays on the row's page until that page is left.
        let language = try #require(whole.setting("language"))
        #expect(whole.shown(language, language.fields[0]) == .text("en"))
        #expect(whole.back())
        #expect(whole.shown(language, language.fields[0]) == .text("de"))
        #expect(whole.back())
        #expect(!whole.deep)
        #expect(!whole.back())
    }

    @Test func aRowTheComputerStopsServingClosesWithThePagesUnderIt() async throws {
        let (whole, _) = try await Self.read()
        whole.open(.section("appearance"))
        whole.open(.setting("language"))
        whole.open(.choice(setting: "language", field: "language"))
        let page = try Self.fixture()
        let fewer = PhoneWholePage(sections: page.sections, settings: page.settings.filter { $0.id != "language" }, leftOut: page.leftOut)
        await whole.read { fewer }
        #expect(whole.path == [.section("appearance")])
    }
}
