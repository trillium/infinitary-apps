import Foundation
import Testing
@testable import InfinitaryKit

/// The captain's words, "I would like the iPhone and desktop apps to not have to share the hats setting for Cursorless-
/// each maintains their own": this device starts from the computer's row once, so nothing changes as it updates, and
/// from then on a change on either leaves the other's as it is (docs/hats.md, "On the iPhone").
@MainActor @Suite struct PhoneOwnHatsTests {
    /// A first mate's computer that keeps a Cursorless row; the sample home answers every other read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        private let changes: [String]
        private var pushed = 0
        private(set) var row: [String: Any]
        private(set) var asked: [String] = []
        init(enabled: Bool, changes: [String] = [PhoneContract.hatsSettings]) {
            self.changes = changes
            socket = home.connect()
            row = ["enabled": enabled, "showOnStart": true, "sizeAdjustment": 10]
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            if frame["t"] as? String == "hello" {
                say(["t": "welcome", "epoch": "hats", "seq": 0, "catchUp": "reload", "access": "full",
                     "protocolVersion": PhoneContract.version, "changes": changes])
            } else if let channel = frame["channel"] as? String, channel.hasPrefix("inf:settings:hats") {
                asked.append(channel)
                if channel == "inf:settings:hats:set", let next = (frame["args"] as? [Any])?.first as? [String: Any] { row = next }
                say(["t": "result", "id": frame["id"] ?? 0, "ok": true, "value": row])
            } else { try await socket.send(message) }
        }
        /// The computer's own Settings turns its switch, which it pushes to every screen.
        func turn(_ enabled: Bool) {
            row["enabled"] = enabled
            push("inf:settings:hats", row)
        }
        /// A push the phone shows, after which it has heard every push before it.
        func mark(_ site: String) { push("inf:browser:private-sites", ["available": true, "sites": [site]]) }
        private func push(_ channel: String, _ payload: [String: Any]) {
            pushed += 1
            say(["t": "push", "seq": pushed, "channel": channel, "payload": payload])
        }
        private func say(_ frame: [String: Any]) {
            socket.deliver(String(decoding: (try? JSONSerialization.data(withJSONObject: frame)) ?? Data(), as: UTF8.self))
        }
        func receive() async throws -> URLSessionWebSocketTask.Message { try await socket.receive() }
        func sendPing(pongReceiveHandler: @escaping @Sendable (Error?) -> Void) { socket.sendPing(pongReceiveHandler: pongReceiveHandler) }
        func cancel(with closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) { socket.cancel(with: closeCode, reason: reason) }
        var closeCode: URLSessionWebSocketTask.CloseCode { .invalid }
    }

    private func session(_ computer: Computer, _ defaults: UserDefaults) -> ReadOnlySession {
        ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                        phone: nil, sampleHome: nil, dialer: { computer }, hatsKept: defaults)
    }

    private func wait(_ what: String, until holds: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(20)
        while !holds() {
            try #require(ContinuousClock.now < deadline, "\(what)")
            try await Task.sleep(for: .milliseconds(1))
        }
    }

    @Test func aChangeOnEitherLeavesTheOthersHatsAsTheyAre() async throws {
        let suite = "PhoneOwnHatsTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }

        // The hats the phone drew before it kept a row of its own, the computer's, are where it starts.
        let computer = Computer(enabled: true)
        let first = session(computer, defaults)
        #expect(first.hats == nil)
        first.start()
        try await wait("The phone never started from the computer's row") { first.hats != nil }
        #expect(first.hats?["enabled"].flag == true)
        #expect(first.hats?["sizeAdjustment"].numeric == 10)

        computer.turn(false)
        computer.mark("off-there")
        try await wait("The phone never heard the computer's change") { first.privateSites == ["off-there"] }
        #expect(first.hats?["enabled"].flag == true, "The computer's switch turned the phone's hats off")

        computer.turn(true)
        first.keepHats(PhoneHatsRow(json: try #require(first.hats)).with(["enabled"], .bool(false)).json)
        computer.mark("off-here")
        try await wait("The phone never heard the computer again") { first.privateSites == ["off-here"] }
        #expect(first.hats?["enabled"].flag == false)
        #expect(computer.row["enabled"] as? Bool == true, "The phone's switch turned the computer's hats off")
        #expect(computer.asked == ["inf:settings:hats:get"], "The phone asks for the computer's row once and never saves it")
        first.stop()

        // The next launch draws its own row before any computer answers, and asks the computer for none.
        let again = Computer(enabled: true)
        let next = session(again, defaults)
        #expect(next.hats == first.hats)
        next.start()
        defer { next.stop() }
        try await wait("The phone never came back in reach") { next.contact == "in-reach" }
        #expect(next.hats?["enabled"].flag == false)
        #expect(again.asked.isEmpty)
    }

    /// A computer that keeps no Cursorless row gives a phone with none of its own nothing to start from, and leaves the
    /// row of a phone that has one alone.
    @Test func aComputerWithNoRowTakesNoneFromThePhone() async throws {
        let suite = "PhoneOwnHatsTests-\(UUID().uuidString)"
        let defaults = try #require(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }

        for own in [nil, PhoneJSON.object(["enabled": .bool(true)])] {
            if let own { PhoneOwnHats.save(own, in: defaults) }
            let computer = Computer(enabled: true, changes: [])
            let phone = session(computer, defaults)
            phone.start()
            try await wait("The phone never came in reach") { phone.contact == "in-reach" }
            #expect(phone.hats == own)
            #expect(computer.asked.isEmpty)
            phone.stop()
        }
    }
}
