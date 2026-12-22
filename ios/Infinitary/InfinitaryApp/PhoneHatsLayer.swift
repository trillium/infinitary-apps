import InfinitaryKit
import SwiftUI

/// What the hats' own window draws (docs/hats.md, "On the iPhone"): each hat over its letter, the word a take lit, and
/// hat mode's line with its legend. The window takes no touch, so the app under it works as if it were not there.
struct PhoneHatsLayer: View {
    let hats: PhoneHats

    var body: some View {
        ZStack(alignment: .top) {
            ZStack(alignment: .topLeading) {
                Color.clear
                ForEach(hats.placed) { placed in
                    PhoneHatMark(placed: placed)
                }
                if let lit = hats.lit {
                    RoundedRectangle(cornerRadius: 4)
                        .fill(PhoneTheme.accent.opacity(0.2))
                        .overlay(RoundedRectangle(cornerRadius: 4).stroke(PhoneTheme.accent, lineWidth: 2))
                        .frame(width: lit.width + 4, height: lit.height + 4)
                        .position(x: lit.midX, y: lit.midY)
                }
            }
            .ignoresSafeArea()
            if hats.taking != nil || hats.notice != nil {
                PhoneHatsStatusLine(hats: hats)
                    .padding(.top, PhoneTheme.space2)
                    .padding(.horizontal, PhoneTheme.space4)
            }
        }
        // The hats mark letters the app already reads aloud; VoiceOver work on the phone waits for its own ask.
        .accessibilityHidden(true)
        .allowsHitTesting(false)
    }
}

private struct PhoneHatMark: View {
    let placed: PhoneHats.Placed

    var body: some View {
        let shape = PhoneHatShape(name: placed.hat.shape)
        let width = placed.size
        let height = placed.size * 0.7
        shape
            .fill(Color(uiColor: PhoneHatColors.color(placed.hat.color)), style: FillStyle(eoFill: true))
            // The window draws a thin ring of the page's own colour round the hats its shape does not cut, so they
            // stand off the words under them; a clipped shape loses that ring there too.
            .background(shape.outlined ? AnyView(shape.stroke(PhoneTheme.background.opacity(0.7), lineWidth: 2)) : AnyView(EmptyView()))
            .frame(width: width, height: height)
            // As the window places it: its top a hat's size and its lift above the top of the letter.
            .position(x: placed.center.x, y: placed.center.y - placed.size - placed.lift + height / 2)
    }
}

/// The shapes Cursorless draws, as the window's clip paths draw them (src/renderer/src/hats/hats.css).
struct PhoneHatShape: Shape {
    let name: String

    /// The pill, curve and eye are rounded boxes the window does not clip, so its ring shows round them alone.
    var outlined: Bool { Self.polygons[name] == nil && !["frame", "hole"].contains(name) }

    private static let polygons: [String: [(CGFloat, CGFloat)]] = [
        "bolt": [(0.6, 0), (0.1, 0.6), (0.45, 0.6), (0.35, 1), (0.9, 0.35), (0.55, 0.35)],
        "fox": [(0, 1), (0, 0), (0.35, 0.4), (0.65, 0.4), (1, 0), (1, 1)],
        "play": [(0, 0), (1, 0.5), (0, 1)],
        "wing": [(0, 1), (0, 0), (1, 0.4), (1, 1)],
        "ex": [(0.15, 0), (0.5, 0.35), (0.85, 0), (1, 0.15), (0.65, 0.5), (1, 0.85), (0.85, 1), (0.5, 0.65),
               (0.15, 1), (0, 0.85), (0.35, 0.5), (0, 0.15)],
        "crosshairs": [(0.4, 0), (0.6, 0), (0.6, 0.4), (1, 0.4), (1, 0.6), (0.6, 0.6), (0.6, 1), (0.4, 1), (0.4, 0.6),
                       (0, 0.6), (0, 0.4), (0.4, 0.4)],
    ]

    func path(in rect: CGRect) -> Path {
        func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.minX + x * rect.width, y: rect.minY + y * rect.height) }
        func inner(_ from: CGFloat, _ to: CGFloat) -> CGRect {
            CGRect(origin: at(from, from), size: CGSize(width: (to - from) * rect.width, height: (to - from) * rect.height))
        }
        if let points = Self.polygons[name] {
            var path = Path()
            path.addLines(points.map { at($0.0, $0.1) })
            path.closeSubpath()
            return path
        }
        switch name {
        case "frame":
            var path = Path(rect)
            path.addRect(inner(0.25, 0.75))
            return path
        case "hole":
            var path = Capsule().path(in: rect)
            path.addRect(inner(0.3, 0.7))
            return path
        case "curve":
            // border-radius: 100% 100% 0 0, which the browser scales to a half ellipse over a flat foot.
            var path = Path()
            path.move(to: at(0, 1))
            path.addCurve(to: at(0.5, 0), control1: at(0, 0.45), control2: at(0.225, 0))
            path.addCurve(to: at(1, 1), control1: at(0.775, 0), control2: at(1, 0.45))
            path.closeSubpath()
            return path
        case "eye":
            // border-radius: 100% 0, two opposite corners each a quarter ellipse the size of the box.
            var path = Path()
            path.move(to: at(0, 1))
            path.addCurve(to: at(1, 0), control1: at(0, 0.45), control2: at(0.55, 0))
            path.addCurve(to: at(0, 1), control1: at(1, 0.55), control2: at(0.45, 1))
            path.closeSubpath()
            return path
        default:
            return Capsule().path(in: rect)
        }
    }
}

