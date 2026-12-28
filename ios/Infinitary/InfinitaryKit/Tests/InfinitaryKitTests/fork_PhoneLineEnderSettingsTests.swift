import Foundation
import Testing
@testable import InfinitaryKit

/// FORK-1505, the phone follows the paired computer's line enders: a computer that lists `line-enders-settings` answers
/// the read and its push updates the switch and words; one that does not list it leaves them nil, so the boxes stay as they are.
@MainActor @Suite struct PhoneLineEnderSettingsTests {
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        private let changes: [String]
        nonisolated(unsafe) var words = ["bravely", "lap"]
        private let lock = NSLock()
        private var greetings = 0, questions = 0
        var greeted: Bool { lock.withLock { greetings > 0 } }
        var askedOfLineEnders: Bool { lock.withLock { questions > 0 } }
        init(changes: [String]) { self.changes = changes; socket = home.connect() }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            if frame["t"] as? String == "hello" {
                lock.withLock { greetings += 1 }
                say(["t": "welcome", "epoch": "enders", "seq": 0, "catchUp": "reload", "access": "full",
                     "protocolVersion": PhoneContract.version, "changes": changes])
            } else if frame["channel"] as? String == PhoneRequest.lineEnders.rawValue {
                lock.withLock { questions += 1 }
                say(["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": ["enabled": true, "words": words]])
            } else { try await socket.send(message) }
        }
        func say(_ frame: [String: Any]) {
            socket.deliver(String(decoding: (try? JSONSerialization.data(withJSONObject: frame)) ?? Data(), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func session(_ computer: Computer) -> ReadOnlySession {
        ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                        phone: nil, sampleHome: nil, dialer: { computer })
    }

    @Test func aComputerThatListsTheChangeAnswersTheReadAndItsPushUpdatesTheWords() async throws {
        let computer = Computer(changes: [PhoneContract.lineEndersSettings])
        let session = session(computer)
        session.start()
        defer { session.stop() }
        let first = PhoneLineEnderSettings(enabled: true, words: ["bravely", "lap"])
        var deadline = ContinuousClock.now + .seconds(20)
        while session.lineEnders != first {
            try #require(ContinuousClock.now < deadline, "The phone never read the line enders")
            try await Task.sleep(for: .milliseconds(1))
        }
        // The push only says the setting changed; the phone reads again, so the new answer is what it shows.
        computer.words = ["gravely"]
        computer.say(["t": "push", "seq": 1, "channel": "inf:settings:line-enders", "payload": [:]])
        let changed = PhoneLineEnderSettings(enabled: true, words: ["gravely"])
        deadline = ContinuousClock.now + .seconds(20)
        while session.lineEnders != changed {
            try #require(ContinuousClock.now < deadline, "The push left the words at \(String(describing: session.lineEnders))")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    @Test func aComputerThatDoesNotListTheChangeLeavesTheBoxesAsTheyAre() async throws {
        let computer = Computer(changes: [])
        let session = session(computer)
        session.start()
        defer { session.stop() }
        let deadline = ContinuousClock.now + .seconds(20)
        while !computer.greeted || session.contact != "in-reach" {
            try #require(ContinuousClock.now < deadline, "The phone never reached the computer")
            try await Task.sleep(for: .milliseconds(1))
        }
        // Answers come in order, so a read of the sample's photo answered means any read of line enders has been sent too.
        _ = try await session.ask(.thread, [.string("sample-photo")])
        #expect(!computer.askedOfLineEnders, "The phone asked a computer that does not list the change")
        #expect(session.lineEnders == nil)
    }
}
