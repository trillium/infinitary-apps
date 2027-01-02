import Observation

/// The words and photos waiting unsent in one task's steer box, in memory only, as the Mac's prompt keeps them
/// (docs/task-card-tabs.md, "Typing").
@MainActor @Observable final class PhoneSteerDraft {
    var words = ""
    var photos: [PhonePhoto] = []
}

/// Each task's steer draft, outside the record view: the record leaves for a card a program shows, also while the person
/// types in the box.
@MainActor final class PhoneSteerDrafts {
    func forget(_ task: String) { kept[task] = nil }
    private var kept: [String: PhoneSteerDraft] = [:]

    subscript(task: String) -> PhoneSteerDraft {
        if let draft = kept[task] { return draft }
        let draft = PhoneSteerDraft()
        kept[task] = draft
        return draft
    }
}
