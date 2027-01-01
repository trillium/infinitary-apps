import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's "This needs to FIS-20 be a direct link to the card/task automatically so I can just navigate to it": a
/// key a message names links when the board lists its task or the computer keeps it, a finished one's included.
@MainActor @Suite struct PhoneMessageLinksTests {
    /// The sample home, whose board lists GDN-1 to GDN-4, joined to a computer that also keeps `finished`, a task its
    /// board does not list. `asked` holds the keys of each read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        static let finished = "FIS-5"
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        private(set) var asked: [[String]] = []
        /// Whether a read by key ends the connection unanswered.
        private let leaves: Bool
        init(leaves: Bool = false) { self.leaves = leaves; socket = home.connect() }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
                  frame["channel"] as? String == PhoneRequest.taskKeys.rawValue else { return try await socket.send(message) }
            let keys = (frame["args"] as? [[String]])?.first ?? []
            asked.append(keys)
            if leaves { socket.cancel(with: .goingAway, reason: nil); return }
            let row: [String: Any] = ["id": "share", "key": Self.finished, "projectId": "p-share", "kind": "work", "title": "Share to Infinitary",
                                      "status": "done", "createdAt": 1_798_000_000_000, "blockedBy": [String](),
                                      "flags": ["blocked": false, "held": false, "needsYou": false]]
            let answer: [String: Any] = ["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": keys.contains(Self.finished) ? [row] : []]
            socket.deliver(String(decoding: try JSONSerialization.data(withJSONObject: answer), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    /// The computers the phone dials, in order; the last answers every later dial.
    final class Dials: @unchecked Sendable {
        private var left: [Computer]
        private let lock = NSLock()
        init(_ computers: [Computer]) { left = computers }
        func next() -> Computer { lock.withLock { left.count > 1 ? left.removeFirst() : left[0] } }
    }

    private func reached(_ computers: Computer...) async throws -> ReadOnlySession {
        let dials = Dials(computers)
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { dials.next() })
        session.start()
        let deadline = ContinuousClock.now + .seconds(20)
        while session.board == nil {
            try #require(ContinuousClock.now < deadline, "The phone never read the board")
            try await Task.sleep(for: .milliseconds(1))
        }
        return session
    }

    private let words = "I started GDN-3. FIS-5 already existed, and F13-572 names no task."

    @Test func aFinishedTasksKeyLinksOnceTheComputerAnswersIt() async throws {
        let computer = Computer(), session = try await reached(computer)
        defer { session.stop() }
        let written = PhoneLinkedWords.taskKeys(in: words)
        #expect(session.linkedTaskKeys(written) == ["GDN-3"])
        await session.nameTasks(session.unlistedTaskKeys(written))
        #expect(computer.asked == [["FIS-5", "F13-572"]], "A key the board lists is not asked about")
        #expect(PhoneLinkedWords.parts(words, keys: session.linkedTaskKeys(written)) == [
            .text("I started "), .key("GDN-3"), .text(". "), .key("FIS-5"), .text(" already existed, and F13-572 names no task."),
        ])
        #expect(session.namedTasks["FIS-5"]?.title == "Share to Infinitary", "The record opens from the row the computer answered")
    }

    /// Messages as the computer splits them where they write a task by its project's name (scripts/fork_generate-phone-links.ts).
    private struct NamedReadings: Decodable {
        struct Project: Decodable { let key: String, name: String }
        struct Piece: Decodable { let text: String?, key: String?, written: String? }
        struct Message: Decodable { let text: String, named: [String], parts: [Piece] }
        let projects: [Project], kept: [String], messages: [Message]
    }

    @Test func splitsProjectNamesAsTheComputerDoes() throws {
        let url = try #require(Bundle.module.url(forResource: "fork_PhoneProjectNames.generated", withExtension: "json", subdirectory: "Fixtures"))
        let readings = try JSONDecoder().decode(NamedReadings.self, from: Data(contentsOf: url))
        let names = PhoneProjectNames(readings.projects.map { (key: $0.key, name: $0.name) })
        #expect(readings.messages.contains { $0.parts.contains { $0.written == "interceptor-4" } })
        for message in readings.messages {
            #expect(PhoneLinkedWords.taskKeys(in: message.text, names: names) == message.named, "\(message.text)")
            #expect(PhoneLinkedWords.parts(message.text, keys: Set(readings.kept), names: names) == message.parts.map { piece in
                piece.key.map { .key($0, written: piece.written) } ?? .text(piece.text ?? "")
            }, "\(message.text)")
        }
    }

    /// The computer's window links a task written by its project's name, as the first mate writes tasks to the captain, so
    /// the phone does too: the sample's project is Garden club, whose key is GDN.
    @Test func aTaskWrittenByItsProjectsNameLinksToTheSameTask() async throws {
        let computer = Computer(), session = try await reached(computer)
        defer { session.stop() }
        let words = "garden-club-3 is started and garden-club-99 names no task."
        let names = session.projectNames(for: words), written = PhoneLinkedWords.taskKeys(in: words, names: names)
        await session.nameTasks(session.unlistedTaskKeys(written))
        #expect(computer.asked == [["GDN-99"]], "The computer is asked by the stored key")
        #expect(PhoneLinkedWords.parts(words, keys: session.linkedTaskKeys(written), names: names) == [
            .key("GDN-3", written: "garden-club-3"), .text(" is started and garden-club-99 names no task."),
        ])
        #expect(session.projectNames(for: "Garden club is quiet.") == .none, "Words with no number read no project")
    }

    @Test func aLineOnScreenAsksAgainOnceTheComputerIsBack() async throws {
        let first = Computer(leaves: true), second = Computer()
        let session = try await reached(first, second)
        let line = Task { await session.follow { await session.nameTasks(["FIS-5"]) } }
        defer { line.cancel(); session.stop() }
        let deadline = ContinuousClock.now + .seconds(40)
        while session.namedTasks["FIS-5"] == nil {
            try #require(ContinuousClock.now < deadline, "The key stayed words once the computer was back")
            session.start()
            try await Task.sleep(for: .milliseconds(20))
        }
        #expect(first.asked == [["FIS-5"]])
        #expect(second.asked == [["FIS-5"]])
    }
}