private struct PhoneHatsStatusLine: View {
    let hats: PhoneHats

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(hats.notice ?? hats.status?.line ?? "")
                .font(PhoneFont.summary)
                .foregroundStyle(PhoneTheme.text)
            if hats.taking != nil, let legend = hats.status?.legend, !legend.isEmpty {
                PhoneHatsLegend(items: legend)
            }
        }
        .padding(.vertical, PhoneTheme.space2)
        .padding(.horizontal, PhoneTheme.space4)
        .background(PhoneTheme.surface, in: RoundedRectangle(cornerRadius: PhoneTheme.controlRadius))
        .overlay(RoundedRectangle(cornerRadius: PhoneTheme.controlRadius).stroke(PhoneTheme.line, lineWidth: 1))
    }
}

private struct PhoneHatsLegend: View {
    let items: [PhoneHatStatus.Item]

    var body: some View {
        // Wraps the way the window's flex row does.
        PhoneHatsFlow(spacing: 12, lineSpacing: 4) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                HStack(spacing: 4) {
                    Text(item.keys).font(PhoneFont.data).foregroundStyle(PhoneTheme.text)
                    Text(item.word).font(PhoneFont.caption).foregroundStyle(PhoneTheme.secondary)
                }
            }
        }
    }
}

private struct PhoneHatsFlow: Layout {
    let spacing: CGFloat
    let lineSpacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        arrange(subviews, width: proposal.width ?? .infinity).size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (index, origin) in arrange(subviews, width: bounds.width).origins.enumerated() {
            subviews[index].place(at: CGPoint(x: bounds.minX + origin.x, y: bounds.minY + origin.y), proposal: .unspecified)
        }
    }

    private func arrange(_ subviews: Subviews, width: CGFloat) -> (origins: [CGPoint], size: CGSize) {
        var origins: [CGPoint] = []
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if x > 0, x + size.width > width { x = 0; y += row + lineSpacing; row = 0 }
            origins.append(CGPoint(x: x, y: y))
            x += size.width + spacing
            row = max(row, size.height)
            widest = max(widest, x - spacing)
        }
        return (origins, CGSize(width: widest, height: y + row))
    }
}

/// The isolated phone gate's reading of the hats: each hat's word, letter, style and place, the middle of each icon the
/// reading left without hats, hat mode and the notice, which the hats journey reads from `phone-hats-probe`. Simulator
/// builds with the gate's switch only.
enum PhoneHatsProbe {
    static let on: Bool = {
        #if targetEnvironment(simulator)
        let environment = ProcessInfo.processInfo.environment
        return environment["INFINITARY_ISOLATED_PHONE_TEST"] == "1" && environment["INFINITARY_TEST_HATS_PROBE"] == "1"
        #else
        false
        #endif
    }()
}

struct PhoneHatsProbeReading: View {
    let hats: PhoneHats

    var body: some View {
        Color.clear.frame(width: 1, height: 1)
            .accessibilityElement().accessibilityIdentifier("phone-hats-probe")
            // i18n-exempt: a test probe's reading for the journey, not shown to a person
            .accessibilityLabel(reading)
            .allowsHitTesting(false)
    }

    private var reading: String {
        struct Hat: Encodable { let word: String; let grapheme: String; let style: String; let keys: String; let x: Int; let y: Int }
        struct Icon: Encodable { let x: Int; let y: Int }
        struct Reading: Encodable {
            let on: Bool; let showing: Bool; let mode: String?; let typed: String?; let line: String?; let notice: String?
            let lit: Bool; let placings: Int; let inCard: Int
            let hats: [Hat]
            let icons: [Icon]
        }
        let reading = Reading(
            on: hats.row?.enabled == true, showing: hats.showing, mode: hats.taking?.action, typed: hats.taking?.typed,
            line: hats.status?.line,
            notice: hats.notice, lit: hats.lit != nil, placings: hats.placings, inCard: hats.inCard,
            hats: hats.placed.map { Hat(word: $0.hat.word, grapheme: $0.hat.grapheme, style: $0.hat.style, keys: $0.hat.keys,
                                         x: Int($0.center.x.rounded()), y: Int($0.box.midY.rounded())) },
            icons: hats.icons.map { Icon(x: Int($0.midX.rounded()), y: Int($0.midY.rounded())) })
        return (try? String(data: JSONEncoder().encode(reading), encoding: .utf8)) ?? "{}"
    }
}
