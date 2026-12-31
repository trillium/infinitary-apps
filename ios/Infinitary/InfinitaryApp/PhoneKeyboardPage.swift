import InfinitaryKit
import SwiftUI

/// Settings → Keyboard on the phone: the computer's Cursorless rows (docs/hats.md, "On the iPhone"). The phone draws
/// the hats from the computer's own row, so a switch turned here turns the hats on both; from a computer that keeps no
/// such row the page says to update Infinitary there.
struct PhoneKeyboardView: View {
    let page: PhoneKeyboardPage
    let settings: PhoneSettings
    let back: () -> Void
    @FocusState private var editingSeparators: Bool

    /// The percent a stepper or an arrow key moves the size and the height by.
    private static let step = 5

    private var off: Bool { page.cursorless?.on != true }

    private var stops: [PhoneStop] {
        guard let cursorless = page.cursorless else { return [] }
        var stops = [PhoneStop(id: "hats-enabled", press: { set(["enabled"], .bool(!cursorless.on)) })]
        guard !off else { return stops }
        if let showOnStart = page.showOnStart {
            stops.append(PhoneStop(id: "hats-show-on-start", press: { set(["showOnStart"], .bool(!showOnStart.on)) }))
        }
        for item in page.colors?.items ?? [] {
            stops.append(PhoneStop(id: "hats-color-\(item.id)", press: { set(["colors", item.id], .bool(!item.on)) }))
        }
        for item in page.shapes?.items ?? [] {
            stops.append(PhoneStop(id: "hats-shape-\(item.id)", press: { set(["shapes", item.id], .bool(!item.on)) }))
        }
        if let size = page.size {
            stops.append(PhoneStop(id: "hats-size", step: { move(size, ["sizeAdjustment"], by: $0) }))
        }
        if let height = page.height {
            stops.append(PhoneStop(id: "hats-height", step: { move(height, ["verticalOffset"], by: $0) }))
        }
        if page.separators?.row != nil {
            stops.append(PhoneStop(id: "hats-separators", press: { editingSeparators = true }))
        }
        return stops
    }

    var body: some View {
        PhoneStopsPage(stops: stops, active: !editingSeparators, back: back) { ring in
            if let update = page.update {
                PhoneNoteLine(update).accessibilityIdentifier("hats-update-there")
            }
            if let cursorless = page.cursorless {
                PhoneList {
                    toggle(cursorless, id: "hats-enabled", path: ["enabled"]).phoneStop("hats-enabled", ring)
                    if let showOnStart = page.showOnStart {
                        toggle(showOnStart, id: "hats-show-on-start", path: ["showOnStart"]).disabled(off)
                            .phoneStop("hats-show-on-start", ring)
                    }
                }
            }
            if let colors = page.colors { checks(colors, kind: "color", ring: ring) }
            if let shapes = page.shapes { checks(shapes, kind: "shape", ring: ring) }
            if page.size != nil || page.height != nil {
                PhoneList {
                    if let size = page.size { percent(size, id: "hats-size", path: ["sizeAdjustment"]).phoneStop("hats-size", ring) }
                    if let height = page.height {
                        percent(height, id: "hats-height", path: ["verticalOffset"]).phoneStop("hats-height", ring)
                    }
                    if let separators = page.separators {
                        PhoneSeparatorsRow(row: separators, enabled: !off && separators.row != nil && settings.canChange
                                            && !settings.changing.contains("hats:separators"), reached: settings.canChange,
                                           editing: $editingSeparators) { typed in await settings.setSeparators(typed) }
                        .opacity(off ? 0.5 : 1).phoneStop("hats-separators", ring)
                    }
                }
            }
            PhoneProblemLine(problem: settings.problem)
        }
    }

    private func toggle(_ row: PhoneKeyboardPage.Switch, id: String, path: [String]) -> some View {
        HStack(alignment: .center, spacing: PhoneTheme.space3) {
            words(row.title, row.description)
            Spacer(minLength: 0)
            Toggle(row.title, isOn: Binding(get: { row.on }, set: { set(path, .bool($0)) }))
                .labelsHidden().tint(PhoneTheme.accent)
                .disabled(!settings.canChange || settings.changing.contains(key(path)))
                .accessibilityIdentifier(id)
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }

    private func checks(_ group: PhoneKeyboardPage.Checks, kind: String, ring: PhoneStopRing) -> some View {
        VStack(alignment: .leading, spacing: PhoneTheme.space2) {
            PhoneSectionLabel(group.title)
            PhoneNoteLine(group.description, color: PhoneTheme.secondary)
            PhoneList {
                ForEach(group.items) { item in
                    let path = [kind == "color" ? "colors" : "shapes", item.id]
                    Button { set(path, .bool(!item.on)) } label: {
                        HStack(spacing: PhoneTheme.space3) {
                            Text(item.word).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
                            Spacer(minLength: 0)
                            if item.on { Image(systemName: "checkmark").foregroundStyle(PhoneTheme.accent) }
                        }
                        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(off || !settings.canChange || settings.changing.contains(key(path)))
                    .accessibilityAddTraits(item.on ? .isSelected : [])
                    .accessibilityIdentifier("hats-\(kind)-\(item.id)")
                    .phoneStop("hats-\(kind)-\(item.id)", ring)
                }
            }
        }
        .opacity(off ? 0.5 : 1)
    }

    private func percent(_ row: PhoneKeyboardPage.Percent, id: String, path: [String]) -> some View {
        HStack(alignment: .center, spacing: PhoneTheme.space3) {
            words(row.title, row.description)
            Spacer(minLength: 0)
            Text(verbatim: "\(row.value)%").font(PhoneFont.data).foregroundStyle(PhoneTheme.text).monospacedDigit()
                .accessibilityHidden(true)
            Stepper(row.title, value: Binding(get: { row.value }, set: { set(path, .number(Double($0))) }),
                    in: row.min...row.max, step: Self.step)
                .labelsHidden()
                .disabled(off || !settings.canChange || settings.changing.contains(key(path)))
                .accessibilityValue(Text(verbatim: "\(row.value)%"))
                .accessibilityIdentifier(id)
        }
        .padding(.horizontal, PhoneTheme.space4).padding(.vertical, PhoneTheme.space3)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .opacity(off ? 0.5 : 1)
    }

    private func words(_ title: String, _ description: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(PhoneFont.body).foregroundStyle(PhoneTheme.text)
            Text(description).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func key(_ path: [String]) -> String { "hats:" + path.joined(separator: ".") }

    private func move(_ row: PhoneKeyboardPage.Percent, _ path: [String], by direction: Int) {
        let next = min(row.max, max(row.min, row.value + direction * Self.step))
        if next != row.value { set(path, .number(Double(next))) }
    }

    private func set(_ path: [String], _ value: PhoneJSON) {
        guard settings.canChange, !settings.changing.contains(key(path)) else { return }
        Task { await settings.setHats(path, value) }
    }
}
