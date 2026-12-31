import Foundation
import JavaScriptCore

/// Cursorless hats' rules, run on the phone (docs/hats.md, "On the iPhone"). The script is the desktop window's own
/// allocator, hat mode keys and words, bundled by `scripts/generate-phone-hats.ts`: the phone hands it the lines it
/// read in frame and the keys pressed, and draws and does what it answers, so no rule or sentence is written a second
/// time in Swift. JavaScriptCore runs it with no page, no network and no timers.
@MainActor public final class PhoneHatsEngine {
    private let context: JSContext
    private let engine: JSValue

    /// Nil when the script does not load: the phone then draws no hats.
    public init?(script: String) {
        guard let context = JSContext() else { return nil }
        context.evaluateScript(script)
        guard context.exception == nil, let engine = context.objectForKeyedSubscript("PhoneHatsEngine"),
              !engine.isUndefined, !(engine.objectForKeyedSubscript("allocate")?.isUndefined ?? true) else { return nil }
        engine.objectForKeyedSubscript("language")?.call(withArguments: [PhoneWords.language])
        self.context = context
        self.engine = engine
    }

    /// The computer's row as it answered, or the defaults where it cannot be read, as every window reads it.
    public func row(_ raw: PhoneJSON?) -> PhoneHatsRow {
        let text = (try? String(data: JSONEncoder().encode(raw ?? .null), encoding: .utf8)) ?? "null"
        let read = (try? call("settings", text, as: PhoneJSON.self)) ?? .null
        return PhoneHatsRow(json: read)
    }

    /// Splits identifiers by the computer's Word separators row from the next allocation on; nil is VS Code's default.
    public func configure(_ separators: PhoneJSON?) {
        let text = (try? String(data: JSONEncoder().encode(separators ?? .null), encoding: .utf8)) ?? "null"
        _ = engine.objectForKeyedSubscript("configure")?.call(withArguments: [text])
        context.exception = nil
    }

    /// Hats over the lines in frame, near `at` first; a word keeps its hat from the last allocation.
    public func allocate(_ lines: [PhoneHatsLine], row: PhoneHatsRow, at: CGPoint) -> [PhoneHat] {
        struct Input: Encodable { let lines: [PhoneHatsLine]; let row: PhoneJSON; let at: Point }
        struct Point: Encodable { let x: Double; let y: Double }
        let input = Input(lines: lines, row: row.json, at: Point(x: at.x, y: at.y))
        return (try? call("allocate", input, as: [PhoneHat].self)) ?? []
    }

    /// Forgets every word's hat, as when Cursorless turns off or the computer changes.
    public func forget() {
        _ = engine.objectForKeyedSubscript("forget")?.call(withArguments: [])
        context.exception = nil
    }

    /// One press in hat mode.
    public func step(_ taking: PhoneHatTaking, press: PhoneHatPress, hats: [PhoneHat]) -> PhoneHatStep {
        struct Input: Encodable { let taking: PhoneHatTaking; let press: PhoneHatPress; let hats: [PhoneHat] }
        return (try? call("step", Input(taking: taking, press: press, hats: hats), as: PhoneHatStep.self)) ?? .ignore
    }

    /// A hat's drawn size and how far above its word it sits, in points, for words this tall.
    public func measure(fontSize: Double, row: PhoneHatsRow) -> (size: Double, lift: Double) {
        struct Input: Encodable { let fontPx: Double; let row: PhoneJSON }
        struct Output: Decodable { let size: Double; let lift: Double }
        let out = try? call("measure", Input(fontPx: fontSize, row: row.json), as: Output.self)
        return (out?.size ?? 0, out?.lift ?? 0)
    }

    /// Hat mode's status line and the legend of colours and shapes that are on.
    public func status(_ action: String, row: PhoneHatsRow) -> PhoneHatStatus {
        struct Input: Encodable { let action: String; let row: PhoneJSON }
        return (try? call("status", Input(action: action, row: row.json), as: PhoneHatStatus.self))
            ?? PhoneHatStatus(line: "", legend: [])
    }

    /// The words for what a hat could not do, by the desktop's name for it.
    public func notice(_ name: PhoneHatNotice) -> String {
        let answer = engine.objectForKeyedSubscript("notice")?.call(withArguments: [name.rawValue])
        context.exception = nil
        return answer?.toString() ?? ""
    }

    private func call<Input: Encodable, Output: Decodable>(_ name: String, _ input: Input, as: Output.Type) throws -> Output {
        let text = try String(data: JSONEncoder().encode(input), encoding: .utf8) ?? "null"
        return try call(name, text, as: Output.self)
    }

