import XCTest
@testable import MajalLogic

/// Phase 10 (charter 4.4 and 4.6): the one celebration Majal has, and the season touch. These tests run the very files that ship.
/// Majal is a commerce app: the only ending that celebrates is a customer's own order handed over, as a read-only status.
final class MajalLivePhase10Tests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private let key = "order:ord_7"

    private func state(_ kind: String, _ phase: String, finalAt: TimeInterval? = nil) -> MajalLiveState {
        MajalLiveState(kind: kind, phase: phase, title: "", opensAt: nil, sold: 0, cap: 0, count: 0, alerts: 0, since: nil, others: nil, step: nil, steps: nil,
                       finalAt: finalAt.map { now.addingTimeInterval($0) })
    }

    private func freshStore() -> LiveCalmStore {
        LiveCalmStore(prefix: "majal.test", defaults: UserDefaults(suiteName: "majal.p10.\(UUID().uuidString)")!)
    }

    // MARK: which endings celebrate

    func testOnlyADeliveredOrderWithItsOwnTimeCelebrates() throws {
        let request = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -5), key: key, enabled: true))
        XCTAssertEqual(request.ending, .delivered)
        XCTAssertEqual(request.eventKey, "order:ord_7:delivered")
        XCTAssertEqual(request.finalAt, now.addingTimeInterval(-5))
        XCTAssertEqual(request.slot, "lock")
        XCTAssertFalse(request.isOld)
    }

    func testEveryOtherKindAndPhaseStaysStill() {
        // Every kind and phase the server can send, each with a real final time: still nothing but the delivered order celebrates.
        let phases = ["soon", "live", "soldout", "queue", "clear", "received", "delivered", "gates", "ready", "pending", "approved", "returned", "verified", "action", "waiting"]
        var celebrating: [String] = []
        for kind in ["launch", "fulfil", "order", "decide", "gates", "mine", "review", "verify", "waitlist"] {
            for phase in phases where MajalLiveBeauty.celebration(state(kind, phase, finalAt: -1), key: key, enabled: true) != nil { celebrating.append("\(kind)/\(phase)") }
        }
        XCTAssertEqual(celebrating, ["order/delivered"])
    }

    func testNoRealTimeMeansNoCelebration() {
        // A state without `finalAt` (an older server) never celebrates: there is no fallback to the time of the render.
        XCTAssertNil(MajalLiveBeauty.celebration(state("order", "delivered"), key: key, enabled: true))
        // Nor without the activity's key.
        XCTAssertNil(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -5), key: "", enabled: true))
    }

    func testTheSwitchOffMeansNothing() {
        XCTAssertNil(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -5), key: key, enabled: false))
        XCTAssertTrue(MajalLiveBeauty.celebrationEnabled, "the owner's decision: on, with a one-line kill flag")
    }

    // MARK: once, never old news

    func testItPlaysOncePerPresentationAndNeverTwice() throws {
        let store = freshStore()
        let lock = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -3), key: key, slot: "lock", enabled: true))
        let island = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -3), key: key, slot: "expanded", enabled: true))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(lock, now: now, store: store))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(lock, now: now, store: store), "the Lock Screen card plays once")
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(island, now: now, store: store), "the expanded island is its own slot")
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(island, now: now, store: store))
        let other = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -3), key: "order:ord_8", enabled: true))
        XCTAssertTrue(LiveCelebrationGate.shouldPlay(other, now: now, store: store), "another order is another event")
    }

    func testOldNewsAndStaleDataNeverCelebrate() throws {
        let store = freshStore()
        // The system said the data is old (`context.isStale`).
        let stale = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -3), key: key, stale: true, enabled: true))
        XCTAssertTrue(stale.isOld)
        XCTAssertEqual(LiveCelebration.verdict(stale, now: now, alreadyPlayed: false), .skip(.staleData))
        // The final state is minutes old (a relaunch, a late render): no celebration, and the key is not spent.
        let late = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -300), key: key, enabled: true))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(late, now: now, store: store))
        XCTAssertFalse(LiveCelebrationGate.hasPlayed(LiveCelebrationGate.gateKey(late), in: store))
        // A time far in the future is a bad payload, not a moment.
        let future = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: 3600), key: key, enabled: true))
        XCTAssertFalse(LiveCelebrationGate.shouldPlay(future, now: now, store: store))
    }

    func testReduceMotionSpendsTheKeyButNothingMoves() throws {
        let store = freshStore()
        let request = try XCTUnwrap(MajalLiveBeauty.celebration(state("order", "delivered", finalAt: -2), key: key, enabled: true))
        var attempt = LiveCelebrationAttempt()
        XCTAssertFalse(attempt.attempt(request, reduceMotion: true, luminanceReduced: false, now: now, store: store))
        var later = LiveCelebrationAttempt()
        XCTAssertFalse(later.attempt(request, reduceMotion: false, luminanceReduced: false, now: now, store: store), "turning Reduce Motion off cannot replay it")
    }

    // MARK: seasons

    func testRamadanOnlyAndNeverAnExamOrCompetition() {
        let cal = Calendar(identifier: .gregorian)
        func day(_ y: Int, _ m: Int, _ d: Int) -> Date { cal.date(from: DateComponents(timeZone: TimeZone(identifier: "Asia/Kuwait"), year: y, month: m, day: d, hour: 12))! }
        XCTAssertEqual(MajalLiveBeauty.season(now: day(2027, 2, 20), enabled: true), .ramadan)
        XCTAssertEqual(MajalLiveBeauty.season(now: day(2027, 6, 1), enabled: true), .none)
        XCTAssertEqual(MajalLiveBeauty.season(now: day(2026, 12, 12), enabled: true), .none)
        XCTAssertEqual(MajalLiveBeauty.season(now: day(2027, 2, 20), enabled: false), .none, "the kill flag turns the season off")
        XCTAssertTrue(MajalLiveBeauty.seasonsEnabled)
        // Majal injects no windows, so the kit's current(now:) can only answer none or ramadan.
        for offset in stride(from: 0, to: 800, by: 7) {
            let s = LiveSeasonCalendar.current(now: now.addingTimeInterval(Double(offset) * 86_400))
            XCTAssertTrue(s == .none || s == .ramadan, "\(s)")
        }
    }

    // MARK: the push

    func testTheDeliveredStateDecodesWithAndWithoutItsTime() throws {
        let root = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("majal-live-contract.json"))) as? [String: Any])
        let delivered = try XCTUnwrap(root["delivered"] as? [String: Any])
        let data = try JSONSerialization.data(withJSONObject: try XCTUnwrap(delivered["state"]))
        let decoded = try JSONDecoder().decode(MajalLiveState.self, from: data)
        XCTAssertEqual(decoded.kind, "order"); XCTAssertEqual(decoded.phase, "delivered")
        XCTAssertEqual(decoded.finalAt, Date(timeIntervalSinceReferenceDate: 818_692_200))
        XCTAssertEqual(MajalLiveBuild.relevance(decoded), (delivered["relevance"] as? NSNumber)?.doubleValue)
        // The same state from a server that does not send the time yet.
        let old = try JSONDecoder().decode(MajalLiveState.self, from: Data(#"{"kind":"order","phase":"delivered","title":"","sold":0,"cap":0,"count":0,"alerts":0}"#.utf8))
        XCTAssertNil(old.finalAt)
        XCTAssertNil(MajalLiveBeauty.celebration(old, key: key, enabled: true))
        // A new app that sends its own state (the app builds none for orders) round-trips without the key when it is nil.
        XCTAssertFalse(String(decoding: try JSONEncoder().encode(old), as: UTF8.self).contains("finalAt"))
    }

    func testTheCardTextIsUnchanged() {
        // The words of the delivered card are the Phase 7 ones: no new string was added for the celebration.
        let m = MajalLiveCards.summary(state("order", "delivered", finalAt: -3), now: now)
        XCTAssertEqual(m.hero, "تم التسليم"); XCTAssertEqual(m.title, "طلبك"); XCTAssertEqual(m.compactGlyph, "checkmark"); XCTAssertEqual(m.tone, .done)
        XCTAssertEqual(MajalLiveCards.summary(state("order", "delivered"), now: now).hero, m.hero, "finalAt changes nothing on screen")
    }

    // MARK: guards over the whole shipped directories

    private var apple: URL { URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent() }

    private func swiftFiles(_ relative: String) throws -> [(name: String, text: String)] {
        let root = apple.appendingPathComponent(relative)
        let e = try XCTUnwrap(FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil), relative)
        var out: [(String, String)] = []
        for case let url as URL in e where url.pathExtension == "swift" {
            out.append((url.path.replacingOccurrences(of: apple.path + "/", with: ""), try String(contentsOf: url, encoding: .utf8)))
        }
        XCTAssertFalse(out.isEmpty, relative)
        return out
    }

    /// Every directory that ships in the iPhone app or its extension, and the kit they compile.
    private var shipped: [String] { ["ios/App/App", "ios/App/MajalWidgets", "ios/App/Shared", "LiveActivityKit/Sources"] }

    func testNothingThatShipsSpeaksOrPlaysASound() throws {
        let banned = ["AVSpeechSynthesizer", "AVSpeechUtterance", "import AVFoundation", "import AVFAudio", "AVAudioPlayer", "AudioServicesPlaySystemSound", "import AudioToolbox",
                      "UNNotificationSound", "SystemSoundID", "dialog:"]
        for dir in shipped {
            for file in try swiftFiles(dir) {
                for word in banned where file.text.contains(word) {
                    // The App Intents use `dialog` only as a parameter name of results that the kit never speaks; the banned phrase here is the spoken-dialog argument.
                    XCTFail("\(file.name) uses \(word)")
                }
            }
        }
    }

    func testTheCelebrationIsWiredInExactlyOnePlaceAndOnlyForTheDeliveredOrder() throws {
        var requestSites: [String] = [], driverSites: [String] = [], endings: [String] = []
        for dir in shipped where dir != "LiveActivityKit/Sources" {
            for file in try swiftFiles(dir) {
                if file.text.contains("LiveCelebrationRequest(") { requestSites.append(file.name) }
                if file.text.contains(".liveCelebration(") { driverSites.append(file.name) }
                for ending in ["\\.tested", "\\.recovered", "\\.handedIn", "\\.delivered"] where file.text.range(of: "ending: " + ending, options: .regularExpression) != nil {
                    endings.append(file.name + ending)
                }
            }
        }
        XCTAssertEqual(requestSites, ["ios/App/Shared/MajalLiveCards.swift"])
        XCTAssertEqual(driverSites, ["ios/App/Shared/MajalLiveTheme.swift"])
        XCTAssertEqual(endings, ["ios/App/Shared/MajalLiveCards.swift\\.delivered"])
    }

    func testNoPaymentWordsAndNoNewSharedChannelWereAddedForIt() throws {
        // The two Phase 10 files must not touch money, and no App Group or shared suite exists for a switch to travel through.
        for name in ["ios/App/Shared/MajalLiveTheme.swift"] {
            let text = try String(contentsOf: apple.appendingPathComponent(name), encoding: .utf8)
            for word in ["payment", "refund", "dispute", "amount", "price", "checkout", "cart", "loyalty", "settlement"] {
                XCTAssertFalse(text.lowercased().contains(word), "\(name): \(word)")
            }
        }
        let beauty = try String(contentsOf: apple.appendingPathComponent("ios/App/Shared/MajalLiveCards.swift"), encoding: .utf8)
        let block = try XCTUnwrap(beauty.range(of: "enum MajalLiveBeauty")).lowerBound
        let tail = String(beauty[block...].prefix(1800)).lowercased()
        for word in ["payment", "refund", "dispute", "amount", "checkout", "loyalty", "settlement"] { XCTAssertFalse(tail.contains(word), word) }
        for dir in ["ios/App/App", "ios/App/MajalWidgets", "ios/App/Shared"] {
            for file in try swiftFiles(dir) { XCTAssertFalse(file.text.contains("suiteName: \"group."), file.name) }
        }
        for plist in ["ios/App/App/App.entitlements", "ios/App/MajalWidgets/MajalWidgets.entitlements"] {
            let text = try String(contentsOf: apple.appendingPathComponent(plist), encoding: .utf8)
            XCTAssertFalse(text.contains("application-groups"), plist)
        }
    }
}
