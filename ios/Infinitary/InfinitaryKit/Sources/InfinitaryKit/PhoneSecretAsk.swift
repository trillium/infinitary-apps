import Foundation

/// INF-4239 piece 4: Infinitary's own ask to keep a secret, typed on the phone (docs/secrets.md, "Asking to keep a
/// secret"; docs/ios.md, "Asking to keep a secret"). A host card's Save secret button carries the secrets it asks
/// for as its host effect's argument, as on the Mac (`secretKeepFields`); the phone draws one masked field each and
/// sends what was typed with that button's one-time pass in its own request, never as a card choice, so a value
/// never reaches a card answer, its thread or the task record.
public struct PhoneSecretAsk: Equatable, Sendable {
    public struct Field: Equatable, Sendable, Identifiable {
        public let id: String
        public let name: String
        public let place: String?
        /// The version of the saved secret this field replaces, which its label names.
        public let replaces: Int?

        /// What the key must be allowed to do, when the asker said.
        public let scope: String?
        /// It arrives as a whole file, with the file name pattern the asker gave, if any.
        public let file: FileMark?
        /// A chosen file filled it, by that file's name; the value is on the computer alone.
        public let filled: String?

        public enum FileMark: Equatable, Sendable {
            case any
            case named(String)
        }

        public init(id: String, name: String, place: String?, replaces: Int? = nil, scope: String? = nil,
                    file: FileMark? = nil, filled: String? = nil) {
            self.id = id
            self.name = name
            self.place = place
            self.replaces = replaces
            self.scope = scope
            self.file = file
            self.filled = filled
        }

        /// What a typed value is held under. Ids only count up and a card's id can be asked again, so the name and
        /// place keep a value from showing under another secret.
        public var held: String { [id, name, place ?? ""].joined(separator: "\u{1f}") }

        /// The line under its name saying what the key needs and whether it arrives as a file, as the Mac draws it.
        public var needs: String {
            var needs: [String] = []
            if let scope { needs.append(PhoneMessages.secretsAskScope(scope: scope)) }
            switch file {
            case .any: needs.append(PhoneMessages.secretsAskFileAny())
            case .named(let pattern): needs.append(PhoneMessages.secretsAskFilePattern(pattern: pattern))
            case nil: break
            }
            return needs.joined(separator: " · ")
        }

        /// What its label says beside the name, once: the place it is saved under and the version it replaces.
        public var details: [String] {
            var details: [String] = []
            if let place, !place.isEmpty { details.append(PhoneMessages.phoneSecretsAskPlace(place: place)) }
            if let replaces {
                details.append(PhoneMessages.phoneSecretsAskReplaces(
                    version: PhoneFormats.whole(replaces, locale: PhoneFormats.locale)))
            }
            return details
        }
    }

    /// The Save secret button's id, its one-time pass.
    public let pass: String
    public let fields: [Field]
    /// The computer takes a file for this ask (`secrets-ask-file`), so the card offers Choose file.
    public let takesFile: Bool

    /// The ask a card carries, or nil: only an Infinitary card whose button names the secrets as the Mac reads them.
    public static func of(_ card: PhoneCard) -> PhoneSecretAsk? {
        guard card.author == "host" else { return nil }
        for action in card.actions where isKeep(action) {
            guard let pass = action["id"].text, let arg = action["effect"]["arg"].text,
                  let data = arg.data(using: .utf8), let offer = try? JSONDecoder().decode(PhoneJSON.self, from: data)
            else { return nil }
            let fields = offer["fields"].list.compactMap { field -> Field? in
                guard let id = field["id"].text, let name = field["name"].text else { return nil }
                let file: Field.FileMark? = field["file"].text.map { .named($0) } ?? (field["file"].flag ? .any : nil)
                return Field(id: id, name: name, place: field["place"].text,
                             replaces: field["replaces"]["version"].numeric.map { Int($0) },
                             scope: field["scope"].text, file: file, filled: field["filled"].text)
            }
            return fields.isEmpty ? nil : PhoneSecretAsk(pass: pass, fields: fields, takesFile: offer["drop"].flag)
        }
        return nil
    }

    /// The typed values this ask still takes: none for a field it no longer has or a file filled.
    public func stillTyped(_ typed: [String: String]) -> [String: String] {
        let asked = Set(fields.filter { $0.filled == nil }.map(\.held))
        return typed.filter { asked.contains($0.key) }
    }

    /// The typed values by field id, as `keep` takes them.
    public func values(_ typed: [String: String]) -> [String: String] {
        Dictionary(fields.map { ($0.id, typed[$0.held] ?? "") }, uniquingKeysWith: { first, _ in first })
    }

    /// Whether this button is an ask's Save secret, whose click sends the typed values, never a card choice.
    public static func isKeep(_ action: PhoneJSON) -> Bool {
        action["effect"]["kind"].text == "host" && action["effect"]["op"].text == "secrets-keep"
    }

    /// The result of one Keep, in the words the phone shows.
    public enum Outcome: Equatable {
        case kept, refused(String)
    }

    /// Sends one value per field with the pass. The home keeps each value straight in Secrets and zero-fills its copy;
    /// a Keep it cannot finish leaves the card up and says why. Nothing here keeps a value after the call.
    @MainActor public func keep(_ values: [String: String], home: some SecretsKeeping) async throws -> Outcome {
        // A field a file filled sends nothing, so the computer keeps the file's value and not one typed before it.
        let sent: [[String: String]] = fields.map { ["field": $0.id, "value": $0.filled == nil ? values[$0.id] ?? "" : ""] }
        let answer = try await home.request(.secretKeep, args: [["pass": pass, "values": sent]], as: PhoneSecretKept.self)
        return answer.kept ? .kept : .refused(answer.words ?? PhoneMessages.phoneSecretsRefusedUnknown(computer: home.computerName))
    }
}

/// The home's answer to a Keep (`inf:secrets:keep`): kept, or the words saying why not.
struct PhoneSecretKept: Decodable, Sendable { let kept: Bool; let words: String? }

/// What the phone's Keep asks of the home: the session to the joined computer. Tests give a stand-in home.
@MainActor public protocol SecretsKeeping: AnyObject {
    /// The computer's own name, which an answer with no words of its own names.
    var computerName: String { get }
    func request<T: Decodable & Sendable>(_ channel: PhoneRequest, args: [Any], as: T.Type) async throws -> T
}

extension ReadOnlySession: SecretsKeeping {
    public var computerName: String { mac.name }
}
