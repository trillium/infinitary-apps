import Foundation
import Testing
@testable import InfinitaryKit

/// INF-4239 piece 4: the phone reads an ask to keep a secret off Infinitary's own card, as the Mac's
/// `secretKeepFields` does, and its Keep sends what was typed with the button's pass in its own request. The card is
/// shaped as SecretAsks.raiseAsk raises it (src/core/secrets/askToKeep.ts); the home stand-in answers as its keep does.
@MainActor struct PhoneSecretAskTests {
    @MainActor final class Home: SecretsKeeping {
        let computerName = "Studio Mac mini"
        private(set) var sent: [(channel: PhoneRequest, input: [String: Any])] = []
        var answer: [String: Any] = ["kept": true]
        var unreachable = false

        func request<T: Decodable & Sendable>(_ channel: PhoneRequest, args: [Any], as: T.Type) async throws -> T {
            sent.append((channel, try #require(args.first as? [String: Any])))
            if unreachable { throw PhoneError.unconfirmed }
            return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: answer))
        }
    }

    static let twoSecrets = #"{"fields":[{"id":"s1","name":"Stripe test key","place":"Test"},{"id":"s2","name":"Webhook secret"}]}"#

    static func card(author: String = "host", offer: String = twoSecrets) throws -> PhoneCard {
        return try PhoneCard(.object([
            "id": .string("card-secrets-ask-t1-stripe"), "title": .string("Add Stripe test key and Webhook secret to Secrets?"), "author": .string(author),
            "body": .string("<p>Asked.</p>"),
            "actions": .array([
                .object(["id": .string("pass-dont"), "label": .string("Don't save"), "variant": .string("ghost"),
                         "effect": .object(["kind": .string("host"), "op": .string("secrets-decision"), "arg": .string("pass-dont")])]),
                .object(["id": .string("pass-keep"), "label": .string("Save secrets"), "default": .bool(true),
                         "effect": .object(["kind": .string("host"), "op": .string("secrets-keep"), "arg": .string(offer)])]),
            ]),
        ]))
    }

