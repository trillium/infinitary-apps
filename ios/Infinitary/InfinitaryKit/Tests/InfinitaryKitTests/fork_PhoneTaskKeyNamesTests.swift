import Foundation
import InfinitaryKit
import Testing

/// The captain's ask to tell a card's project from its header with some 200 projects: the phone draws each task key
/// with its project's name exactly as the computer's window does. Each reading is a board and the computer's own name
/// parts, drawn keys and keys drawn inside words for it (`projectNameParts`, `displayTaskKey`, `drawTaskKeysIn`, written
/// by scripts/generate-phone-scene.ts).
@Suite struct PhoneTaskKeyNamesTests {
    private struct Reading: Decodable {
        let projects: [PhoneBoard.Project]
        let parts: [String: String]
        let drawn: [Drawn]
        let drawnIn: [DrawnIn]
    }
    private struct Drawn: Decodable {
        let key: String
        let drawn: String
    }
    private struct DrawnIn: Decodable {
        let text: String
        let drawn: String
    }

    private func readings() throws -> [Reading] {
        let url = try #require(Bundle.module.url(forResource: "PhoneTaskKeyNames.generated", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode([Reading].self, from: Data(contentsOf: url))
    }

    @Test func namesEachProjectAsTheComputerDoes() throws {
        let readings = try readings()
        #expect(readings.count == 3)
        for reading in readings {
            #expect(PhoneTaskKeyNames.parts(of: reading.projects) == reading.parts, "\(reading.projects.map(\.name))")
        }
    }

    @Test func drawsEachKeyAsTheComputerDoes() throws {
        for reading in try readings() {
            let parts = PhoneTaskKeyNames.parts(of: reading.projects)
            for key in reading.drawn {
                #expect(PhoneTaskKeyNames.drawn(key.key, parts: parts) == key.drawn, "\(key.key)")
            }
        }
    }

    /// The record's Waiting on banner names each task as its Waits on line does, as the computer's record does.
    @Test func drawsKeysInWordsAsTheComputerDoes() throws {
        for reading in try readings() {
            let parts = PhoneTaskKeyNames.parts(of: reading.projects)
            for text in reading.drawnIn {
                #expect(PhoneTaskKeyNames.drawn(in: text.text, parts: parts) == text.drawn, "\(text.text)")
            }
        }
    }

    /// The captain's choice for a long project name the card bar cuts: the card's head names the key's project in full,
    /// its name with the ends trimmed, and names nothing for a key of no project or a project with a blank name.
    @Test func namesAKeysProjectInFull() throws {
        let readings = try readings()
        let first = PhoneTaskKeyNames.Projects(readings[0].projects)
        #expect(first.name(ofKey: "FIS-14") == "firstmate-share")
        #expect(first.name(ofKey: "TIDE-120") == "Tide   tables")
        #expect(first.name(ofKey: "ZZZ-3") == nil)
        #expect(first.name(ofKey: "FIS") == nil)
        let second = PhoneTaskKeyNames.Projects(readings[1].projects)
        #expect(second.name(ofKey: "TID2-9") == "tide CLOCK")
        #expect(second.name(ofKey: "BUOY-1") == nil)
        #expect(second.name(ofKey: "MOOR-5") == nil)
        #expect(PhoneTaskKeyNames.Projects(readings[2].projects).name(ofKey: "WTCH-2") == "Night\twatch")
    }

    /// The fork's rule for an asked feature: on until a person turns it off, as the computer's own switch ships.
    @Test func isOnUntilTurnedOff() throws {
        let suite = "PhoneTaskKeyNamesTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        #expect(PhoneTaskKeyNames.saved(in: defaults))
        PhoneTaskKeyNames.save(false, in: defaults)
        #expect(!PhoneTaskKeyNames.saved(in: defaults))
        PhoneTaskKeyNames.save(true, in: defaults)
        #expect(PhoneTaskKeyNames.saved(in: defaults))
    }
}
