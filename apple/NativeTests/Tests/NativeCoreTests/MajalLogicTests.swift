import XCTest
@testable import MajalLogic

final class MajalLogicTests: XCTestCase {
    // MARK: Page data
    func testPageDataVisitorAndSignedIn() {
        XCTAssertNil(MPageData.decode(nil))
        XCTAssertNil(MPageData.decode(["v": 2]))
        // Only an explicit «expired» from a signed-out page keeps the widget; everything else forgets.
        XCTAssertEqual(MPageData.decode(["v": 1, "authenticated": false, "ended": "expired"])?.expired, true)
        XCTAssertEqual(MPageData.decode(["v": 1, "authenticated": false])?.expired, false)
        XCTAssertEqual(MPageData.decode(["v": 1, "authenticated": false, "ended": "other"])?.expired, false)
        XCTAssertEqual(MPageData.decode(["v": 1, "account": "u1", "authenticated": true, "ended": "expired"])?.expired, false)
        let visitor = MPageData.decode(["v": 1, "account": "", "authenticated": false])
        XCTAssertNil(visitor?.account)
        XCTAssertEqual(visitor?.authenticated, false)
        let me = MPageData.decode(["v": 1, "account": "u1", "authenticated": true, "role": "HOST_OWNER", "accountType": "HOST", "demo": false])
        XCTAssertEqual(me?.account, "u1")
        XCTAssertEqual(me?.role, "HOST_OWNER")
    }

    // MARK: Roles
    func testRoles() {
        XCTAssertTrue(MRole.isHost("HOST_CHEF"))
        XCTAssertFalse(MRole.isHost("ADMIN"))
        XCTAssertTrue(MRole.isAdmin("SUPER_ADMIN"))
        XCTAssertTrue(MRole.canEditStock("HOST_OPERATIONS"))
        XCTAssertFalse(MRole.canEditStock("HOST_SUPPORT"))
        XCTAssertTrue(MRole.canFulfil("HOST_SUPPORT"))
        XCTAssertFalse(MRole.canFulfil(nil))
        XCTAssertFalse(MRole.canFulfil("CONSUMER"))
    }

    // MARK: Numbers
    func testMoneyFormat() {
        XCTAssertEqual(MMoney.kwd(fils: 0), "0.000 د.ك")
        XCTAssertEqual(MMoney.kwd(fils: 1500), "1.500 د.ك")
        XCTAssertEqual(MMoney.kwd(fils: 1_234_500), "1,234.500 د.ك")
        XCTAssertEqual(MMoney.kwd(fils: -250), "-0.250 د.ك")
        XCTAssertEqual(MMoney.count(1245), "1245")
    }

    func testArabicPlural() {
        XCTAssertEqual(MPlural.count(1, MPlural.order), "طلب واحد")
        XCTAssertEqual(MPlural.count(2, MPlural.order), "طلبان")
        XCTAssertEqual(MPlural.count(0, MPlural.order), "0 طلبات")
        XCTAssertEqual(MPlural.count(7, MPlural.review), "7 تقييمات")
        XCTAssertEqual(MPlural.count(11, MPlural.launch), "11 إطلاقًا")
    }

    // MARK: Dates
    func testDatesParse() {
        XCTAssertNotNil(MDates.parse("2026-09-20T10:00:00.000Z"))
        XCTAssertNotNil(MDates.parse("2026-09-20T10:00:00Z"))
        XCTAssertNotNil(MDates.parse("2026-09-20 10:00:00"))
        XCTAssertNil(MDates.parse(""))
        XCTAssertNil(MDates.parse(nil))
        XCTAssertEqual(MDates.display("not a date"), "not a date")
    }

    func testDatesAreLatinDigitsInKuwaitTime() {
        let s = MDates.display("2026-09-20T22:30:00Z") ?? ""
        // 22:30 UTC is 01:30 the next day in Kuwait (UTC+3): the date shows the 21st.
        XCTAssertTrue(s.contains("21"), s)
        XCTAssertFalse(s.unicodeScalars.contains { (0x0660...0x0669).contains($0.value) }, "no Arabic-Indic digits: \(s)")
    }

