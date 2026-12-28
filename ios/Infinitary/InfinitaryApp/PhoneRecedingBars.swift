import InfinitaryKit
import SwiftUI

/// Whether a finger, or the fling it left, moves the shown card's scroller now. A plain class, so a scroll's starts and
/// stops redraw nothing: the card pane re-runs its whole body on a change of its own state (INF-7482).
@MainActor final class PhoneScrollTouch {
    var byPerson = false

    func phase(_ phase: ScrollPhase) { byPerson = phase == .interacting || phase == .decelerating }
}

extension View {
    /// FORK-734: the shown card's scroller tells Home how the person scrolls it, which takes the top bar, the arrows and
    /// the message box away or brings them back (`PhoneBarsRecede`). A card beside the shown one passes no touch and
    /// tells nothing; the modifier stays on it, so a page turn that makes it the shown card keeps its scroller.
    func phoneReadsBars(_ scroller: String, touch: PhoneScrollTouch?) -> some View {
        modifier(PhoneBarsReading(scroller: scroller, touch: touch))
    }

    /// FORK-734: stands back while `away`, kept in place so a draft, a scroll and its keys stay, with no room, touch or
    /// reading of its own.
    func phoneStandsBack(_ away: Bool) -> some View {
        frame(height: away ? 0 : nil, alignment: .top)
            .opacity(away ? 0 : 1).allowsHitTesting(!away).accessibilityHidden(away)
    }
}

private struct PhoneBarsReading: ViewModifier {
    let scroller: String
    let touch: PhoneScrollTouch?
    @Environment(PhoneMessageContext.self) private var messageContext

    func body(content: Content) -> some View {
        content.onScrollGeometryChange(for: PhoneBarsRecede.Reading.self) { geometry in
            // The scroller runs under the top bar, which its top inset leaves out, so 0 is the content's own top.
            let insets = geometry.contentInsets.top + geometry.contentInsets.bottom
            return PhoneBarsRecede.Reading(scroller: scroller, offset: geometry.contentOffset.y + geometry.contentInsets.top,
                                           limit: geometry.contentSize.height + insets - geometry.containerSize.height,
                                           room: geometry.containerSize.height, byPerson: false)
        } action: { _, reading in
            guard let touch else { return }
            var reading = reading
            reading.byPerson = touch.byPerson
            messageContext.readBars(reading)
        }
    }
}
