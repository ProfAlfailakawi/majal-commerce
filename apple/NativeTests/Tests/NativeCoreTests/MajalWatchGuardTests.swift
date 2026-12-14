import XCTest
@testable import MajalLogic

/// What must never reach Majal's wrist. The kit's `WatchGuard` (one file shared with the kit's own tests) scans the watch app,
/// its widgets, the shared wrist files and the kit for money, grades, sound, loud effects and the network; Majal's own scan below
/// adds names, addresses, phones, recipes, contracts and offers. Every string the wrist can show is listed and checked.
final class MajalWatchGuardTests: XCTestCase {
    private let apple: URL = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()

    private var wrist: [URL] { [apple.appendingPathComponent("watch"), apple.appendingPathComponent("WatchKit/Sources")] }
    private var sender: [URL] {
        [apple.appendingPathComponent("ios/App/App/MajalWatchLink.swift"), apple.appendingPathComponent("ios/App/App/Screens/Logic/MajalWatchBuild.swift")]
    }

    /// Majal's own words that never belong on the wrist (code and strings; comments are stripped first).
    static let forbidden = #"(?i)customer|\bphone\b(?!Link|Only|Short)|address|creatorName|hostName|ingredient|allergen|recipe|blurb|story|contract|offer|priceFils|totalFils|fils|kwd|المكونات|الوصفة|العقد|العرض|السعر|العميل|العنوان|الهاتف"#

    static func violations(in code: String) -> [String] {
        var out: [String] = []
        var search = code.startIndex..<code.endIndex
        while let r = code.range(of: forbidden, options: .regularExpression, range: search) {
            out.append(String(code[r])); search = r.upperBound..<code.endIndex
        }
        return out
    }

    func testTheShippedWatchFilesAreFound() throws {
        let names = try WatchGuard.swiftFiles(under: wrist + sender).map(\.lastPathComponent)
        for expected in ["MajalWatchApp.swift", "MajalWristViews.swift", "MajalWristEngine.swift", "MajalWatchWidgets.swift", "MajalWrist.swift",
                         "MajalWristText.swift", "MajalWristCues.swift", "WatchKitSnapshot.swift", "MajalWatchLink.swift", "MajalWatchBuild.swift"] {
            XCTAssertTrue(names.contains(expected), "\(expected) is scanned")
        }
    }

    func testNoMoneyGradesSoundLoudEffectsOrNetworkOnTheWrist() throws {
        XCTAssertEqual(try WatchGuard.violations(under: wrist), [])
    }

    func testOnlyTheKitsOneFunctionTapsTheWrist() throws {
        XCTAssertEqual(try WatchGuard.deviceCallSites(under: wrist + sender), ["WatchKitHapticPlayer.swift": 1])
    }

    func testTheScannerCatchesWhatItIsFor() {
        XCTAssertFalse(Self.violations(in: "Text(item.creatorName)").isEmpty)
        XCTAssertFalse(Self.violations(in: "let x = order.customer").isEmpty)
        XCTAssertFalse(Self.violations(in: #"Text("المكونات")"#).isEmpty)
        XCTAssertTrue(Self.violations(in: WatchGuard.strippingComments("WatchKitPhoneLink.shared // never a customer")).isEmpty)
    }

    func testNoNameAddressPhoneRecipeContractOrOfferInTheWatchOrItsSender() throws {
        var found: [String] = []
        let files = try WatchGuard.swiftFiles(under: [apple.appendingPathComponent("watch")] + sender)
        XCTAssertGreaterThanOrEqual(files.count, 10)
        for f in files {
            let v = Self.violations(in: try WatchGuard.code(of: f))
            if !v.isEmpty { found.append("\(f.lastPathComponent): \(v)") }
        }
        XCTAssertEqual(found, [])
    }

    /// The sender reads launches for their times only and never touches a session, the cart or anything that costs money.
    func testTheSenderCarriesNoSecretAndNoTitle() throws {
        let code = try sender.map { try WatchGuard.code(of: $0) }.joined(separator: "\n")
        for word in ["cookie", "token", "password", ".title", "checkout", "cart", "settlement", "payout", "/api/"] {
            XCTAssertFalse(code.lowercased().contains(word), "the watch sender never touches \(word)")
        }
    }

    /// Every string the wrist can show, per role, in both languages: a status word, a count, a share or a time. Nothing else.
    func testEveryWristStringIsAStatusACountAShareOrATime() {
        let all = MajalWristText.everyWristString()
        XCTAssertGreaterThan(all.count, 40)
        for s in all {
            XCTAssertTrue(Self.violations(in: s).isEmpty, s)
            XCTAssertNil(s.range(of: #"د\.ك|KWD|[٠-٩]"#, options: .regularExpression), "no money, Latin digits only: \(s)")
            XCTAssertLessThanOrEqual(s.count, 90, s)
        }
    }

    /// Nothing is decided, paid or cancelled from the wrist. The only shortcut is the inert Ultra Action Button opener.
    func testTheWatchOnlyOffersPhoneHandoffAndAnInertActionButton() throws {
        let views = try WatchGuard.code(of: apple.appendingPathComponent("watch/App/MajalWristViews.swift"))
        XCTAssertFalse(views.contains("Button"), "the only control is the kit's WatchOpenOnPhone")
        let watchFiles = try WatchGuard.swiftFiles(under: [apple.appendingPathComponent("watch")])
        let intents = try watchFiles.filter { try WatchGuard.code(of: $0).contains(": AppIntent") }
        XCTAssertEqual(intents.map(\.lastPathComponent), ["MajalActionIntent.swift"], "only the watch's Action Button opener is allowed")
        let actionFile = try XCTUnwrap(intents.first)
        let actionButton = try WatchGuard.code(of: actionFile)
        XCTAssertTrue(actionButton.contains("struct OpenMajalNowIntent: AppIntent"))
        XCTAssertTrue(actionButton.contains("static let openAppWhenRun = true"))
        XCTAssertTrue(actionButton.contains("func perform() async throws -> some IntentResult { .result() }"), "the shortcut only opens the app")
        XCTAssertFalse(actionButton.contains("WatchReceiver"), "the shortcut cannot read or change watch data")
        XCTAssertFalse(actionButton.contains("WatchKitPhoneLink"), "the shortcut sends nothing to iPhone")
        XCTAssertFalse(actionButton.contains("Task {"), "the shortcut cannot start delayed work")
        let all = try watchFiles.map { try WatchGuard.code(of: $0) }.joined()
        XCTAssertFalse(all.contains("WKExtendedRuntimeSession"))
    }

    /// The watch's own copy of the kit's guard is the kit's file.
    func testTheGuardIsTheKitsOwnFile() throws {
        let kit = try Data(contentsOf: apple.appendingPathComponent("WatchKit/Tests/WatchKitTests/WatchGuard.swift"))
        let here = try Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("WatchGuard.swift"))
        XCTAssertEqual(kit, here)
    }
}