    @Test func readsTheFieldsAnInfinitaryCardAsksFor() throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card()))
        #expect(ask.pass == "pass-keep")
        #expect(ask.fields.map(\.id) == ["s1", "s2"])
        #expect(ask.fields.map(\.place) == ["Test", nil])
        #expect(ask.fields.map(\.details) == [[PhoneMessages.phoneSecretsAskPlace(place: "Test")], []])
    }

    /// INF-5516's plan: a replacement's label names the version it replaces, read from the Save button's offer, once
    /// beside the name rather than inside the field.
    @Test func aReplacementNamesTheVersionItReplaces() throws {
        let offer = #"{"fields":[{"id":"s1","name":"Planning calendar","place":"staging","replaces":{"ref":"planning-calendar","version":2}}]}"#
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: offer)))
        #expect(ask.fields.first?.replaces == 2)
        #expect(ask.fields.first?.details == [
            PhoneMessages.phoneSecretsAskPlace(place: "staging"), PhoneMessages.phoneSecretsAskReplaces(version: "2"),
        ])
    }

    /// An agent's own card cannot make the phone draw a secret field.
    @Test func anAgentsCardAsksForNothing() throws {
        #expect(PhoneSecretAsk.of(try Self.card(author: "crewmate")) == nil)
    }

    /// Intent: the review of this change. A card's id can be asked again and field ids are only s1, s2 in order, so a
    /// typed value stays only with the secret it was typed for, and only while that field still takes typing.
    @Test func aTypedValueStaysOnlyWithTheSecretItWasTypedFor() throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card()))
        let typed = [ask.fields[0].held: "sk_test_invented", ask.fields[1].held: "whsec_invented"]
        #expect(ask.values(ask.stillTyped(typed)) == ["s1": "sk_test_invented", "s2": "whsec_invented"])

        let another = #"{"fields":[{"id":"s1","name":"Stripe live key","place":"Test"},{"id":"s2","name":"Webhook secret","place":"Live"}]}"#
        let again = try #require(PhoneSecretAsk.of(try Self.card(offer: another)))
        #expect(again.stillTyped(typed) == [:])
        #expect(again.values(typed) == ["s1": "", "s2": ""])

        let filled = #"{"fields":[{"id":"s1","name":"Stripe test key","place":"Test","filled":"keys.txt"},{"id":"s2","name":"Webhook secret"}]}"#
        let after = try #require(PhoneSecretAsk.of(try Self.card(offer: filled)))
        #expect(after.stillTyped(typed) == [ask.fields[1].held: "whsec_invented"])
    }

    @Test func keepSendsEachValueWithThePassInItsOwnRequest() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card()))
        let home = Home()
        let outcome = try await ask.keep(["s1": "sk_test_invented", "s2": "whsec_invented"], home: home)
        #expect(outcome == .kept)
        #expect(home.sent.count == 1)
        #expect(home.sent.first?.channel == .secretKeep)
        #expect(home.sent.first?.input["pass"] as? String == "pass-keep")
        let values = try #require(home.sent.first?.input["values"] as? [[String: String]])
        #expect(values == [["field": "s1", "value": "sk_test_invented"], ["field": "s2", "value": "whsec_invented"]])
    }

    @Test func aKeepTheHomeRefusesSaysWhy() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card()))
        let home = Home()
        home.answer = ["kept": false, "words": "Secrets storage is locked. Unlock it, then save again."]
        let outcome = try await ask.keep(["s1": "a", "s2": "b"], home: home)
        #expect(outcome == .refused("Secrets storage is locked. Unlock it, then save again."))
    }
    // Intent: FORK-441's approved plan, piece 3, "Choose file on the iPhone and iPad ask card". The offer is shaped as
    // SecretAsks.raiseAsk writes it for a view listing `secrets-ask-file` (src/core/secrets/askToKeep.ts).
    static let fileOffer = #"{"drop":true,"fields":[{"id":"s1","name":"App Store Connect key","file":"AuthKey_*.p8","scope":"Upload builds","filled":"AuthKey_ABC123.p8"},{"id":"s2","name":"Stripe test key","place":"Test"}]}"#

    static let envLine = "STRIPE_TEST_KEY=sk_test_invented\n"

    static func chosen(_ name: String = "stripe.env", _ contents: Data = Data(envLine.utf8)) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("chosen-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name)
        try contents.write(to: url)
        return url
    }

    @Test func chooseFileIsOfferedOnlyWhereTheComputerTakesOne() throws {
        #expect(try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer))).takesFile)
        #expect(!(try #require(PhoneSecretAsk.of(try Self.card()))).takesFile)
    }

    @Test func aFilledFieldSaysSoAndSendsNothingTypedBeforeIt() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        #expect(ask.fields.map(\.filled) == ["AuthKey_ABC123.p8", nil])
        #expect(ask.fields[0].needs.contains("Upload builds") && ask.fields[0].needs.contains("AuthKey_*.p8"))
        let home = Home()
        _ = try await ask.keep(["s1": "typed before the file", "s2": "sk_test_invented"], home: home)
        let values = try #require(home.sent.first?.input["values"] as? [[String: String]])
        #expect(values == [["field": "s1", "value": ""], ["field": "s2", "value": "sk_test_invented"]])
    }

    @Test func aChosenFileGoesWithThePassAndItsOriginalGoesOnceTaken() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        let home = Home()
        home.answer = ["taken": true]
        let url = try Self.chosen()
        let outcome = try await ask.send(url, home: home)
        #expect(outcome == .taken(removed: true, fromICloud: false))
        #expect(home.sent.map(\.channel) == [.secretKeepFile])
        let input = try #require(home.sent.first?.input as? [String: String])
        #expect(input == ["pass": "pass-keep", "name": "stripe.env",
                          "bytes": "U1RSSVBFX1RFU1RfS0VZPXNrX3Rlc3RfaW52ZW50ZWQK"])
        #expect(!FileManager.default.fileExists(atPath: url.path))
    }

    @Test func aFileFromICloudDriveIsSaidToBeSoOnceRemoved() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        let home = Home()
        home.answer = ["taken": true]
        let outcome = try await ask.send(try Self.chosen(), home: home, isInICloud: { _ in true })
        #expect(outcome == .taken(removed: true, fromICloud: true))
    }

    @Test func aFileTheComputerDoesNotTakeStays() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        let home = Home()
        home.answer = ["taken": false, "words": "That file names secrets this card does not ask for."]
        let url = try Self.chosen()
        #expect(try await ask.send(url, home: home) == .refused("That file names secrets this card does not ask for."))
        #expect(FileManager.default.fileExists(atPath: url.path))
    }

    @Test func aFileWithNoAnswerFromTheComputerStays() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        let home = Home()
        home.unreachable = true
        let url = try Self.chosen()
        await #expect(throws: PhoneError.self) { try await ask.send(url, home: home) }
        #expect(FileManager.default.fileExists(atPath: url.path))
    }

    @Test func aFileOverTheComputersLimitIsNeverSent() async throws {
        let ask = try #require(PhoneSecretAsk.of(try Self.card(offer: Self.fileOffer)))
        let home = Home()
        let url = try Self.chosen("big.bin", Data(count: PhoneContract.secretFileMaxBytes + 1))
        guard case .refused = try await ask.send(url, home: home) else { Issue.record("The file was taken"); return }
        #expect(home.sent.isEmpty)
        #expect(FileManager.default.fileExists(atPath: url.path))
    }
}
