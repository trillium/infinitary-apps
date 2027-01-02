import Foundation
import Observation

/// Fork: every setting of the first mate's computer, as the rows the computer serves for Settings → All settings
/// (docs/helper/fork_whole-settings.md). The computer names each row, its fields and their choices, and the settings
/// it leaves out with the reason; the phone draws them and sends one row's fields back. No row holds a kept secret.

/// A field's value as the computer keeps it and as a change sends it.
public enum PhoneWholeValue: Decodable, Sendable, Equatable {
    case bool(Bool), number(Double), text(String), lines([String])

    public init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let on = try? value.decode(Bool.self) { self = .bool(on) }
        else if let number = try? value.decode(Double.self) { self = .number(number) }
        else if let words = try? value.decode(String.self) { self = .text(words) }
        else { self = .lines(try value.decode([String].self)) }
    }

    /// The value as a request's JSON holds it; a whole number goes as an integer, as the computer's own controls send it.
    public var sent: Any {
        switch self {
        case .bool(let on): on
        case .number(let number): number.rounded() == number && abs(number) < 1e15 ? Int(number) as Any : number
        case .text(let words): words
        case .lines(let lines): lines
        }
    }
}

public struct PhoneWholeField: Decodable, Sendable, Equatable, Identifiable {
    public enum Kind: String, Sendable { case toggle = "switch", pick, number, text, lines }
    public struct Option: Decodable, Sendable, Equatable, Identifiable {
        public let id: String
        public let word: String
    }

    /// Where the field sits in the setting's value, which the change names it by.
    public let name: String
    public let title: String
    public let kind: Kind
    public let required: Bool
    /// The word for no value, where the setting takes none as a choice of its own.
    public let none: String?
    public let options: [Option]
    public let min: Double?
    public let max: Double?
    public let whole: Bool
    /// A switch whose turning on is an agreement the computer shows: the phone turns it off only.
    public let offOnly: Bool
    /// What the computer keeps now; nil where it keeps none, or where `known` is false.
    public let value: PhoneWholeValue?
    /// False where the computer cannot tell the value, such as a switch of whichever account is chosen: the field
    /// then shows no choice made, never off or none.
    public let known: Bool
    public var id: String { name }
    /// A choice whose list on the computer holds nothing, where none is no choice either: there is nothing to open.
    public var nothingToChoose: Bool { kind == .pick && options.isEmpty && none == nil }

    private enum Keys: String, CodingKey { case name, title, kind, required, none, options, min, max, whole, offOnly, value }

    public init(from decoder: Decoder) throws {
        let row = try decoder.container(keyedBy: Keys.self)
        name = try row.decode(String.self, forKey: .name)
        title = try row.decode(String.self, forKey: .title)
        // A kind a newer computer adds is typed as words, which every setting's own check still reads.
        kind = Kind(rawValue: try row.decode(String.self, forKey: .kind)) ?? .text
        required = try row.decode(Bool.self, forKey: .required)
        none = try row.decodeIfPresent(String.self, forKey: .none)
        options = try row.decodeIfPresent([Option].self, forKey: .options) ?? []
        min = try row.decodeIfPresent(Double.self, forKey: .min)
        max = try row.decodeIfPresent(Double.self, forKey: .max)
        whole = try row.decodeIfPresent(Bool.self, forKey: .whole) ?? false
        offOnly = try row.decodeIfPresent(Bool.self, forKey: .offOnly) ?? false
        value = try row.decodeIfPresent(PhoneWholeValue.self, forKey: .value)
        known = row.contains(.value)
    }

    /// The value in a person's words: a choice by its name, a number plainly, lines joined.
    public func words(_ value: PhoneWholeValue?) -> String? {
        switch value {
        case .none: return nil
        case .bool: return nil
        case .number(let number): return number.rounded() == number ? String(Int(number)) : String(number)
        case .text(let words): return options.first { $0.id == words }?.word ?? words
        case .lines(let lines): return lines.joined(separator: ", ")
        }
    }
}

public struct PhoneWholeSetting: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let section: String
    public let title: String
    public let fields: [PhoneWholeField]
    /// A change that ends something or cannot be undone, which the computer asks about before it runs it.
    public let danger: Bool

    /// The one switch a row with nothing else is drawn as, in its list. One whose value the computer cannot tell
    /// opens its page instead, where it is chosen as on or off.
    public var onlySwitch: PhoneWholeField? {
        fields.count == 1 && fields[0].kind == .toggle && fields[0].known ? fields[0] : nil
    }

    /// The row's line in its list: its fields' values in words, one the computer keeps as none by its word for
    /// none, and nothing for one the computer cannot tell.
    public var summary: String {
        fields.compactMap { $0.words($0.value) ?? ($0.known && $0.value == nil ? $0.none : nil) }.filter { !$0.isEmpty }
            .prefix(3).joined(separator: " · ")
    }
}

