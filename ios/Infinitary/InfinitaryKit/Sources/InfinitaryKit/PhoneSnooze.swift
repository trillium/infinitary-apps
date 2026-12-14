import Foundation

/// Snooze on the phone (docs/card-threads.md, "Snooze"): the same clocks as `src/shared/cardSnooze.ts`,
/// copied into `PhoneSnoozeClock` by `scripts/generate-phone-contract.ts`. The phone asks in its own time zone.
public enum PhoneSnooze {
    public enum Choice: String, Sendable, CaseIterable {
        case hour, tonight, tomorrow
    }

    /// A hold this long opens the time menu, the same wait as the Mac's minus (`HOLD_MS`).
    public static let holdSeconds: Double = 0.5

    public static var zone: String { TimeZone.current.identifier }

    /// An older home, a past card, an ended card and a phone that cannot change show no Snooze.
    public static func canOpen(homeLists: Bool, past: Bool, ended: Bool, canChange: Bool) -> Bool {
        homeLists && !past && !ended && canChange
    }

    public static func offered(now: Double, zone: TimeZone) -> [Choice] {
        guard let hour = wall(now, zone: zone)?.hour else { return [.hour, .tomorrow] }
        let tonight = hour >= PhoneSnoozeClock.dayTurnsAt && hour < PhoneSnoozeClock.tonightOfferedBefore
        return Choice.allCases.filter { $0 != .tonight || tonight }
    }

    public static func at(_ choice: Choice, now: Double, zone: TimeZone) -> Double? {
        if choice == .hour { return now + PhoneSnoozeClock.hourMs }
        guard offered(now: now, zone: zone).contains(choice), let today = wall(now, zone: zone) else { return nil }
        if choice == .tonight {
            return instant(year: today.year, month: today.month, day: today.day, hour: PhoneSnoozeClock.tonightAt, minute: 0, zone: zone)
        }
        guard let shifted = wall(now - Double(PhoneSnoozeClock.dayTurnsAt) * PhoneSnoozeClock.hourMs, zone: zone) else { return nil }
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let day = utc.date(from: DateComponents(year: shifted.year, month: shifted.month, day: shifted.day)),
              let next = utc.date(byAdding: .day, value: 1, to: day) else { return nil }
        let parts = utc.dateComponents([.year, .month, .day], from: next)
        guard let year = parts.year, let month = parts.month, let day = parts.day else { return nil }
        return instant(year: year, month: month, day: day, hour: PhoneSnoozeClock.tomorrowAt, minute: 0, zone: zone)
    }

    /// The clock today, the weekday within a week, the date beyond it, as the Mac's `snoozedUntilWords`.
    public static func when(_ until: Double, now: Double, zone: TimeZone, locale: Locale) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let start = calendar.startOfDay(for: Date(timeIntervalSince1970: now / 1000))
        let dayEnd = start.addingTimeInterval(24 * 3600).timeIntervalSince1970 * 1000
        let weekEnd = start.addingTimeInterval(6 * 24 * 3600).timeIntervalSince1970 * 1000
        let date = Date(timeIntervalSince1970: until / 1000)
        let style = Date.FormatStyle(date: .omitted, time: .omitted, locale: locale, timeZone: zone)
        if until < dayEnd {
            return date.formatted(style.hour().minute())
        }
        if until < weekEnd {
            return date.formatted(style.weekday(.abbreviated).hour().minute())
        }
        return date.formatted(style.month(.abbreviated).day().hour().minute())
    }

    /// The record's Cards line, or nil when the card is not snoozed so the caller keeps Put aside or On stage.
    public static func recordLine(minimized: Bool, until: Double?, now: Double, zone: TimeZone, locale: Locale) -> String? {
        guard minimized, let until else { return nil }
        return PhoneMessages.uiCardSnoozedUntil(when: when(until, now: now, zone: zone, locale: locale))
    }

    public static func request(card: String, choice: Choice, zone: String) -> [PhoneJSON] {
        [.string(card), .object(["choice": .string(choice.rawValue), "zone": .string(zone)])]
    }

    private struct Wall { let year: Int; let month: Int; let day: Int; let hour: Int; let minute: Int }

    private static func wall(_ ms: Double, zone: TimeZone) -> Wall? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: Date(timeIntervalSince1970: ms / 1000))
        guard let year = parts.year, let month = parts.month, let day = parts.day, let hour = parts.hour, let minute = parts.minute else { return nil }
        return Wall(year: year, month: month, day: day, hour: hour, minute: minute)
    }

    /// The instant a wall clock reads in `zone`. The offset at the first guess can differ across a clock change, so it is read twice.
    private static func instant(year: Int, month: Int, day: Int, hour: Int, minute: Int, zone: TimeZone) -> Double? {
        var utc = Calendar(identifier: .gregorian)
        utc.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let asDate = utc.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)) else { return nil }
        let asUtc = asDate.timeIntervalSince1970 * 1000
        var guess = asUtc
        for _ in 0..<2 {
            guard let read = wall(guess, zone: zone),
                  let readDate = utc.date(from: DateComponents(year: read.year, month: read.month, day: read.day, hour: read.hour, minute: read.minute)) else { return nil }
            guess += asUtc - readDate.timeIntervalSince1970 * 1000
        }
        return guess
    }
}
