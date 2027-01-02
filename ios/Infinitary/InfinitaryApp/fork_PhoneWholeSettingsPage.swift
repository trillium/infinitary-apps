import InfinitaryKit
import SwiftUI

/// Fork: Settings → All settings (docs/helper/fork_whole-settings.md). The computer serves every setting it lets a
/// phone change as rows under its own Settings sections, and the ones it leaves out with the reason; this page draws
/// them and sends one row's fields back, after the question the computer asks where a change ends something. Its first row is this device's own switch, on until a person turns it off:
/// off, the page asks the computer nothing. The arrows and Tab walk the rows, Return or Space presses one, and Back
/// goes up one page.
struct PhoneWholeSettingsView: View {
    let session: ReadOnlySession
    let whole: PhoneWholeSettings
    /// This device as a sentence names it: iPhone or iPad.
    let device: String
    let back: () -> Void
    /// The change the computer asked about, which waits for the person's yes.
    @State private var asking: Asked?
    /// The typed field that holds the keyboard, which keeps the page's own keys off while it does.
    @FocusState private var typing: String?

    private struct Asked {
        let setting: PhoneWholeSetting
        let fields: [String: PhoneWholeValue?]
        let leaves: Bool
        /// What the change ends, in the computer's words; empty until the computer asks.
        var words = ""
    }

    /// What the page reads again on: its switch, what the computer said changed, and the computer coming into reach.
    private struct Watch: Hashable {
        let on: Bool
        let revision: Int
        let inReach: Bool
    }

    private var canChange: Bool { session.canChange }

