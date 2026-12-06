import Foundation
import InfinitaryKit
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
        let parts: [Piece]
    }

    /// The captain's ask: a card id the computer keeps becomes a link on the phone, split where the computer splits it
    /// (`cardIdParts`, written by scripts/generate-phone-scene.ts); ids no card has, such as card-in-front, stay words.
    @Test func linksOnlyTheCardIdsTheComputerKeepsAsTheComputerSplitsThem() throws {
        let url = try #require(Bundle.module.url(forResource: "PhoneCardIds.generated", withExtension: "json", subdirectory: "Fixtures"))
        let readings = try JSONDecoder().decode([CardReading].self, from: Data(contentsOf: url))
        #expect(readings.contains { !$0.kept.isEmpty } && readings.contains { $0.ids.count > $0.kept.count })
        for reading in readings {
            #expect(PhoneLinkedWords.cardIds(in: reading.text) == reading.ids, "\(reading.text)")
            let expected = reading.parts.map { piece -> PhoneLinkedWords.Part in
                switch piece.type {
                case "url": .address(piece.value)
                case "card": .card(piece.value)
                default: .text(piece.value)
                }
            }
            #expect(PhoneLinkedWords.parts(reading.text, cards: Set(reading.kept)) == expected, "\(reading.text)")
        }
    }
}