    private func call<Output: Decodable>(_ name: String, _ text: String, as: Output.Type) throws -> Output {
        context.exception = nil
        guard let answer = engine.objectForKeyedSubscript(name)?.call(withArguments: [text]), context.exception == nil,
              answer.isString, let json = answer.toString() else {
            context.exception = nil
            throw PhoneError.invalidReply
        }
        return try JSONDecoder().decode(Output.self, from: Data(json.utf8))
    }
}

/// The computer's Cursorless row as the script read it: the switch and Show hats at start, and the whole row, which
/// the phone hands back to the script and to the computer as it came.
public struct PhoneHatsRow: Sendable, Equatable {
    public let json: PhoneJSON
    public var enabled: Bool { json["enabled"].flag }
    public var showOnStart: Bool { json["showOnStart"].flag }

    public init(json: PhoneJSON) { self.json = json }

    /// The row with one field changed, as a Settings row saves it.
    public func with(_ path: [String], _ value: PhoneJSON) -> PhoneHatsRow {
        PhoneHatsRow(json: Self.set(json, path[...], value))
    }

    private static func set(_ json: PhoneJSON, _ path: ArraySlice<String>, _ value: PhoneJSON) -> PhoneJSON {
        guard let key = path.first, case .object(var fields) = json else { return path.isEmpty ? value : json }
        fields[key] = path.count == 1 ? value : set(fields[key] ?? .null, path.dropFirst(), value)
        return .object(fields)
    }
}

/// One line of words read in frame, in window points.
public struct PhoneHatsLine: Codable, Sendable, Equatable {
    public let text: String
    public let left: Double
    public let top: Double
    public init(text: String, left: Double, top: Double) {
        self.text = text
        self.left = left
        self.top = top
    }
}

/// A hat the script placed: the word's and the hat's characters in its line, as UTF-16 offsets, and how it is named.
public struct PhoneHat: Codable, Sendable, Equatable {
    public let line: Int
    public let start: Int
    public let end: Int
    public let at: Int
    public let style: String
    public let color: String
    public let shape: String
    public let grapheme: String
    public let word: String
    /// What hat mode types to name it: ⇧ with the colour's and the shape's letters, then the character.
    public let keys: String
}

public struct PhoneHatTaking: Codable, Sendable, Equatable {
    public var action: String
    public var typed: String
    public init(action: String = "take", typed: String = "") {
        self.action = action
        self.typed = typed
    }
}

/// A press as the window's keyboard names it, which hat mode reads on every screen.
public struct PhoneHatPress: Codable, Sendable, Equatable {
    public let key: String
    public let code: String
    public let meta: Bool
    public let ctrl: Bool
    public let alt: Bool
    public let shift: Bool
    public init(key: String, code: String, meta: Bool = false, ctrl: Bool = false, alt: Bool = false, shift: Bool = false) {
        self.key = key
        self.code = code
        self.meta = meta
        self.ctrl = ctrl
        self.alt = alt
        self.shift = shift
    }
}

/// What one press did in hat mode.
public enum PhoneHatStep: Decodable, Sendable, Equatable {
    case leave, ignore
    case wait(PhoneHatTaking)
    case none(PhoneHatTaking, notice: String)
    case hat(index: Int, action: String, writes: Bool)

    private enum Keys: String, CodingKey { case kind, taking, notice, index, action, writes }

    public init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: Keys.self)
        switch try fields.decode(String.self, forKey: .kind) {
        case "leave": self = .leave
        case "wait": self = .wait(try fields.decode(PhoneHatTaking.self, forKey: .taking))
        case "none": self = .none(try fields.decode(PhoneHatTaking.self, forKey: .taking),
                                  notice: try fields.decode(String.self, forKey: .notice))
        case "hat": self = .hat(index: try fields.decode(Int.self, forKey: .index),
                                action: try fields.decode(String.self, forKey: .action),
                                writes: try fields.decode(Bool.self, forKey: .writes))
        default: self = .ignore
        }
    }
}

public struct PhoneHatStatus: Decodable, Sendable, Equatable {
    public struct Item: Decodable, Sendable, Equatable {
        public let keys: String
        public let word: String
    }
    public let line: String
    public let legend: [Item]
}

/// What a hat could not do, by the desktop's own names for it.
public enum PhoneHatNotice: String, Sendable {
    case notEditable, wordMoved, noTextBox, nothingToFollow, copyFailed, hidden, off, onlyLit
}