    var body: some View {
        // A field's own focus reaches `typing` a moment after the field takes the keyboard. A redraw in between would find
        // the page still active and take the keys back, leaving a refused number untypable, so the page yields to a field.
        PhoneStopsPage(stops: stops, active: typing == nil, yieldsToTextInput: true, back: back) { ring in
            switch whole.path.last {
            case nil: start(ring)
            case .section(let id): rows(id, ring)
            case .setting(let id): if let setting = whole.setting(id) { form(setting, ring) }
            case .choice(let id, let name):
                if let setting = whole.setting(id), let field = setting.fields.first(where: { $0.name == name }) {
                    choices(setting, field, ring)
                }
            case .leftOut: leftOut(ring)
            }
            if let found = whole.found { PhoneNoteLine(found).accessibilityIdentifier("whole-found") }
            PhoneProblemLine(problem: whole.problem)
        }
        // Each page is a page of its own, so it opens at its top with no stop ringed, never where the last one was left.
        .id(whole.path)
        .task(id: Watch(on: whole.on, revision: session.settingsRevision, inReach: session.contact == "in-reach")) {
            await whole.read {
                try await session.request(.wholeSettings, args: [["language": PhoneWords.language]], as: PhoneWholePage.self)
            }
        }
        // A row with no field is an act, so it is asked and answered as one.
        .confirmationDialog(asking?.setting.fields.isEmpty == true ? PhoneMessages.forkWholeSureRun(computer: session.mac.name)
                                : PhoneMessages.forkWholeSure(computer: session.mac.name),
                            isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }),
                            titleVisibility: .visible, presenting: asking) { asked in
            Button(asked.setting.fields.isEmpty ? PhoneMessages.forkWholeRun() : PhoneMessages.forkWholeSureYes(), role: .destructive) {
                send(asked, sure: true)
            }
            .accessibilityIdentifier("whole-sure")
        } message: { asked in
            // The row's name, then what the person chose and what the change ends, as the computer words them.
            Text(asked.words == asked.setting.title ? asked.words : "\(asked.setting.title)\n\(asked.words)")
        }
    }

    // MARK: The first page: the switch, the computer's sections, and what the page leaves out.

    @ViewBuilder private func start(_ ring: PhoneStopRing) -> some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            PhoneList {
                HStack(spacing: PhoneTheme.space3) {
                    Text(PhoneMessages.forkWholeSwitch()).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
                    Spacer(minLength: 0)
                    Toggle(PhoneMessages.forkWholeSwitch(), isOn: Binding(get: { whole.on }, set: { whole.on = $0 }))
                        .labelsHidden().tint(PhoneTheme.accent).accessibilityIdentifier("whole-switch")
                }
                .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .phoneStop("whole-switch", ring)
            }
            PhoneNoteLine(PhoneMessages.forkWholeSwitchHint(computer: session.mac.name, device: device))
                .accessibilityIdentifier("whole-switch-hint")
        }
        if !whole.on {
            PhoneNoteLine(PhoneMessages.forkWholeOff(device: device)).accessibilityIdentifier("whole-off")
        } else if whole.reading == .updateThere {
            PhoneNoteLine(PhoneMessages.forkWholeUpdateThere(computer: session.mac.name))
                .accessibilityIdentifier("whole-update-there")
        } else if let page = whole.page {
            if !canChange, let why = session.changeRefusal {
                PhoneNoteLine(why).accessibilityIdentifier("whole-reads-only")
            }
            PhoneList {
                ForEach(page.offered) { section in
                    Button { whole.open(.section(section.id)) } label: {
                        PhoneRow(title: section.title,
                                 line: PhoneMessages.forkWholeSummary(count: page.settings(in: section.id).count), chevron: true)
                    }
                    .buttonStyle(PhoneRowStyle())
                    .accessibilityIdentifier("whole-section-\(section.id)")
                    .phoneStop("whole-section-\(section.id)", ring)
                }
            }
            PhoneList {
                Button { whole.open(.leftOut) } label: {
                    PhoneRow(title: PhoneMessages.forkWholeNotHere(),
                             line: PhoneMessages.forkWholeSummary(count: page.leftOut.count), chevron: true)
                }
                .buttonStyle(PhoneRowStyle())
                .accessibilityIdentifier("whole-left-out")
                .phoneStop("whole-left-out", ring)
            }
        }
    }

    // MARK: One section's rows: a switch turns in place, anything else opens its own page.

    @ViewBuilder private func rows(_ id: String, _ ring: PhoneStopRing) -> some View {
        if let page = whole.page {
            PhonePageName(page.sections.first { $0.id == id }?.title ?? "")
            PhoneList {
                ForEach(page.settings(in: id)) { setting in
                    if let field = setting.onlySwitch {
                        VStack(alignment: .leading, spacing: 2) {
                            flip(setting, field, title: setting.title, id: "whole-row-\(setting.id)") { on in
                                change(setting, [field.name: .bool(on)], leaves: false)
                            }
                            if onThere(field, shown: field.value) { agreement }
                        }
                        .phoneStop("whole-row-\(setting.id)", ring)
                    } else {
                        Button { whole.open(.setting(setting.id)) } label: {
                            WholeOpensRow(title: setting.title, line: setting.summary)
                        }
                        .buttonStyle(PhoneRowStyle())
                        .accessibilityIdentifier("whole-row-\(setting.id)")
                        .phoneStop("whole-row-\(setting.id)", ring)
                    }
                }
            }
        }
    }

    // MARK: One setting's page: its fields, each showing what the computer keeps, and the button that sends them.

    @ViewBuilder private func form(_ setting: PhoneWholeSetting, _ ring: PhoneStopRing) -> some View {
        PhonePageName(setting.title)
        if !setting.fields.isEmpty {
            VStack(alignment: .leading, spacing: PhoneTheme.space4) {
                ForEach(setting.fields) { field in
                    control(setting, field).phoneStop("whole-field-\(field.name)", ring, outset: 4)
                }
            }
        }
        PhoneChoiceRow {
            Button(setting.fields.isEmpty ? PhoneMessages.forkWholeRun() : PhoneMessages.forkWholeSave()) { save(setting) }
                .buttonStyle(PhoneChoiceStyle(setting.danger ? .danger : .primary))
                .disabled(!canSave(setting))
                .accessibilityIdentifier("whole-save")
                .phoneStop("whole-save", ring)
        }
        // A change such as installing a tool there can take minutes, and a disabled button alone says nothing.
        if whole.changing.contains(setting.id) {
            HStack(spacing: PhoneTheme.space2) {
                ProgressView()
                Text(PhoneMessages.forkWholeWorking(computer: session.mac.name)).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
            }
            .accessibilityElement(children: .combine).accessibilityIdentifier("whole-working")
        }
    }

    @ViewBuilder private func control(_ setting: PhoneWholeSetting, _ field: PhoneWholeField) -> some View {
        let shown = whole.shown(setting, field)
        switch field.kind {
        case .toggle where !field.known:
            // The computer cannot tell how this switch stands, so it is chosen as on or off, never shown as off.
            VStack(alignment: .leading, spacing: 2) {
                PhoneList {
                    Button { whole.open(.choice(setting: setting.id, field: field.name)) } label: {
                        PhoneRow(title: field.title, line: shown == .bool(true) ? PhoneMessages.phoneSettingsStateOn()
                                    : shown == .bool(false) ? PhoneMessages.phoneSettingsStateOff() : PhoneMessages.forkWholeChoose(), chevron: true)
                    }
                    .buttonStyle(PhoneRowStyle()).disabled(!canChange)
                    .accessibilityIdentifier("whole-field-\(field.name)")
                }
                if field.offOnly { agreement }
            }
        case .toggle:
            VStack(alignment: .leading, spacing: 2) {
                PhoneList {
                    flip(setting, field, title: field.title, id: "whole-field-\(field.name)", shown: shown) { on in
                        whole.draft(setting.id, field.name, .bool(on))
                    }
                }
                if onThere(field, shown: field.value) { agreement }
            }
        case .pick:
            PhoneList {
                Button { whole.open(.choice(setting: setting.id, field: field.name)) } label: {
                    PhoneRow(title: field.title,
                             line: field.nothingToChoose ? PhoneMessages.forkWholeNothingToChoose()
                                : field.words(shown) ?? (whole.showsNone(setting, field) ? field.none : nil) ?? PhoneMessages.forkWholeChoose(),
                             chevron: !field.nothingToChoose)
                }
                .buttonStyle(PhoneRowStyle()).disabled(!canChange || field.nothingToChoose)
                .accessibilityIdentifier("whole-field-\(field.name)")
            }
        case .number, .text, .lines:
            VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                PhoneSectionLabel(field.title)
                typed(setting, field, shown)
                if let limits = limits(field) {
                    Text(limits).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                        .accessibilityIdentifier("whole-limits-\(field.name)")
                }
            }
        }
    }

    /// What a number may be, said under its field before a wrong one is sent: its least, its most, whole or not.
    private func limits(_ field: PhoneWholeField) -> String? {
        guard field.kind == .number else { return nil }
        func said(_ number: Double) -> String { number.rounded() == number ? String(Int(number)) : String(number) }
        var lines: [String] = []
        switch (field.min, field.max) {
        case (let min?, let max?): lines.append(PhoneMessages.forkWholeLimitsBetween(max: said(max), min: said(min)))
        case (let min?, nil): lines.append(PhoneMessages.forkWholeLimitsFrom(min: said(min)))
        case (nil, let max?): lines.append(PhoneMessages.forkWholeLimitsTo(max: said(max)))
        case (nil, nil): break
        }
        if field.whole { lines.append(PhoneMessages.forkWholeLimitsWhole()) }
        return lines.isEmpty ? nil : lines.joined(separator: " ")
    }

    /// A typed field: a number, a line of words, or a list a line each. It shows what the computer keeps until typed in.
    private func typed(_ setting: PhoneWholeSetting, _ field: PhoneWholeField, _ shown: PhoneWholeValue?) -> some View {
        func said(_ value: PhoneWholeValue?) -> String {
            switch value {
            case .lines(let lines): lines.joined(separator: "\n")
            default: field.words(value) ?? ""
            }
        }
        let words = Binding<String>(
            get: { said(shown) },
            set: { typed in
                // A field writes its words back as it gives up the keyboard; unchanged, they are no edit, and must not
                // clear a refusal the page shows. Read as it is now, since two keys can come between two drawings.
                guard typed != said(whole.shown(setting, field)) else { return }
                switch field.kind {
                case .lines:
                    whole.draft(setting.id, field.name, .lines(typed.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)))
                // A number stays as typed until Save reads it, so a half-typed one is not rewritten under the cursor.
                default: whole.draft(setting.id, field.name, .text(typed))
                }
            })
        return TextField(field.title, text: words, axis: field.kind == .lines ? .vertical : .horizontal)
            .lineLimit(field.kind == .lines ? 2...8 : 1...1)
            .textFieldStyle(.phone)
            .keyboardType(field.kind == .number ? .numbersAndPunctuation : .default)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .focused($typing, equals: field.name)
            .disabled(!canChange)
            // Return can come before the field has written its last key: 60 typed with Return right behind it would be
            // saved as 6. The field writes its words as it gives up the keyboard, so Save reads them a turn later.
            .onSubmit { if field.kind != .lines { Task { save(setting) } } }
            .accessibilityIdentifier("whole-field-\(field.name)")
    }

    // MARK: One field's choices.

    @ViewBuilder private func choices(_ setting: PhoneWholeSetting, _ field: PhoneWholeField, _ ring: PhoneStopRing) -> some View {
        let shown = whole.shown(setting, field)
        PhonePageName(field.title)
        PhoneList {
            if field.kind == .toggle {
                // A switch the computer cannot tell: on is no choice where turning it on is an agreement shown there.
                if !field.offOnly {
                    option(PhoneMessages.phoneSettingsStateOn(), id: "on", picked: shown == .bool(true), ring) { choose(setting, field, .bool(true)) }
                }
                option(PhoneMessages.phoneSettingsStateOff(), id: "off", picked: shown == .bool(false), ring) { choose(setting, field, .bool(false)) }
            } else {
                if let none = field.none {
                    option(none, id: "none", picked: whole.showsNone(setting, field), ring) { choose(setting, field, nil) }
                }
                ForEach(field.options) { option in
                    self.option(option.word, id: option.id, picked: shown == .text(option.id), ring) {
                        choose(setting, field, .text(option.id))
                    }
                }
            }
        }
    }

    private func option(_ word: String, id: String, picked: Bool, _ ring: PhoneStopRing, choose: @escaping () -> Void) -> some View {
        Button(action: choose) {
            HStack(spacing: PhoneTheme.space3) {
                Text(word).font(PhoneFont.body).foregroundStyle(PhoneTheme.text).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                if picked { Image(systemName: "checkmark").foregroundStyle(PhoneTheme.accent).accessibilityHidden(true) }
            }
            .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
        }
        .buttonStyle(PhoneRowStyle())
        .accessibilityAddTraits(picked ? .isSelected : [])
        .accessibilityIdentifier("whole-option-\(id)")
        .phoneStop("whole-option-\(id)", ring)
    }

    // MARK: What the page leaves out, under the computer's own sections, each with its reason.

    @ViewBuilder private func leftOut(_ ring: PhoneStopRing) -> some View {
        if let page = whole.page {
            PhonePageName(PhoneMessages.forkWholeNotHere())
            PhoneNoteLine(PhoneMessages.forkWholeNotHereHint()).accessibilityIdentifier("whole-left-out-hint")
            ForEach(page.leftOutGroups) { section in
                VStack(alignment: .leading, spacing: PhoneTheme.space2) {
                    PhoneSectionLabel(section.title)
                    PhoneList {
                        ForEach(section.rows) { row in
                            PhoneRow(title: row.title, line: row.why)
                                .accessibilityElement(children: .combine)
                                .accessibilityIdentifier("whole-left-\(row.id)")
                                .phoneStop("whole-left-\(row.id)", ring)
                        }
                    }
                }
            }
        }
    }

    // MARK: Parts shared by the pages.

    /// A switch row. Off and `offOnly`, it cannot be turned on here.
    private func flip(_ setting: PhoneWholeSetting, _ field: PhoneWholeField, title: String, id: String,
                      shown: PhoneWholeValue? = nil, turn: @escaping (Bool) -> Void) -> some View {
        let on = (shown ?? field.value) == .bool(true)
        return HStack(alignment: .center, spacing: PhoneTheme.space3) {
            Text(title).font(PhoneFont.body).foregroundStyle(PhoneTheme.text).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Toggle(title, isOn: Binding(get: { on }, set: turn))
                .labelsHidden().tint(PhoneTheme.accent)
                .disabled(!canChange || whole.changing.contains(setting.id) || onThere(field, shown: shown ?? field.value))
                .accessibilityIdentifier(id)
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }

    /// A switch whose turning on is an agreement the computer shows, while it is off.
    private func onThere(_ field: PhoneWholeField, shown: PhoneWholeValue?) -> Bool {
        field.offOnly && shown != .bool(true)
    }

    private var agreement: some View {
        Text(PhoneMessages.forkWholeAgrees()).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, PhoneTheme.space4).padding(.bottom, PhoneTheme.space3)
            .accessibilityIdentifier("whole-agrees")
    }

    private func canSave(_ setting: PhoneWholeSetting) -> Bool {
        canChange && !whole.changing.contains(setting.id) && whole.sending(setting) != nil
    }

    private func save(_ setting: PhoneWholeSetting) {
        guard canSave(setting), let fields = whole.sending(setting) else { return }
        typing = nil
        change(setting, fields, leaves: true)
    }

    private func choose(_ setting: PhoneWholeSetting, _ field: PhoneWholeField, _ value: PhoneWholeValue?) {
        whole.draft(setting.id, field.name, value)
        _ = whole.back()
    }

    /// Sends a row's change. The computer answers one that ends something with what it ends, which is asked here
    /// before the same change goes again as sure.
    private func change(_ setting: PhoneWholeSetting, _ fields: [String: PhoneWholeValue?], leaves: Bool) {
        send(Asked(setting: setting, fields: fields, leaves: leaves), sure: false)
    }

    private func send(_ asked: Asked, sure: Bool) {
        Task {
            // A change can outlast the wait a quiet connection is given, so it is no sign of a computer gone silent.
            let went = await whole.change(asked.setting.id, asked.fields, sure: sure) { change in
                try await session.request(.wholeSettingsChange, args: [change], as: PhoneWholeChanged.self, waits: false)
            }
            switch went {
            case .asks(let words):
                var waiting = asked
                waiting.words = words
                asking = waiting
            // A saved page closes onto its list, where its row now reads the new value; one that found something
            // stays, to say what.
            case .kept: if asked.leaves, whole.found == nil, whole.path.last == .setting(asked.setting.id) { _ = whole.back() }
            case .refused: break
            }
        }
    }

    // MARK: The keyboard's stops, in the order each page draws them.

    private var stops: [PhoneStop] {
        guard let page = whole.page, whole.on else { return [PhoneStop(id: "whole-switch", press: { whole.on.toggle() })] }
        switch whole.path.last {
        case nil:
            return [PhoneStop(id: "whole-switch", press: { whole.on.toggle() })]
                + page.offered.map { section in PhoneStop(id: "whole-section-\(section.id)", press: { whole.open(.section(section.id)) }) }
                + [PhoneStop(id: "whole-left-out", press: { whole.open(.leftOut) })]
        case .section(let id):
            return page.settings(in: id).map { setting in
                PhoneStop(id: "whole-row-\(setting.id)", press: {
                    guard let field = setting.onlySwitch else { whole.open(.setting(setting.id)); return }
                    let on = field.value == .bool(true)
                    guard canChange, !whole.changing.contains(setting.id), on || !field.offOnly else { return }
                    change(setting, [field.name: .bool(!on)], leaves: false)
                })
            }
        case .setting(let id):
            guard let setting = whole.setting(id) else { return [] }
            return setting.fields.map { field in
                PhoneStop(id: "whole-field-\(field.name)", press: {
                    guard canChange else { return }
                    switch field.kind {
                    case .toggle where !field.known: whole.open(.choice(setting: setting.id, field: field.name))
                    case .toggle:
                        let on = whole.shown(setting, field) == .bool(true)
                        if on || !field.offOnly { whole.draft(setting.id, field.name, .bool(!on)) }
                    case .pick: if !field.nothingToChoose { whole.open(.choice(setting: setting.id, field: field.name)) }
                    case .number, .text, .lines: typing = field.name
                    }
                })
            } + [PhoneStop(id: "whole-save", press: { save(setting) })]
        case .choice(let id, let name):
            guard let setting = whole.setting(id), let field = setting.fields.first(where: { $0.name == name }) else { return [] }
            if field.kind == .toggle {
                return (field.offOnly ? [] : [PhoneStop(id: "whole-option-on", press: { choose(setting, field, .bool(true)) })])
                    + [PhoneStop(id: "whole-option-off", press: { choose(setting, field, .bool(false)) })]
            }
            return (field.none == nil ? [] : [PhoneStop(id: "whole-option-none", press: { choose(setting, field, nil) })])
                + field.options.map { option in PhoneStop(id: "whole-option-\(option.id)", press: { choose(setting, field, .text(option.id)) }) }
        case .leftOut:
            return page.leftOut.map { PhoneStop(id: "whole-left-\($0.id)") }
        }
    }
}

/// A row that opens a setting's page. `PhoneRow` keeps its second line even when it is empty, which leaves a blank
/// line under a setting with nothing to say, so such a row is its name alone.
private struct WholeOpensRow: View {
    let title: String
    let line: String

    var body: some View {
        if line.isEmpty {
            HStack(spacing: PhoneTheme.space3) {
                Text(title).font(PhoneFont.body).foregroundStyle(PhoneTheme.text).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                PhoneSymbol.rowChevron.foregroundStyle(PhoneTheme.muted).accessibilityHidden(true)
            }
            .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
        } else {
            PhoneRow(title: title, line: line, chevron: true)
        }
    }
}