public struct PhoneWholeLeftOut: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let section: String
    public let title: String
    public let why: String
}

public struct PhoneWholePage: Decodable, Sendable, Equatable {
    public struct Section: Decodable, Sendable, Equatable, Identifiable {
        public let id: String
        public let title: String
    }

    public let sections: [Section]
    public let settings: [PhoneWholeSetting]
    public let leftOut: [PhoneWholeLeftOut]

    public func settings(in section: String) -> [PhoneWholeSetting] { settings.filter { $0.section == section } }
    /// The sections that hold a row, which the first page lists.
    public var offered: [Section] { sections.filter { section in settings.contains { $0.section == section.id } } }

    public struct LeftOutGroup: Sendable, Equatable, Identifiable {
        public let id: String
        public let title: String
        public let rows: [PhoneWholeLeftOut]
    }

    /// The settings left out, in the computer's order, under the section each belongs to.
    public var leftOutGroups: [LeftOutGroup] {
        sections.compactMap { section in
            let rows = leftOut.filter { $0.section == section.id }
            return rows.isEmpty ? nil : LeftOutGroup(id: section.id, title: section.title, rows: rows)
        }
    }
}

/// The computer's answer to one row's change: the row as it stands now, with what a check found; its refusal in its
/// own words; or the question it asks before a change that ends something, answered by the same change sent as sure.
public struct PhoneWholeChanged: Decodable, Sendable, Equatable {
    public let ok: Bool
    public let setting: PhoneWholeSetting?
    public let refusal: String?
    public let asks: String?
    public let found: String?
}

/// The All settings page of one Settings sheet: the rows last read, the page opened inside it, and what a person has
/// typed and not yet sent. The switch is this device's own, on until a person turns it off, and off asks the computer
/// nothing.
@MainActor @Observable
public final class PhoneWholeSettings {
    public enum Step: Hashable, Sendable {
        case section(String), setting(String), choice(setting: String, field: String), leftOut
    }

    /// What the last reading said: nothing yet, the rows, or that the computer's Infinitary serves no such page.
    public enum Reading: Equatable, Sendable { case none, read, updateThere }

    public static let enabledKey = "fork.wholeSettings.enabled"

