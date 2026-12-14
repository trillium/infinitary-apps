import Foundation

/// INF-5265, the captain's approved plan on INF-5264 (docs/ios.md, "Several computers"): the phone keeps every computer
/// it joined and shows one at a time. A computer is named by its pin, the key a home keeps through a move, so joining
/// one again replaces its record rather than adding a second.
public struct PhoneKeptMacs: Equatable, Sendable {
    /// The computer the phone shows, or none before the first join.
    public private(set) var shown: JoinedMac?
    /// The other kept computers, the one shown most recently first.
    public private(set) var others: [JoinedMac]

    public init(shown: JoinedMac? = nil, others: [JoinedMac] = []) {
        self.shown = shown
        // A record saved half way through a switch can list the shown computer among the others too: shown wins.
        var seen = Set(shown.map { [$0.pin] } ?? [])
        self.others = others.filter { seen.insert($0.pin).inserted }
    }

    public var all: [JoinedMac] { (shown.map { [$0] } ?? []) + others }

    /// A computer the phone joined: it shows, the one shown before stays among the others, and a computer joined
    /// again takes the place of its old record.
    public mutating func joined(_ mac: JoinedMac) {
        let before = shown
        others.removeAll { $0.pin == mac.pin }
        shown = mac
        if let before, before.pin != mac.pin { others.insert(before, at: 0) }
    }

    @discardableResult public mutating func show(_ pin: String) -> Bool {
        if shown?.pin == pin { return true }
        guard let index = others.firstIndex(where: { $0.pin == pin }) else { return false }
        let next = others.remove(at: index)
        if let shown { others.insert(shown, at: 0) }
        shown = next
        return true
    }

    /// The shown computer's newer record, such as its new addresses; any other record is left as it is.
    public mutating func update(_ mac: JoinedMac) {
        guard shown?.pin == mac.pin else { return }
        shown = mac
    }

    /// The list with the shown computer's new details, or nil when they match what is kept: a welcome that changes
    /// nothing must not write the shared record, which a build that holds it cannot.
    public func updated(with mac: JoinedMac) -> PhoneKeptMacs? {
        guard shown?.pin == mac.pin, shown != mac else { return nil }
        var next = self; next.update(mac)
        return next
    }

    /// Forgets the shown computer: the kept computer shown most recently shows next, or none is left.
    public mutating func forgetShown() {
        shown = others.isEmpty ? nil : others.removeFirst()
    }

    /// Forgets one of the others, such as one whose record is damaged.
    public mutating func forget(other pin: String) {
        others.removeAll { $0.pin == pin }
    }
}

/// Why a build leaves the kept computers' record alone: its format is newer than this build knows, or it cannot be
/// decoded. Either way the file is never rewritten, emptied or deleted by this build, since a rewrite from here drops
/// whatever the build that wrote it kept in it (the captain's plan on FORK-479).
public enum PhoneKeptMacsHold: Equatable, Sendable { case newerFormat, undecodable }

/// What reading the record found.
public enum PhoneKeptMacsRead: Equatable, Sendable {
    /// The record this build may use and write, or no record yet.
    case usable(PhoneKeptMacs)
    /// A record this build must leave as it is. `readable` is what it could still read of a newer format, so the build
    /// connects where it can; it is nil when nothing could be read.
    case held(PhoneKeptMacsHold, readable: PhoneKeptMacs?)
}

/// A save refused because the record in place is one this build must leave.
public struct PhoneKeptMacsHeld: Error, Equatable, Sendable {
    public let hold: PhoneKeptMacsHold
    public init(hold: PhoneKeptMacsHold) { self.hold = hold }
}

/// Where the kept computers live: one record, `KeptMacs.json`, written whole at once, so a switch or a forget cut short
/// leaves the list as it was before or after, never a computer missing (the captain's pick on INF-5265's review, "Save
/// both together; older versions may not see the latest selection"). A phone that saved one computer before has only
/// `JoinedMac.json`, which is read as that computer, shown, until the first save replaces it. It is readable after the
/// first unlock and left out of backups, as the one record was.
///
/// FORK-479: the record carries a `format` number, which is 1 here and absent from a record written before it. A build
/// that shares the record with another (`protectsRecord`) never replaces one it cannot decode or one of a newer format,
/// and a new field in the record raises the number, since an older build's rewrite drops fields it does not know.
public struct PhoneKeptMacsFiles: Sendable {
    public static let currentFormat = 1

    public let url: URL
    public let legacyURL: URL

    /// Where a save writes the new list before it replaces the old one: a folder left out of backups.
    public let stagingURL: URL

