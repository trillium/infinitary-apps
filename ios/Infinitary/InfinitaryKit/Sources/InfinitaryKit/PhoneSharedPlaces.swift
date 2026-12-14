import Foundation
import InfinitaryGlance

/// FORK-479 (docs/ios.md, "One shared place for the stable and the alpha"): where the fork's stable and alpha builds keep
/// what they share, and the one-time copy that fills it from a build's own places.
///
/// The kept computers and the trusted homes live in the shared app group's folder; the phone key, the key for joining
/// by address and the Secrets approval key live in the shared Keychain group (`SharedPasswordKeychain`). A build with no
/// shared group, such as the App Store app, keeps its own places and never reaches this.
public struct PhoneSharedPlaces: Sendable {
    public let shared: URL
    public let own: URL

    public init(shared: URL, own: URL) { self.shared = shared; self.own = own }

    /// The shared folder of `variant`, or nil where the build shares nothing or its app group is not on this build
    /// (a package test on a Mac, or a build signed without the group), so it keeps its own places rather than none.
    public static func sharedFolder(for variant: PhoneVariant) -> URL? {
        guard let group = variant.sharedAppGroup else { return nil }
        return FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    }

    public static let trustedHomesName = "TrustedHomes.json"

    public var sharedKept: PhoneKeptMacsFiles { PhoneKeptMacsFiles(folder: shared, protectsRecord: true) }
    public var ownKept: PhoneKeptMacsFiles { PhoneKeptMacsFiles(folder: own) }
    public var sharedTrusted: URL { shared.appendingPathComponent(Self.trustedHomesName) }
    public var ownTrusted: URL { own.appendingPathComponent(Self.trustedHomesName) }

    /// What the first open copied.
    public struct Copied: Equatable, Sendable {
        public var keptMacs = false
        public var trustedHomes = false
    }

    /// The first open of a build that shares: where a shared place is empty and the build's own place holds something, the
    /// build's own copy goes there; where the shared place is filled, it is used as it is, never merged or replaced. The
    /// build's own files are never deleted or changed, so an update that goes back to an older build finds them.
    /// A record the build cannot decode is not copied, and the copy never replaces a record another build wrote at the
    /// same moment (`save(onlyIfAbsent:)`, and a copy that fails when the place is filled).
    @discardableResult public func copyOwnIntoEmptyPlaces() throws -> Copied {
        var copied = Copied()
        try FileManager.default.createDirectory(at: shared, withIntermediateDirectories: true)

        let sharedKept = self.sharedKept
        if !sharedKept.exists, case .usable(let kept) = try ownKept.load(), !kept.all.isEmpty {
            do { try sharedKept.save(kept, onlyIfAbsent: true); copied.keptMacs = true }
            catch { if !sharedKept.exists { throw error } }
        }

        if !FileManager.default.fileExists(atPath: sharedTrusted.path), FileManager.default.fileExists(atPath: ownTrusted.path),
           (try? JSONDecoder().decode(TrustedHomes.self, from: Data(contentsOf: ownTrusted))) != nil {
            do {
                try FileManager.default.copyItem(at: ownTrusted, to: sharedTrusted)
                #if os(iOS)
                try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: sharedTrusted.path)
                #endif
                copied.trustedHomes = true
            } catch { if !FileManager.default.fileExists(atPath: sharedTrusted.path) { throw error } }
        }
        return copied
    }
}
