import Foundation

/// The captain's ask that a task key such as FIS-20 in a first mate message be a direct link to its task, behind Link
/// tasks and cards in messages, this device's own switch under Settings → Appearance. Under the fork's rule it ships on,
/// is saved beside Theme and is never sent to the computer. Off, a message links web addresses alone.
public enum PhoneMessageLinks {
    public static let key = "phone-message-links"
    public static let shipped = true
}

/// The project names a message may write a task by, such as `interceptor-4` for `INTE-4`: the twin of the computer's
/// `projectNameParts` and `storedKeyOfNamed` (src/shared/taskKeys.ts), held to them by `PhoneMessageLinksTests`.
public struct PhoneProjectNames: Equatable, Sendable {
    public static let none = PhoneProjectNames([])
    /// Each project's short key by its name's part, in lowercase.
    let keys: [String: String]

    /// A project is left out when its name's part is empty, another project's too, or another project's short key: a part
    /// that could mean two projects would open the wrong task.
    public init(_ projects: [(key: String, name: String)]) {
        let parts = projects.map { (key: $0.key, part: Self.part($0.name)) }
        keys = parts.reduce(into: [:]) { keys, project in
            let clash = parts.contains { $0.key != project.key && ($0.part == project.part || $0.key.lowercased() == project.part) }
            if !project.part.isEmpty, !clash { keys[project.part] = project.key }
        }
    }

    private static func part(_ name: String) -> String {
        name.split(whereSeparator: \.isWhitespace).joined(separator: "-").lowercased()
    }
}

extension PhoneLinkedWords {
    private static let keyExpression = try! NSRegularExpression(pattern: PhoneTaskKeyRule.pattern)

    /// A number after a hyphen or an en dash, which every task a message names has: a line without one reads no project.
    static func mayNameTask(_ text: String) -> Bool { text.range(of: "[-–][0-9]", options: .regularExpression) != nil }

    /// Every word of `text` that names a task, in order, with the key it means: a key as stored, or a project's name in any
    /// case and a number.
    static func taskWords(in text: String, names: PhoneProjectNames) -> [(range: NSRange, key: String)] {
        let whole = text as NSString, all = NSRange(location: 0, length: whole.length)
        let stored = keyExpression.matches(in: text, range: all).map { (range: $0.range, key: whole.substring(with: $0.range)) }
        guard !names.keys.isEmpty else { return stored }
        let written = names.keys.keys.sorted { $0.count > $1.count }.map(NSRegularExpression.escapedPattern).joined(separator: "|")
        guard let expression = try? NSRegularExpression(pattern: PhoneTaskKeyRule.named.replacingOccurrences(of: "NAMES", with: written),
                                                        options: .caseInsensitive) else { return stored }
        let named = expression.matches(in: text, range: all).compactMap { match -> (range: NSRange, key: String)? in
            let word = whole.substring(with: match.range)
            guard let dash = word.lastIndex(where: { "-–".contains($0) }), let number = Int(word[word.index(after: dash)...]),
                  let key = names.keys[word[..<dash].lowercased()] else { return nil }
            return (match.range, "\(key)-\(number)")
        }
        return (stored + named).sorted { $0.range.location < $1.range.location }
    }

    /// The keys of the tasks `text` names, once each in order, as the computer's `taskKeysNamedIn` finds them: past its
    /// most, later ones stay words.
    public static func taskKeys(in text: String, names: PhoneProjectNames = .none) -> [String] {
        var keys: [String] = []
        for (_, key) in taskWords(in: text, names: names) where !keys.contains(key) {
            keys.append(key)
            if keys.count == PhoneTaskKeyRule.most { break }
        }
        return keys
    }
}

extension ReadOnlySession {
    /// The names `text` may write a task by: the board's projects, or none for words that name no task, so a board push
    /// redraws only the lines that may name one.
    public func projectNames(for text: String) -> PhoneProjectNames {
        guard PhoneLinkedWords.mayNameTask(text) else { return .none }
        return PhoneProjectNames((board?.projects ?? []).compactMap { project in project.key.map { (key: $0, name: project.name) } })
    }

    /// Which of `keys` link: those of the tasks the board lists, and those of the tasks the computer answered by key.
    /// Words that write no key read nothing, so a board push redraws only the lines that name a task.
    public func linkedTaskKeys(_ keys: [String]) -> Set<String> {
        guard !keys.isEmpty else { return [] }
        return listedTaskKeys(keys).union(keys.filter { namedTasks[$0] != nil })
    }

    /// Which of `keys` the computer is asked about: those its board does not list, such as a finished task's, once the
    /// board is read. A key it has answered stays in the list, so an answer does not ask again.
    public func unlistedTaskKeys(_ keys: [String]) -> [String] {
        guard !keys.isEmpty, board != nil else { return [] }
        let listed = listedTaskKeys(keys)
        return keys.filter { !listed.contains($0) }
    }

    /// Asks the computer for the tasks with exactly these keys, whatever their age, as the Mac's window does for a key its
    /// board does not list. A key that names no task is left out of the answer, and one the computer never answers stays
    /// plain words until the next connection asks again.
    public func nameTasks(_ keys: [String]) async {
        let wanted = keys.filter { namedTasks[$0] == nil }
        guard !wanted.isEmpty, let found = try? await request(.taskKeys, args: [wanted], as: [PhoneTask].self) else { return }
        for task in found where wanted.contains(task.key) { namedTasks[task.key] = task }
    }

    private func listedTaskKeys(_ keys: [String]) -> Set<String> {
        Set((board?.tasks ?? []).lazy.map(\.key).filter { keys.contains($0) })
    }
}