    /// True where another build reads the same record, so a save checks first that it is one this build may replace.
    public let protectsRecord: Bool

    public init(folder: URL, protectsRecord: Bool = false) {
        url = folder.appendingPathComponent("KeptMacs.json")
        stagingURL = folder.appendingPathComponent("KeptMacsStaging", isDirectory: true)
        legacyURL = folder.appendingPathComponent("JoinedMac.json")
        self.protectsRecord = protectsRecord
    }

    private struct Record: Codable {
        var format: Int?
        var shown: JoinedMac?
        var others: [JoinedMac]
    }

    private struct FormatProbe: Decodable { var format: Int? }

    /// True once a record exists, readable or not: the place is filled.
    public var exists: Bool { FileManager.default.fileExists(atPath: url.path) || FileManager.default.fileExists(atPath: legacyURL.path) }

    /// Reads the record, naming one this build must leave instead of throwing it as damage. A file that cannot be read
    /// at all (locked before first unlock) still throws, which is no verdict on its content.
    public func load() throws -> PhoneKeptMacsRead {
        if FileManager.default.fileExists(atPath: url.path) {
            let data = try Data(contentsOf: url)
            guard let probe = try? JSONDecoder().decode(FormatProbe.self, from: data) else {
                return .held(.undecodable, readable: nil)
            }
            let record = try? JSONDecoder().decode(Record.self, from: data)
            if let format = probe.format, format > Self.currentFormat {
                return .held(.newerFormat, readable: record.map { PhoneKeptMacs(shown: $0.shown, others: $0.others) })
            }
            guard let record else { return .held(.undecodable, readable: nil) }
            return .usable(PhoneKeptMacs(shown: record.shown, others: record.others))
        }
        guard FileManager.default.fileExists(atPath: legacyURL.path) else { return .usable(PhoneKeptMacs()) }
        guard let mac = try? JSONDecoder().decode(JoinedMac.self, from: Data(contentsOf: legacyURL)) else {
            return .held(.undecodable, readable: nil)
        }
        return .usable(PhoneKeptMacs(shown: mac))
    }

    /// The list, or a thrown decoding error for a record this build must leave, as a build before the format read it.
    public func read() throws -> PhoneKeptMacs {
        switch try load() {
        case .usable(let kept): return kept
        case .held(_, let readable): if let readable { return readable }; throw CocoaError(.fileReadCorruptFile)
        }
    }

    /// Writes the whole list at once, then lets go of the one record from before, which this list now holds. The new
    /// list is written in a staging folder beside it, left out of backups before anything is written there, protected
    /// and left out of backups itself, and only then renamed over the list, so no copy of the list is ever one a backup
    /// may take (INF-5265's review); a stage a stopped save left behind is removed by the next save. The rename is the
    /// save: once it lands, it throws no more, so a caller never keeps the list from before while the next launch
    /// reads this one. Removing the record from before is tried again on each save, and it is never read once this
    /// one exists.
    ///
    /// `onlyIfAbsent` is the first open's copy: it never replaces a record another build wrote in the meantime.
    public func save(_ kept: PhoneKeptMacs, onlyIfAbsent: Bool = false) throws {
        if protectsRecord, !onlyIfAbsent, case .held(let hold, _) = try load() { throw PhoneKeptMacsHeld(hold: hold) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        var stages = stagingURL
        try FileManager.default.createDirectory(at: stages, withIntermediateDirectories: true)
        var excluded = URLResourceValues(); excluded.isExcludedFromBackup = true
        try stages.setResourceValues(excluded)
        for left in (try? FileManager.default.contentsOfDirectory(at: stages, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: left)
        }
        var staged = stages.appendingPathComponent("\(UUID().uuidString).json")
        do {
            try JSONEncoder().encode(Record(format: Self.currentFormat, shown: kept.shown, others: kept.others))
                .write(to: staged, options: [.withoutOverwriting, .completeFileProtectionUntilFirstUserAuthentication])
            try staged.setResourceValues(excluded)
            // RENAME_EXCL refuses to land on a record that is already there, so a copy never overwrites a filled place.
            let renamed = onlyIfAbsent ? renamex_np(staged.path, url.path, UInt32(RENAME_EXCL)) : rename(staged.path, url.path)
            guard renamed == 0 else { throw CocoaError(.fileWriteUnknown) }
        } catch {
            try? FileManager.default.removeItem(at: staged)
            throw error
        }
        try? FileManager.default.removeItem(at: legacyURL)
    }
}
