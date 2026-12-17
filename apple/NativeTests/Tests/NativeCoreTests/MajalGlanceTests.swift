import XCTest
import SwiftUI
@testable import MajalLogic

final class MajalGlanceTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var at: Int { Int(now.timeIntervalSince1970) }

    private func launch(_ state: String, id: String = "a", name: String = "مجبوس", opens: Int? = nil, left: Int? = 8) -> MajalGlance.Launch {
        .init(id: id, name: name, state: state, opensAt: opens, left: state == "live" ? left : nil, cap: state == "live" ? 10 : nil, followed: true)
    }
    private func reading(_ kind: String = "order", role: String = "buyer", count: Int = 1, launches: [MajalGlance.Launch]? = nil) -> MajalGlance {
        MajalGlance(role: role, kind: kind, phase: "received", title: "", count: count, launches: launches ?? [launch("live")])
    }

    func testServerAnswerDecodes() throws {
        let json = #"{"reading":{"role":"buyer","kind":"order","phase":"received","title":"","count":1,"since":1,"launches":[{"id":"a","name":"x","state":"live","left":8,"cap":10,"followed":true}]},"hash":"h"}"#
        let answer = GlanceAnswer<MajalGlance>.decode(status: 200, data: Data(json.utf8), decoder: JSONDecoder())
        guard case .reading(let g, "h") = answer else { return XCTFail("not decoded") }
        XCTAssertEqual(g.launches.first?.left, 8)
    }

    func testAgeFollowsTheSale() {
        XCTAssertEqual(reading().limits, GlanceLimits(oldMinutes: 15, expiredMinutes: 60))
        XCTAssertEqual(reading(launches: []).limits, GlanceLimits(oldMinutes: 360, expiredMinutes: 1440))
        guard case .reading(_, .old, _) = MajalGlanceState.of((reading(), now.addingTimeInterval(-20 * 60)), now: now) else { return XCTFail() }
        XCTAssertEqual(MajalGlanceState.of(nil, now: now), .signedOut)
    }

    /// A widget already on a Home Screen keeps its words until the server has answered once.
    func testBriefingFillsInUntilTheServerAnswers() {
        let b = MajalBriefing(account: "u", role: "HOST_OWNER", updatedAt: now, headline: "طلبان بانتظار التنفيذ", detail: "", primary: 2,
                              primaryLabel: "", secondary: 0, secondaryLabel: "", destination: MajalQuickOpen.fulfil, arabic: true)
        let found = MajalGlance.current(saved: nil, briefing: b)
        XCTAssertEqual(found?.reading.role, "host")
        XCTAssertEqual(MajalGlanceWords.now(found!.reading).line, b.headline)
        let server = GlanceSaved(reading: reading(), hash: "h", checkedAt: now)
        XCTAssertNil(MajalGlance.current(saved: server, briefing: b)?.reading.note)
    }

    func testChosenLaunchFallsBackAndSaysSo() {
        let g = reading(launches: [launch("live"), launch("soon", id: "b", opens: at + 60)])
        XCTAssertEqual(g.launch("b").launch?.id, "b")
        XCTAssertEqual(g.launch("gone").launch?.id, "a")
        XCTAssertTrue(g.launch("gone").missing)
        XCTAssertFalse(g.launch(MajalGlance.automatic).missing)
    }

    func testCountdownNeverGoesBelowZeroAndWordsCarryNoMoney() {
        XCTAssertEqual(MajalGlanceWords.stage(launch("soon", opens: at - 5), now: now), "حان موعد الإطلاق")
        XCTAssertEqual(MajalGlanceWords.countdown(to: at - 500, now: now), "0 د")
        for kind in ["order", "fulfil", "decide", "mine", "review", "verify", "gates", "waitlist", "none"] {
            let w = MajalGlanceWords.now(reading(kind, count: 0))
            XCTAssertFalse(w.line.isEmpty)
            XCTAssertFalse(w.line.contains("د.ك"))
        }
    }

    /// GLANCE_GALLERY_DIR=<scratch> swift test --filter MajalGlanceTests
    @MainActor func testGallery() throws {
        guard let dir = ProcessInfo.processInfo.environment["GLANCE_GALLERY_DIR"] else { return }
        #if os(macOS)
        let long = "مجبوس دياي على الطريقة الكويتية القديمة بالدقوس"
        let busy = MajalGlance(role: "host", kind: "fulfil", phase: "queue", title: "", count: 188, since: at - 7200,
                               launches: [launch("live", name: long, left: 3), launch("soon", id: "b", opens: at + 9000), launch("soldout", id: "c"), launch("live", id: "d")])
        let states: [(String, MajalGlanceState)] = [
            ("normal", .reading(reading(launches: [launch("live"), launch("soon", id: "b", opens: at + 5400)]), age: .fresh, checkedAt: now)),
            ("busy", .reading(busy, age: .fresh, checkedAt: now)),
            ("soon", .reading(reading("mine", role: "creator", launches: [launch("soon", opens: at + 5400)]), age: .fresh, checkedAt: now)),
            ("empty", .reading(reading("fulfil", role: "host", count: 0, launches: []), age: .fresh, checkedAt: now)),
            ("old", .reading(reading(), age: .old, checkedAt: now.addingTimeInterval(-1200))),
            ("expired", .reading(reading(), age: .expired, checkedAt: now.addingTimeInterval(-9000))),
            ("signedout", .signedOut),
        ]
        let sizes: [(String, MajalFaceSize, CGSize)] = [("small", .small, .init(width: 158, height: 158)), ("medium", .medium, .init(width: 338, height: 158)),
                                                        ("large", .large, .init(width: 338, height: 354))]
        for light in [true, false] {
            let ink = MajalInk(light: light)
            let sheet = VStack(alignment: .leading, spacing: 10) {
                ForEach(states, id: \.0) { _, state in
                    HStack(alignment: .top, spacing: 10) {
                        ForEach(sizes, id: \.0) { _, size, box in
                            VStack(spacing: 10) {
                                if size != .large { self.tile(MajalNowFace(state: state, now: self.now, size: size, ink: ink), box, ink) }
                                self.tile(MajalLaunchFace(state: state, now: self.now, size: size, ink: ink), box, ink)
                            }
                        }
                    }
                }
            }
            .padding(12).background(Color.gray)
            .environment(\.layoutDirection, .rightToLeft)
            .environment(\.colorScheme, light ? .light : .dark)
            let renderer = ImageRenderer(content: sheet)
            renderer.scale = 1
            let image = try XCTUnwrap(renderer.nsImage?.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:))?.representation(using: .png, properties: [:]))
            try image.write(to: URL(fileURLWithPath: dir).appendingPathComponent("majal-\(light ? "light" : "dark").png"))
        }
        #endif
    }

    private func tile<V: View>(_ view: V, _ box: CGSize, _ ink: MajalInk) -> some View {
        view.padding(14).frame(width: box.width, height: box.height)
            .background(LinearGradient(colors: [ink.ground, ink.groundDeep], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 22))
    }
}
