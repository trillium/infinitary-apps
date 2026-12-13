import Foundation
@testable import InfinitaryKit
import PhoneTestIdentity
import Testing

/// INF-7045's plan, part 2 (the captain's pick "Card bodies and the card's thread replies"): the phone links a thread
/// reply's addresses exactly where the computer does. Each reading is a reply and the computer's own split of it
/// (`splitCardBodyUrls`, written by scripts/generate-phone-scene.ts).
struct PhoneLinkedWordsTests {
    private struct Reading: Decodable {
        let text: String
        let parts: [Piece]
    }
    private struct Piece: Decodable {
        let type: String
        let value: String
    }

    private func readings() throws -> [Reading] {
        let url = try #require(Bundle.module.url(forResource: "PhoneLinkedWords.generated", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode([Reading].self, from: Data(contentsOf: url))
    }

    @Test func splitsEachReplyAsTheComputerDoes() throws {
        let readings = try readings()
        #expect(!readings.isEmpty)
        for reading in readings {
            let expected = reading.parts.map { $0.type == "url" ? PhoneLinkedWords.Part.address($0.value) : .text($0.value) }
            #expect(PhoneLinkedWords.parts(reading.text) == expected, "\(reading.text)")
        }
    }

    private struct CardReading: Decodable {
        let text: String
        let ids: [String]
        let kept: [String]
        let keys: [String]
        let parts: [Piece]
    }

    /// The captain's ask: a card id the computer keeps becomes a link on the phone, split where the computer splits it
    /// (`cardIdParts`, written by scripts/generate-phone-scene.ts); ids no card has, such as card-in-front, stay words.
    @Test func linksOnlyTheCardIdsTheComputerKeepsAsTheComputerSplitsThem() throws {
        let url = try #require(Bundle.module.url(forResource: "PhoneCardIds.generated", withExtension: "json", subdirectory: "Fixtures"))
        let readings = try JSONDecoder().decode([CardReading].self, from: Data(contentsOf: url))
        #expect(readings.contains { !$0.kept.isEmpty } && readings.contains { $0.ids.count > $0.kept.count })
        #expect(readings.contains { $0.parts.contains { $0.type == "key" } })
        for reading in readings {
            #expect(PhoneLinkedWords.cardIds(in: reading.text) == reading.ids, "\(reading.text)")
            let expected = reading.parts.map { piece -> PhoneLinkedWords.Part in
                switch piece.type {
                case "url": .address(piece.value)
                case "card": .card(piece.value)
                case "key": .key(piece.value)
                default: .text(piece.value)
                }
            }
            #expect(PhoneLinkedWords.parts(reading.text, cards: Set(reading.kept), keys: Set(reading.keys)) == expected, "\(reading.text)")
        }
    }

    /// A session that has heard no welcome lists no change and names nothing, whatever it is asked. This shows the
    /// session's starting state, not the guard in `nameCards`: the journey covers a computer that lists the change.
    @Test @MainActor func aComputerWithoutTheChangeNamesNoCard() async throws {
        let mac = JoinedMac(addresses: ["192.168.1.24:47321"], pin: "b8f1c3e0a9d24f7e8c6b5a4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b7c6d5e4f",
                            deviceID: "6F1D2C3B-4A59-4E8F-9B7A-1C2D3E4F5A6B", name: "Studio Mac")
        let session = ReadOnlySession(mac: mac, phone: try ScratchPhone.identity())
        #expect(!session.homeNamesCards)
        await session.nameCards(["card-fm-165-fe1b84"])
        #expect(session.namedCards.isEmpty)
    }

    /// Return on an iPad lists what a line links: a kept id written twice and one https address give two items, the
    /// id then the address, so the chooser never shows the same link twice.
    @Test func offersEachLinkOnceInTheOrderTheLineWritesThem() {
        let line = "See card-fm-165-fe1b84, then https://www.charts.noaa.gov/ChartCatalog/ and card-fm-165-fe1b84 again."
        #expect(PhoneLinkedWords.targets(line, cards: ["card-fm-165-fe1b84"])
            == [.card("card-fm-165-fe1b84"), .address("https://www.charts.noaa.gov/ChartCatalog/")])
        #expect(PhoneLinkedWords.targets(line, cards: []) == [.address("https://www.charts.noaa.gov/ChartCatalog/")])
    }
}
