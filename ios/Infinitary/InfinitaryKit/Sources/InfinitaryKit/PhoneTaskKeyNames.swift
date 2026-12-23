import Foundation

/// Write task keys with project names on the phone (docs/task-keys.md, "On the phone"): this device's own switch under
/// Settings → Appearance, on until a person turns it off and never sent to the computer. A drawn key swaps the short
/// code for the project's name part, `harbour-survey-14` for `HARB-14`, by the computer's own rules
/// (`src/shared/taskKeys.ts`); the stored key stays what every press, link and identifier names.
public enum PhoneTaskKeyNames {
    static let key = "phone-task-key-names"

    public static func saved(in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? true
    }

    public static func save(_ on: Bool, in defaults: UserDefaults = .standard) {
        defaults.set(on, forKey: key)
    }

    /// What a card's head and a record read of the board's projects: each name part and each project's name by its
    /// short code. The session settles it once per board (`PhoneHomeReadings`), so a push that renames no project draws
    /// no card again (docs/ios.md, "Smooth while the crew works").
    public struct Projects: Equatable, Sendable {
        public let parts: [String: String]
        let names: [String: String]
        public static let none = Projects([])

        public init(_ projects: [PhoneBoard.Project]) {
            parts = PhoneTaskKeyNames.parts(of: projects)
            var names: [String: String] = [:]
            for project in projects {
                if let key = project.key, names[key] == nil { names[key] = project.name.trimmingCharacters(in: .whitespacesAndNewlines) }
            }
            self.names = names
        }

        /// The name of the project `key` belongs to, by its short code; nil for a key of no listed project or a blank name.
        public func name(ofKey key: String) -> String? {
            guard let hyphen = key.firstIndex(of: "-"), let name = names[String(key[..<hyphen])], !name.isEmpty else { return nil }
            return name
        }
    }

    /// Each project's name part by its short code, for the board's projects; a project without a key draws nothing.
    public static func parts(of projects: [PhoneBoard.Project]) -> [String: String] {
        parts(projects.compactMap { project in project.key.map { (key: $0, name: project.name) } })
    }

    /// The computer's `projectNameParts`: a project keeps its short code, and is absent here, when its name part is
    /// empty, is another project's name part, or equals another project's short code in any case, since a part that
    /// could mean two projects would name the wrong task.
    public static func parts(_ projects: [(key: String, name: String)]) -> [String: String] {
        let wanted = projects.map { (key: $0.key, part: part(of: $0.name)) }
        var byPart: [String: Set<String>] = [:], byKey: [String: Set<String>] = [:]
        for project in wanted {
            byPart[lowercase(project.part), default: []].insert(project.key)
            byKey[lowercase(project.key), default: []].insert(project.key)
        }
        var parts: [String: String] = [:]
        for project in wanted where !project.part.isEmpty {
            let folded = lowercase(project.part)
            let others = (byPart[folded] ?? []).union(byKey[folded] ?? []).subtracting([project.key])
            if others.isEmpty { parts[project.key] = project.part }
        }
        return parts
    }

    /// `key` as the computer's window draws it (`displayTaskKey`): its short code swapped for the project's name part
    /// when it has one, and the key as stored otherwise or for anything that is not one whole key.
    public static func drawn(_ key: String, parts: [String: String]) -> String {
        guard let hyphen = key.firstIndex(of: "-") else { return key }
        let code = key[..<hyphen], number = key[key.index(after: hyphen)...]
        guard (2...4).contains(code.unicodeScalars.count), (1...9).contains(number.unicodeScalars.count),
              code.unicodeScalars.allSatisfy({ ("A"..."Z").contains($0) || ("0"..."9").contains($0) }),
              number.unicodeScalars.allSatisfy({ ("0"..."9").contains($0) }),
              let part = parts[String(code)] else { return key }
        return part + "-" + number
    }

    /// The computer's `drawTaskKeysIn`: each whole key in `text`, found by its `TASK_KEY_IN_TEXT`, drawn as `drawn`
    /// draws it, for words written around keys, such as the record's Waiting on banner.
    public static func drawn(in text: String, parts: [String: String]) -> String {
        guard !parts.isEmpty else { return text }
        var out = "", last = text.startIndex
        for match in keyInText.matches(in: text, range: NSRange(text.startIndex..., in: text)) {
            guard let found = Range(match.range, in: text) else { continue }
            out += text[last..<found.lowerBound] + drawn(String(text[found]), parts: parts)
            last = found.upperBound
        }
        return out + text[last...]
    }

    /// `TASK_KEY_IN_TEXT` (`src/shared/taskKeys.ts`); its classes are ASCII, so both regular expressions read the same
    /// UTF-16 text alike.
    private static let keyInText = try! NSRegularExpression(
        pattern: "(?<![A-Za-z0-9_-])[A-Z0-9]{2,4}-[0-9]{1,9}(?![A-Za-z0-9_-])")

    /// The computer's `nameToPart`: trimmed, each run of spaces one hyphen, in lowercase.
    public static func part(of name: String) -> String {
        var words: [String] = [], word = String.UnicodeScalarView()
        for scalar in name.unicodeScalars {
            if spaces.contains(scalar) {
                if !word.isEmpty { words.append(String(word)); word = String.UnicodeScalarView() }
            } else {
                word.append(scalar)
            }
        }
        if !word.isEmpty { words.append(String(word)) }
        return lowercase(words.joined(separator: "-"))
    }

    /// JavaScript's `\s`, which is also what its `trim` drops: the computer splits a name on exactly these.
    static let spaces: Set<Unicode.Scalar> = Set(
        [0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF]
            .compactMap(Unicode.Scalar.init) + (0x2000...0x200A).compactMap(Unicode.Scalar.init))

    /// JavaScript's `toLowerCase`: Swift's `lowercased` maps each letter alone, so a capital sigma ending a word comes
    /// out as σ where JavaScript writes the final ς; this applies Unicode's Final_Sigma rule on top.
    static func lowercase(_ text: String) -> String {
        let scalars = Array(text.unicodeScalars)
        var out = String.UnicodeScalarView()
        for (at, scalar) in scalars.enumerated() {
            guard scalar == "\u{03A3}" else { out.append(contentsOf: String(scalar).lowercased().unicodeScalars); continue }
            let before = scalars[..<at].reversed().first { !$0.properties.isCaseIgnorable }
            let after = scalars[(at + 1)...].first { !$0.properties.isCaseIgnorable }
            let final = before?.properties.isCased == true && after?.properties.isCased != true
            out.append(final ? "\u{03C2}" : "\u{03C3}")
        }
        return String(out)
    }
}
