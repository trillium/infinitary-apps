import Foundation

/// The captain's ask that a task key such as FIS-20 in a first mate message be a direct link to its task, behind Link
/// tasks and cards in messages, this device's own switch under Settings → Appearance. Under the fork's rule it ships on,
/// is saved beside Theme and is never sent to the computer. Off, a message links web addresses alone.
public enum PhoneMessageLinks {
    public static let key = "phone-message-links"
    public static let shipped = true
}

extension PhoneLinkedWords {
    /// The task keys `text` writes, once each in order, as the computer's `taskKeysIn` finds them: past its most, later
    /// keys stay words.
    public static func taskKeys(in text: String) -> [String] {
        let whole = text as NSString
        var keys: [String] = []
        for match in keyExpression.matches(in: text, range: NSRange(location: 0, length: whole.length)) {
            let key = whole.substring(with: match.range)
            if !keys.contains(key) { keys.append(key) }
            if keys.count == PhoneTaskKeyRule.most { break }
        }
        return keys
    }
}

extension ReadOnlySession {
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