    @ObservationIgnored private let defaults: UserDefaults
    public var on: Bool {
        didSet {
            defaults.set(on, forKey: Self.enabledKey)
            if !on { page = nil; reading = .none; path = []; drafts = [:]; problem = nil; found = nil }
        }
    }
    public private(set) var page: PhoneWholePage?
    public private(set) var reading = Reading.none
    /// The rows a change is on its way for.
    public private(set) var changing: Set<String> = []
    /// Why the last change did not go through, in the computer's words.
    public var problem: String?
    /// What the last change found, where it is a check: the computer's words, shown on the row's page.
    public private(set) var found: String?
    public private(set) var path: [Step] = []
    /// What a person chose or typed in an open row and has not sent: by row, then by field. An absent field shows the
    /// computer's own value; `nil` inside is the choice of none.
    public private(set) var drafts: [String: [String: PhoneWholeValue?]] = [:]

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        on = Self.saved(in: defaults)
    }

    /// On in a device that never chose: a feature the fork adds ships switched on.
    public static func saved(in defaults: UserDefaults) -> Bool {
        defaults.object(forKey: enabledKey) as? Bool ?? true
    }

    public var deep: Bool { !path.isEmpty }

    public func open(_ step: Step) {
        problem = nil
        if case .choice = step {} else { found = nil }
        path.append(step)
    }

    /// One page back inside All settings; false at its first page, where Back leaves it.
    public func back() -> Bool {
        guard let last = path.popLast() else { return false }
        problem = nil
        if case .setting(let id) = last { drafts[id] = nil; found = nil }
        return true
    }

    public func setting(_ id: String) -> PhoneWholeSetting? { page?.settings.first { $0.id == id } }

    /// What a field shows: what the person set in the open row, else what the computer keeps.
    public func shown(_ setting: PhoneWholeSetting, _ field: PhoneWholeField) -> PhoneWholeValue? {
        if let draft = drafts[setting.id]?[field.name] { return draft }
        return field.value
    }

    /// Whether a field shows none as a choice made: the person's own, or the computer's. False where nothing is
    /// chosen yet, since the computer cannot tell the value.
    public func showsNone(_ setting: PhoneWholeSetting, _ field: PhoneWholeField) -> Bool {
        if let draft = drafts[setting.id]?[field.name] { return draft == nil }
        return field.known && field.value == nil
    }

    public func draft(_ setting: String, _ field: String, _ value: PhoneWholeValue?) {
        problem = nil
        found = nil
        drafts[setting, default: [:]][field] = .some(value)
    }

    /// What Save sends for a row: every field that holds a value, as the page shows them, and none for a field that
    /// shows none, which a setting that must be sent a value takes as its default. Nil while a field the setting
    /// needs shows nothing chosen.
    public func sending(_ setting: PhoneWholeSetting) -> [String: PhoneWholeValue?]? {
        var sent: [String: PhoneWholeValue?] = [:]
        for field in setting.fields {
            let drafted = drafts[setting.id]?[field.name]
            var value = drafted ?? field.value
            // A number is kept as typed until it is sent, so a half-typed one is not rewritten under the cursor.
            if field.kind == .number, case .text(let typed) = value, !Self.empty(.text(typed)) {
                guard let number = Double(typed.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")),
                      number.isFinite else { return nil }
                value = .number(number)
            }
            // A list is typed a line each; the line being typed and a blank one between two are no entries.
            if case .lines(let lines) = value {
                value = .lines(lines.map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty })
            }
            if let value, !Self.empty(value) { sent[field.name] = value }
            // None is a choice of its own: the person's, or the computer's kept beside a field that changed.
            else if field.none != nil, drafted != nil || (field.required && field.known) { sent[field.name] = .some(nil) }
            else if field.required { return nil }
        }
        return sent
    }

    private static func empty(_ value: PhoneWholeValue) -> Bool {
        if case .text(let words) = value { return words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        return false
    }

    /// Reads the page. A computer that refuses the request serves no such page, so the page says to update it there;
    /// one out of reach leaves the rows last read.
    public func read(_ ask: @MainActor () async throws -> PhoneWholePage) async {
        guard on else { return }
        do {
            let read = try await ask()
            guard on else { return }
            page = read
            reading = .read
            // A row the computer no longer serves closes with the pages opened under it.
            if let gone = path.firstIndex(where: { !holds($0, in: read) }) { path.removeSubrange(gone...) }
        } catch PhoneError.refused {
            if page == nil { reading = .updateThere }
        } catch {}
    }

    private func holds(_ step: Step, in page: PhoneWholePage) -> Bool {
        switch step {
        case .section(let id): page.sections.contains { $0.id == id }
        case .setting(let id): page.settings.contains { $0.id == id }
        case .choice(let setting, let field):
            page.settings.first { $0.id == setting }?.fields.contains { $0.name == field } == true
        case .leftOut: true
        }
    }

    /// How a change went: kept by the computer, refused with `problem` set, or waiting on the question the computer
    /// asks first, in its words.
    public enum Changed: Equatable, Sendable { case kept, refused, asks(String) }

    /// Sends one row's fields and keeps the row the computer answers. `sure` is the person's yes to the question the
    /// computer answered the same change with.
    @discardableResult
    public func change(_ id: String, _ fields: [String: PhoneWholeValue?], sure: Bool = false,
                       ask: @MainActor ([String: Any]) async throws -> PhoneWholeChanged) async -> Changed {
        guard on, !changing.contains(id) else { return .refused }
        changing.insert(id)
        defer { changing.remove(id) }
        problem = nil
        found = nil
        let value = fields.mapValues { $0.map(\.sent) ?? NSNull() }
        var change: [String: Any] = ["id": id, "value": value, "language": PhoneWords.language]
        if sure { change["sure"] = true }
        do {
            let answer = try await ask(change)
            guard answer.ok else {
                if let asks = answer.asks { return .asks(asks) }
                problem = answer.refusal ?? PhoneMessages.forkWholeRefused()
                return .refused
            }
            drafts[id] = nil
            found = answer.found
            if let setting = answer.setting, let page, let index = page.settings.firstIndex(where: { $0.id == id }) {
                var settings = page.settings
                settings[index] = setting
                self.page = PhoneWholePage(sections: page.sections, settings: settings, leftOut: page.leftOut)
            }
            return .kept
        } catch {
            problem = error.localizedDescription
            return .refused
        }
    }
}
