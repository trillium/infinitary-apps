import Foundation
import Testing
@testable import InfinitaryKit

/// FORK-1661, the captain's "I want to be locked out of infintary until i confrin i ahve done my 3 minute money
/// visualization every day" (docs/daily-lock.md): the phone reads the lock before it shows anything, its one button
/// opens it, a refusal covers it again, and a confirmation made elsewhere opens it too.
@MainActor @Suite struct PhoneDailyLockTests {
    /// A locked first mate's computer; the sample home answers every other read.
    final class Computer: PhoneSocket, @unchecked Sendable {
        private let home = PhoneSampleHome(), socket: PhoneSampleSocket
        /// Whether the next confirmation is refused.
        var refuses = false
        init() { socket = home.connect() }

        static func state(locked: Bool) -> [String: Any] {
            ["on": true, "locked": locked, "confirmed": !locked, "day": "2026-12-24", "nextChangeAt": 4_000_000_000_000]
        }

        func send(_ message: URLSessionWebSocketTask.Message) async throws {
            guard case .string(let text) = message,
                  let frame = try JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
            let channel = frame["channel"] as? String, id = frame["id"] ?? 0
            if frame["t"] as? String == "hello" {
                say(["t": "welcome", "epoch": "lock", "seq": 0, "catchUp": "reload", "access": "full",
                     "protocolVersion": PhoneContract.version, "changes": [PhoneContract.dailyLock]])
            } else if channel == PhoneRequest.dailyLock.rawValue {
                say(["t": "result", "id": id, "ok": true, "value": Self.state(locked: true)])
            } else if channel == PhoneRequest.dailyLockConfirm.rawValue {
                if refuses { say(["t": "result", "id": id, "ok": false, "error": ["message": "Could not save today."]]) }
                else { say(["t": "result", "id": id, "ok": true, "value": Self.state(locked: false)]) }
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

    private func reached(_ computer: Computer) async throws -> ReadOnlySession {
        let session = ReadOnlySession(mac: JoinedMac(addresses: [], pin: String(repeating: "a", count: 43), deviceID: "phone-1", name: "Studio"),
                                      phone: nil, sampleHome: nil, dialer: { computer })
        session.start()
        let deadline = ContinuousClock.now + .seconds(20)
        while session.contact != "in-reach" {
            try #require(ContinuousClock.now < deadline, "The phone never reached the computer")
            try await Task.sleep(for: .milliseconds(1))
        }
        return session
    }

    @Test func theLockIsReadByTheTimeThePhoneIsInReachAndAPressOpensIt() async throws {
        let session = try await reached(Computer())
        defer { session.stop() }
        #expect(session.dailyLock?.locked == true)
        await session.confirmDailyLock()
        #expect(session.dailyLock?.locked == false)
        #expect(session.dailyLockRefusal == nil)
    }

    @Test func aRefusedPressCoversThePhoneAgainWithTheComputersWords() async throws {
        let computer = Computer()
        computer.refuses = true
        let session = try await reached(computer)
        defer { session.stop() }
        await session.confirmDailyLock()
        #expect(session.dailyLock?.locked == true)
        #expect(session.dailyLockRefusal == "Could not save today.")
    }

    @Test func aConfirmationMadeElsewhereOpensThePhone() async throws {
        let computer = Computer()
        let session = try await reached(computer)
        defer { session.stop() }
        computer.say(["t": "push", "seq": 1, "channel": "inf:daily-lock:changed", "payload": Computer.state(locked: false)])
        let deadline = ContinuousClock.now + .seconds(20)
        while session.dailyLock?.locked != false {
            try #require(ContinuousClock.now < deadline, "The phone stayed locked")
            try await Task.sleep(for: .milliseconds(1))
        }
    }
}
