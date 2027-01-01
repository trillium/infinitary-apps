import CryptoKit
import Foundation
import Security
import Testing
@testable import InfinitaryGlance
@testable import InfinitaryKit

/// FORK-479, the captain's ask "a stable and a alpha, that pull from the same data pools and connections" (docs/ios.md,
/// "One shared place for the stable and the alpha"): the shared record's format number, the first open's copy into the
/// shared places, and the keychain records both builds read.
struct PhoneSharedPlacesTests {
    private let studio = JoinedMac(addresses: ["100.82.4.17:47120"], pin: "c2VwYXJhdGUtc3R1ZGlvLXBpbg", deviceID: "phone-on-studio", name: "Personal server")
    private let office = JoinedMac(addresses: ["10.20.1.9:47120"], pin: "c2VwYXJhdGUtb2ZmaWNlLXBpbg", deviceID: "phone-on-office", name: "Work computer")

    private func folder() -> URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("shared-\(UUID().uuidString)", isDirectory: true)
    }

    private func places() -> PhoneSharedPlaces { PhoneSharedPlaces(shared: folder(), own: folder()) }

    private func clean(_ places: PhoneSharedPlaces) {
        try? FileManager.default.removeItem(at: places.shared); try? FileManager.default.removeItem(at: places.own)
    }

    private func bytes(_ url: URL) throws -> Data { try Data(contentsOf: url) }

    // MARK: the format number

    @Test func aSavedRecordCarriesTheFormatAndOneWithoutItIsStillRead() throws {
        let place = folder(); defer { try? FileManager.default.removeItem(at: place) }
        let files = PhoneKeptMacsFiles(folder: place, protectsRecord: true)
        try files.save(PhoneKeptMacs(shown: studio, others: [office]))
        let saved = try #require(JSONSerialization.jsonObject(with: bytes(files.url)) as? [String: Any])
        #expect(saved["format"] as? Int == PhoneKeptMacsFiles.currentFormat)
        #expect(try files.load() == .usable(PhoneKeptMacs(shown: studio, others: [office])))

        // The record a build before the number wrote has none: it reads, and the next save adds it.
        let before = Data("{\"shown\": \(String(decoding: try JSONEncoder().encode(studio), as: UTF8.self)), \"others\": []}".utf8)
        try before.write(to: files.url)
        #expect(try files.load() == .usable(PhoneKeptMacs(shown: studio)))
    }

    @Test func aNewerFormatConnectsWhereItCanAndIsNeverRewritten() throws {
        let place = folder(); defer { try? FileManager.default.removeItem(at: place) }
        let files = PhoneKeptMacsFiles(folder: place, protectsRecord: true)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        // A newer build's record: a format this build does not know and a field it has never heard of.
        let newer = """
        {"format": \(PhoneKeptMacsFiles.currentFormat + 1), "shown": \(String(decoding: try JSONEncoder().encode(studio), as: UTF8.self)),
         "others": [], "pinnedFirst": ["c2VwYXJhdGUtc3R1ZGlvLXBpbg"]}
        """
        try Data(newer.utf8).write(to: files.url)
        let before = try bytes(files.url)

        #expect(try files.load() == .held(.newerFormat, readable: PhoneKeptMacs(shown: studio)))
        // Join, forget and switch all save: each is refused, and the file stays byte for byte as the newer build left it.
        #expect(throws: PhoneKeptMacsHeld(hold: .newerFormat)) { try files.save(PhoneKeptMacs(shown: office)) }
        #expect(throws: PhoneKeptMacsHeld(hold: .newerFormat)) { try files.save(PhoneKeptMacs()) }
        #expect(try bytes(files.url) == before)
        let stages = (try? FileManager.default.contentsOfDirectory(atPath: files.stagingURL.path)) ?? []
        #expect(stages.isEmpty)
    }

    @Test func aRecordItCannotDecodeIsLeftAsItIsInsteadOfForgotten() throws {
        let place = folder(); defer { try? FileManager.default.removeItem(at: place) }
        let files = PhoneKeptMacsFiles(folder: place, protectsRecord: true)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        // A newer format whose computers this build cannot read at all, and plain damage.
        for text in ["{\"format\": 99, \"shown\": {\"unknown\": true}, \"others\": []}", "{ not json"] {
            try Data(text.utf8).write(to: files.url)
            let read = try files.load()
            guard case .held(_, let readable) = read else { Issue.record("Expected a held record for \(text)"); continue }
            #expect(readable == nil)
            #expect(throws: PhoneKeptMacsHeld.self) { try files.save(PhoneKeptMacs(shown: studio)) }
            #expect(try bytes(files.url) == Data(text.utf8))
        }
    }

    @Test func aBuildThatSharesNothingStillReplacesWhatItCannotRead() throws {
        // The App Store app keeps its own record alone, so nothing else reads what it replaces.
        let place = folder(); defer { try? FileManager.default.removeItem(at: place) }
        let files = PhoneKeptMacsFiles(folder: place)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        try Data("{ not json".utf8).write(to: files.url)
        try files.save(PhoneKeptMacs(shown: studio))
        #expect(try files.read() == PhoneKeptMacs(shown: studio))
    }

    // MARK: the first open

    @Test func anEmptySharedPlaceTakesTheBuildsOwnKeptComputersAndTrustedHomesAndTheOwnStayPut() throws {
        let places = places(); defer { clean(places) }
        try places.ownKept.save(PhoneKeptMacs(shown: studio, others: [office]))
        var homes = TrustedHomes()
        homes.keys["100.82.4.17:22"] = SSHHostKey(line: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHostKeyForTheTest")
        try FileManager.default.createDirectory(at: places.own, withIntermediateDirectories: true)
        try JSONEncoder().encode(homes).write(to: places.ownTrusted)
        let ownBefore = try bytes(places.ownKept.url), trustedBefore = try bytes(places.ownTrusted)

        let copied = try places.copyOwnIntoEmptyPlaces()

        #expect(copied == PhoneSharedPlaces.Copied(keptMacs: true, trustedHomes: true))
        #expect(try places.sharedKept.load() == .usable(PhoneKeptMacs(shown: studio, others: [office])))
        #expect(try bytes(places.sharedTrusted) == trustedBefore)
        // Never deleting its own: a later build that reads its own places finds them as they were.
        #expect(try bytes(places.ownKept.url) == ownBefore)
        #expect(try bytes(places.ownTrusted) == trustedBefore)
        // A second open copies nothing more.
        #expect(try places.copyOwnIntoEmptyPlaces() == PhoneSharedPlaces.Copied())
    }

    @Test func aFilledSharedPlaceIsUsedAsItIsAndNeverMergedWithTheOwn() throws {
        let places = places(); defer { clean(places) }
        try places.ownKept.save(PhoneKeptMacs(shown: studio))
        try places.sharedKept.save(PhoneKeptMacs(shown: office))
        try FileManager.default.createDirectory(at: places.own, withIntermediateDirectories: true)
        try JSONEncoder().encode(TrustedHomes()).write(to: places.ownTrusted)
        let sharedTrusted = Data("{\"keys\":{}}".utf8)
        try sharedTrusted.write(to: places.sharedTrusted)

        #expect(try places.copyOwnIntoEmptyPlaces() == PhoneSharedPlaces.Copied())
        #expect(try places.sharedKept.load() == .usable(PhoneKeptMacs(shown: office)))
        #expect(try bytes(places.sharedTrusted) == sharedTrusted)
    }

    @Test func aFilledSharedRecordTheBuildCannotReadIsNotCopiedOver() throws {
        let places = places(); defer { clean(places) }
        try places.ownKept.save(PhoneKeptMacs(shown: studio))
        try FileManager.default.createDirectory(at: places.shared, withIntermediateDirectories: true)
        let newer = Data("{\"format\": 99, \"shown\": null, \"others\": []}".utf8)
        try newer.write(to: places.sharedKept.url)

        #expect(try places.copyOwnIntoEmptyPlaces() == PhoneSharedPlaces.Copied())
        #expect(try bytes(places.sharedKept.url) == newer)
    }

    @Test func aDamagedOwnRecordIsNotCopiedIntoTheSharedPlace() throws {
        let places = places(); defer { clean(places) }
        try FileManager.default.createDirectory(at: places.own, withIntermediateDirectories: true)
        try Data("{ not json".utf8).write(to: places.ownKept.url)
        try Data("not trusted homes".utf8).write(to: places.ownTrusted)

        #expect(try places.copyOwnIntoEmptyPlaces() == PhoneSharedPlaces.Copied())
        #expect(!places.sharedKept.exists)
        #expect(!FileManager.default.fileExists(atPath: places.sharedTrusted.path))
    }

    @Test func aBuildThatSavedOneComputerBeforeGivesItsOldRecordToTheSharedList() throws {
        let places = places(); defer { clean(places) }
        try FileManager.default.createDirectory(at: places.own, withIntermediateDirectories: true)
        try JSONEncoder().encode(studio).write(to: places.ownKept.legacyURL)

        try places.copyOwnIntoEmptyPlaces()
        #expect(try places.sharedKept.load() == .usable(PhoneKeptMacs(shown: studio)))
        #expect(FileManager.default.fileExists(atPath: places.ownKept.legacyURL.path))
    }

    @Test func aCopyNeverReplacesARecordTheOtherBuildWroteFirst() throws {
        let place = folder(); defer { try? FileManager.default.removeItem(at: place) }
        let files = PhoneKeptMacsFiles(folder: place, protectsRecord: true)
        try files.save(PhoneKeptMacs(shown: office))
        #expect(throws: (any Error).self) { try files.save(PhoneKeptMacs(shown: studio), onlyIfAbsent: true) }
        #expect(try files.load() == .usable(PhoneKeptMacs(shown: office)))
    }

    // MARK: the keychain

    /// A Keychain that answers with its own statuses, as `DeviceKeychain` does, keeping one record per group.
    final class Groups: @unchecked Sendable {
        var records: [String: Data] = [:]
        var refuseAdds: OSStatus?
    }

    struct Group: ApprovalKeychain {
        let name: String
        let groups: Groups
        func copy() -> (OSStatus, Data?) {
            groups.records[name].map { (errSecSuccess, $0) } ?? (errSecItemNotFound, nil)
        }
        func add(_ record: Data, accessible: CFString) -> OSStatus {
            if let refused = groups.refuseAdds, name == "shared" { return refused }
            if groups.records[name] != nil { return errSecDuplicateItem }
            groups.records[name] = record
            return errSecSuccess
        }
        func update(_ record: Data, accessible: CFString) -> OSStatus {
            guard groups.records[name] != nil else { return errSecItemNotFound }
            groups.records[name] = record
            return errSecSuccess
        }
    }

    private func keychain(_ groups: Groups) -> SharedPasswordKeychain<Group> {
        SharedPasswordKeychain(shared: Group(name: "shared", groups: groups), own: Group(name: "own", groups: groups),
                               accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly)
    }

    @Test func aRecordOnlyTheOwnGroupHoldsIsCopiedUpAndTheOwnCopyStays() {
        let groups = Groups(); groups.records["own"] = Data("key".utf8)
        let (status, record) = keychain(groups).copy()
        #expect(status == errSecSuccess && record == Data("key".utf8))
        #expect(groups.records["shared"] == Data("key".utf8))
        #expect(groups.records["own"] == Data("key".utf8))
    }

    @Test func theSharedRecordWinsOverTheOwnWhenBothExist() {
        let groups = Groups(); groups.records["own"] = Data("own".utf8); groups.records["shared"] = Data("shared".utf8)
        #expect(keychain(groups).copy().1 == Data("shared".utf8))
        #expect(groups.records["own"] == Data("own".utf8))
    }

    @Test func noRecordAnywhereIsNotFoundAndAWriteGoesToTheSharedGroup() {
        let groups = Groups()
        let store = keychain(groups)
        #expect(store.copy().0 == errSecItemNotFound)
        #expect(store.add(Data("new".utf8), accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly) == errSecSuccess)
        #expect(groups.records["shared"] == Data("new".utf8) && groups.records["own"] == nil)
    }

    @Test func aCopyThatCannotBeSavedLeavesTheBuildOnItsOwnRecordInsteadOfMakingASecondKey() {
        let groups = Groups(); groups.records["own"] = Data("key".utf8); groups.refuseAdds = errSecMissingEntitlement
        let (status, record) = keychain(groups).copy()
        #expect(status == errSecSuccess && record == Data("key".utf8))
        #expect(groups.records["shared"] == nil)
    }

    @Test func replacingARecordOnlyTheOwnGroupHeldWritesItToTheSharedGroup() {
        let groups = Groups(); groups.records["own"] = Data("old".utf8)
        let store = keychain(groups)
        #expect(store.update(Data("new".utf8), accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly) == errSecSuccess)
        #expect(groups.records["shared"] == Data("new".utf8) && groups.records["own"] == Data("old".utf8))
    }

    @Test func bothBuildsSignInWithTheSameAddressKeyAndTheSecondOpensWithNoNewKey() throws {
        // The alpha made its key in its own group before sharing; the stable, opened later, finds the same key.
        let groups = Groups()
        let alphaBefore = try PhoneSSHKey.loadOrCreate(in: Group(name: "own", groups: groups), enclave: false)
        let alphaShared = try PhoneSSHKey.loadOrCreate(in: keychain(groups), enclave: false)
        let stable = try PhoneSSHKey.loadOrCreate(in: keychain(groups), enclave: false)
        #expect(alphaShared.line == alphaBefore.line && stable.line == alphaBefore.line)
    }

    @Test func theSharedGroupsAreNamedFromTheBuildsSettings() {
        let stable = PhoneVariant(info: ["InfinitaryKeychainPrefix": "85PWBA3B59.", "InfinitaryBaseID": "com.trillium.infinitary.stable",
                                         "InfinitaryLinkScheme": "infinitary-stable", "InfinitaryPushes": "COMPUTER",
                                         "InfinitarySharedGroup": "com.trillium.infinitary.shared"])
        #expect(stable.sharedKeychainGroup == "85PWBA3B59.com.trillium.infinitary.shared")
        #expect(stable.sharedAppGroup == "group.com.trillium.infinitary.shared")
        #expect(stable.ownKeychainGroup == "85PWBA3B59.com.trillium.infinitary.stable")
        #expect(PhoneVariant.upstream.sharedKeychainGroup == nil && PhoneVariant.upstream.sharedAppGroup == nil)
        #expect(PhoneVariant(info: ["InfinitarySharedGroup": ""]).sharedGroup == nil)
    }
}