    // MARK: Countdown
    func testCountdown() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(MCountdown.text(until: now.addingTimeInterval(-5), now: now), "الآن")
        XCTAssertEqual(MCountdown.text(until: now.addingTimeInterval(3661), now: now), "01:01:01")
        XCTAssertEqual(MCountdown.text(until: now.addingTimeInterval(2 * 86_400 + 3 * 3600 + 15 * 60 + 20), now: now), "2 يوم 03:15:20")
    }

    // MARK: Ids
    func testSafeIds() {
        XCTAssertTrue(MajalIDs.isSafe("launch_1-A"))
        XCTAssertFalse(MajalIDs.isSafe(""))
        XCTAssertFalse(MajalIDs.isSafe("a b"))
        XCTAssertFalse(MajalIDs.isSafe("a');alert(1);('"))
        XCTAssertFalse(MajalIDs.isSafe("عربي"))
        XCTAssertFalse(MajalIDs.isSafe(String(repeating: "a", count: 81)))
        XCTAssertTrue(MajalIDs.isSafe(String(repeating: "a", count: 80)))
    }

    // MARK: Dish art
    func testDishArtVariantMatchesTheWebHash() {
        // h = h*31 + unit, unsigned 32-bit, modulo 4.
        XCTAssertEqual(MDishArt.variant(of: ""), 0)
        XCTAssertEqual(MDishArt.variant(of: "a"), 97 % 4)
        XCTAssertEqual(MDishArt.variant(of: "ab"), (97 * 31 + 98) % 4)
        XCTAssertEqual(MDishArt.variant(of: "كنافة"), MDishArt.variant(of: "كنافة"))
        XCTAssertEqual(MDishArt.symbol(name: "كنافة نابلسية", category: ""), "birthday.cake.fill")
        XCTAssertEqual(MDishArt.symbol(name: "شيء", category: "مشروبات"), "cup.and.saucer.fill")
        XCTAssertEqual(MDishArt.symbol(name: "شيء", category: "غير معروف"), "fork.knife")
    }

    // MARK: Snapshot -> market
    private func snapshot() throws -> MSnapshotRaw {
        let json = """
        {"products":[{"id":"p1","creatorId":"c1","publicName":"كنافة","category":"حلويات","shortDescription":"طازجة","generalIngredients":["جبن"],"allergens":["ألبان"],"approvalStatus":"APPROVED"},
                     {"id":"p2","creatorId":"c1","publicName":"مجبوس","approvalStatus":"PENDING","targetPriceFils":2500}],
         "creators":[{"id":"c1","displayName":"أم خالد","specialty":"شعبي"}],
         "organizations":[{"id":"o1","commercialName":"مطبخ الحي"}],
         "marketLaunches":[
           {"id":"l-late","productId":"p1","creatorId":"c1","organizationId":"o1","launchType":"LIMITED_DROP","sellingPriceFils":1500,"quantityCap":10,"unitsSold":4,"startsAt":"2099-01-02T00:00:00Z","status":"LIVE"},
           {"id":"l-open","productId":"p1","creatorId":"c1","organizationId":"o1","sellingPriceFils":"1750","quantityCap":0,"unitsSold":3,"startsAt":"2020-01-01T00:00:00Z","status":"PERMANENT"},
           {"id":"l-soon","productId":"p1","startsAt":"2099-01-01T00:00:00Z","status":"LIVE"},
           {"id":"l-draft","productId":"p1","status":"DRAFT"}]}
        """
        return try JSONDecoder().decode(MSnapshotRaw.self, from: Data(json.utf8))
    }

    func testMarketKeepsLiveAndPermanentAndOrdersOpenFirst() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let bundle = MMarket.build(from: try snapshot(), now: now)
        XCTAssertEqual(bundle.items.map(\.id), ["l-open", "l-soon", "l-late"])
        let open = bundle.items[0]
        XCTAssertEqual(open.title, "كنافة")
        XCTAssertEqual(open.creatorName, "أم خالد")
        XCTAssertEqual(open.hostName, "مطبخ الحي")
        XCTAssertEqual(open.priceFils, 1750, "a price sent as text still reads")
        XCTAssertEqual(open.launchType, "PERMANENT_MENU")
        XCTAssertNil(open.remaining, "an uncapped launch is never sold out")
        XCTAssertEqual(open.progressPercent, 0)
        XCTAssertFalse(open.isUpcoming(now: now))
    }

    func testCapProgress() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let late = MMarket.build(from: try snapshot(), now: now).items.first { $0.id == "l-late" }!
        XCTAssertTrue(late.isUpcoming(now: now))
        XCTAssertEqual(late.progressPercent, 40)
        XCTAssertEqual(late.remaining, 6)
        XCTAssertEqual(late.typeLabel, "إطلاق محدود")
    }

    func testPendingProductsForApprovals() throws {
        let bundle = MApprovals.pendingProducts(from: try snapshot())
        XCTAssertEqual(bundle.pending.map(\.id), ["p2"])
        XCTAssertEqual(bundle.pending.first?.creatorName, "أم خالد")
        XCTAssertEqual(bundle.pending.first?.targetPriceFils, 2500)
    }

    // MARK: War room
    func testCapacityNeverBelowReserved() {
        XCTAssertEqual(MWarRoomLogic.clampedCapacity(3, reserved: 8), 8)
        XCTAssertEqual(MWarRoomLogic.clampedCapacity(20, reserved: 8), 20)
        XCTAssertEqual(MWarRoomLogic.clampedCapacity(-5, reserved: nil), 0)
    }

    func testFulfilledOrderLeavesTheWaitingList() {
        let list = MHostOrders(awaiting: 3, hasMore: false, orders: [MHostOrder(id: "a", product: "x", customer: "y"), MHostOrder(id: "b", product: "x", customer: "y")])
        let after = MWarRoomLogic.removing("a", from: list)
        XCTAssertEqual(after.orders.map(\.id), ["b"])
        XCTAssertEqual(after.awaiting, 2)
        XCTAssertEqual(MWarRoomLogic.removing("zzz", from: list).awaiting, 3, "an unknown order changes nothing")
        XCTAssertEqual(MWarRoomLogic.removing("a", from: MHostOrders(awaiting: 0, orders: [MHostOrder(id: "a", product: "", customer: "")])).awaiting, 0)
    }

    func testWarRoomDecodesLooseNumbers() throws {
        let json = #"{"launches":[{"launchId":"l1","title":"t","status":"LIVE","pendingPaymentOrders":"2","paidAwaitingFulfilment":3,"branches":[{"branchId":"b1","name":"فرع","configured":true,"capacityUnits":"40","reservedUnits":10,"utilizationPct":25,"level":"OK"}]}],"alerts":[],"cannedReplies":[{"id":"r","titleAr":"ت","bodyAr":"ن"}]}"#
        let room = try JSONDecoder().decode(MWarRoom.self, from: Data(json.utf8))
        XCTAssertEqual(room.paidAwaiting, 3)
        XCTAssertEqual(room.pendingPayment, 2)
        XCTAssertEqual(room.launches[0].branches[0].capacityUnits, 40)
        XCTAssertEqual(room.launches[0].branches[0].fill, 0.25, accuracy: 0.001)
        XCTAssertEqual(room.cannedReplies.count, 1)
        let empty = try JSONDecoder().decode(MWarRoom.self, from: Data("{}".utf8))
        XCTAssertTrue(empty.launches.isEmpty)
    }

    // MARK: Notifications
    func testNotificationDecodes() throws {
        let json = #"{"id":"n1","category":"ORDER","priority":"HIGH","title":"t","body":"b","action_label":"افتح","read":false,"created_at":"2026-09-20T10:00:00Z"}"#
        let n = try JSONDecoder().decode(MNotification.self, from: Data(json.utf8))
        XCTAssertEqual(n.id, "n1")
        XCTAssertEqual(n.actionLabel, "افتح")
    }

    // MARK: Approvals rules
    func testRejectionReasonRule() {
        XCTAssertNil(MApprovals.rejectionReasonProblem(""))
        XCTAssertNil(MApprovals.rejectionReasonProblem("   "))
        XCTAssertNotNil(MApprovals.rejectionReasonProblem("ab"))
        XCTAssertNil(MApprovals.rejectionReasonProblem("سبب كافٍ"))
    }

    func testFixedAdminNotes() {
        XCTAssertFalse(MApprovals.supplierNeedsActionNote.isEmpty)
        XCTAssertFalse(MApprovals.jobRejectedNote.isEmpty)
    }

    func testReportReasonLabel() {
        XCTAssertEqual(MReviewReport(id: "r", reason: "SPAM").reasonLabel, "محتوى مزعج")
        XCTAssertEqual(MReviewReport(id: "r", reason: "XYZ").reasonLabel, "XYZ")
    }

    func testTabRailNeedsPositiveEvidence() {
        // Duo closed: a visible bar, in a window, taller than wide.
        XCTAssertTrue(ShellTabRail.tabsOnSide(barVisible: true, inWindow: true, width: 80, height: 500))
        // A bottom bar, a hidden bar, a bar out of the window, or no frame yet: never «side» (fails closed).
        XCTAssertFalse(ShellTabRail.tabsOnSide(barVisible: true, inWindow: true, width: 390, height: 83))
        XCTAssertFalse(ShellTabRail.tabsOnSide(barVisible: false, inWindow: true, width: 80, height: 500))
        XCTAssertFalse(ShellTabRail.tabsOnSide(barVisible: true, inWindow: false, width: 80, height: 500))
        XCTAssertFalse(ShellTabRail.tabsOnSide(barVisible: true, inWindow: true, width: 0, height: 0))
        XCTAssertFalse(ShellTabRail.tabsOnSide(barVisible: false, inWindow: false, width: 0, height: 0))
    }

    func testTabsAtBottomNeedsItsOwnEvidence() {
        XCTAssertTrue(ShellTabRail.tabsAtBottom(barVisible: true, inWindow: true, width: 390, height: 83, minY: 761, midY: 422))
        // Side bar, top bar, hidden, out of window, unplaced: not «bottom» either (no `!side` shortcut).
        XCTAssertFalse(ShellTabRail.tabsAtBottom(barVisible: true, inWindow: true, width: 80, height: 500, minY: 0, midY: 290))
        XCTAssertFalse(ShellTabRail.tabsAtBottom(barVisible: true, inWindow: true, width: 390, height: 50, minY: 0, midY: 422))
        XCTAssertFalse(ShellTabRail.tabsAtBottom(barVisible: false, inWindow: true, width: 390, height: 83, minY: 761, midY: 422))
        XCTAssertFalse(ShellTabRail.tabsAtBottom(barVisible: true, inWindow: false, width: 390, height: 83, minY: 761, midY: 422))
        XCTAssertFalse(ShellTabRail.tabsAtBottom(barVisible: true, inWindow: true, width: 0, height: 0, minY: 0, midY: 0))
    }

    func testRailMarkTellsThePageWhatTheCapsuleDraws() {
        XCTAssertEqual(ShellTabRail.mark(tabsOnSide: true, search: true, bell: true), "search bell")
        XCTAssertEqual(ShellTabRail.mark(tabsOnSide: true, search: false, bell: true), "bell")
        XCTAssertEqual(ShellTabRail.mark(tabsOnSide: false, search: true, bell: true), "")
        XCTAssertTrue(ShellTabRail.markScript("").contains("removeAttribute('data-native-rail')"))
        XCTAssertTrue(ShellTabRail.markScript("search');alert(1)//").contains("setAttribute('data-native-rail','searchalert')"))
    }

    func testDuoRailAttributeOnlyWhileTheBarIsUp() {
        // The bar is up exactly when there is a mark: then the page gets data-duo-rail="1" (web view inset, no
        // double top gap); with the bar hidden the attribute is removed and nothing else changes.
        for side in [true, false] { for search in [true, false] { for bell in [true, false] {
            let mark = ShellTabRail.mark(tabsOnSide: side, search: search, bell: bell)
            let up = ShellTabRail.showsBar(tabsOnSide: side, drawn: ShellTabRail.drawn(search: search, alerts: bell))
            XCTAssertEqual(!mark.isEmpty, up)
            XCTAssertEqual(ShellTabRail.markScript(mark).contains("setAttribute('data-duo-rail','1')"), up)
            XCTAssertEqual(ShellTabRail.markScript(mark).contains("removeAttribute('data-duo-rail')"), !up)
        } } }
    }

    func testTabRailBarOnlyWithAButtonToLift() {
        XCTAssertEqual(ShellTabRail.drawn(search: true, alerts: true), 2)
        XCTAssertEqual(ShellTabRail.drawn(search: false, alerts: false), 0)
        XCTAssertEqual(ShellTabRail.drawn(search: false, alerts: false, extra: 1), 1)
        XCTAssertTrue(ShellTabRail.showsBar(tabsOnSide: true, drawn: 1))
        XCTAssertFalse(ShellTabRail.showsBar(tabsOnSide: true, drawn: 0))
        XCTAssertFalse(ShellTabRail.showsBar(tabsOnSide: false, drawn: 2))
    }

    func testSplitSearchHidesTheHeaderCopyOnlyWhileTheSidebarShowsOne() {
        XCTAssertTrue(ShellTabRail.splitSearch(sidebarShown: true, canSearch: true, signedIn: true))
        XCTAssertFalse(ShellTabRail.splitSearch(sidebarShown: false, canSearch: true, signedIn: true), "sidebar slid away: header keeps it")
        XCTAssertFalse(ShellTabRail.splitSearch(sidebarShown: true, canSearch: false, signedIn: true), "no sidebar search: header keeps it")
        XCTAssertFalse(ShellTabRail.splitSearch(sidebarShown: true, canSearch: true, signedIn: false), "signed out: bare page")
        XCTAssertEqual(ShellTabRail.splitSearchScript(true), "document.documentElement.setAttribute('data-split-search','1')")
        XCTAssertEqual(ShellTabRail.splitSearchScript(false), "document.documentElement.removeAttribute('data-split-search')")
    }

    func testRailMarkLeavesWithItsTab() {
        var o = ShellRailMarkOwner()
        // A top-level web tab with the bar up: the page gets the mark and data-duo-rail.
        XCTAssertEqual(o.show("home", mark: "search bell"), "search bell")
        // The same web view pushed in «المزيد» (or under a native screen's titled bar): the tab left, no mark.
        XCTAssertEqual(o.hide("home"), "")
        XCTAssertTrue(ShellTabRail.markScript(o.mark).contains("removeAttribute('data-duo-rail')"))
        // Switching tabs: the new tab may appear before the old one disappears; the old one never clears it.
        _ = o.show("home", mark: "search")
        XCTAssertEqual(o.show("courses", mark: "bell"), "bell")
        XCTAssertEqual(o.hide("home"), "bell")
        XCTAssertEqual(o.hide("courses"), "")
    }
}
