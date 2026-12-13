import XCTest
@testable import WatchKitKit

/// The seven standard states, word for word, and the lines shared by every app.
final class WatchKitStatesTests: XCTestCase {
    private let zone = TimeZone(identifier: "Asia/Kuwait")!
    private let ar = WatchKitWords(arabic: true, appName: "القرار الأكاديمي", nothingToday: "لا محاضرات اليوم", nothingShort: "لا محاضرات",
                                   dayDone: "انتهت محاضرات اليوم", holiday: "عطلة نهاية الأسبوع")
    private let en = WatchKitWords(arabic: false, appName: "SCHEDULE", nothingToday: "No lectures today", nothingShort: "No lectures",
                                   dayDone: "Today's lectures are over", holiday: "It's the weekend")

    private func date(_ day: Int, _ h: Int, _ m: Int) -> Date {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = zone
        return c.date(from: DateComponents(year: 2026, month: 12, day: day, hour: h, minute: m))!
    }

    func testTheSevenStatesInArabic() {
        let now = date(8, 12, 0)
        let read = date(7, 21, 40)
        XCTAssertEqual(ar.card(for: .waiting, now: now, zone: zone),
                       .init(title: "افتح القرار الأكاديمي على الآيفون", detail: "يصل جدولك إلى الساعة بعد أول فتح.", footnote: nil))
        XCTAssertEqual(ar.card(for: .signedOut, now: now, zone: zone), .init(title: "سجّل الدخول من تطبيق الآيفون", detail: nil, footnote: nil))
        XCTAssertEqual(ar.card(for: .stale(read), now: now, zone: zone),
                       .init(title: "لم يصل جدول اليوم بعد", detail: "افتح القرار الأكاديمي على الآيفون ليصل.", footnote: "آخر تحديث أمس 21:40"))
        XCTAssertEqual(ar.card(for: .partial(date(8, 9, 10)), now: now, zone: zone),
                       .init(title: "بقية اليوم على الآيفون", detail: "افتح القرار الأكاديمي على الآيفون لتصل.", footnote: "آخر تحديث اليوم 09:10"))
        XCTAssertEqual(ar.card(for: .weekend, now: now, zone: zone), .init(title: "لا محاضرات اليوم", detail: "عطلة نهاية الأسبوع", footnote: nil))
        XCTAssertEqual(ar.card(for: .empty, now: now, zone: zone), .init(title: "لا محاضرات اليوم", detail: nil, footnote: nil))
        XCTAssertEqual(ar.card(for: .finished, now: now, zone: zone), .init(title: "انتهت محاضرات اليوم", detail: nil, footnote: nil))
    }

    func testTheSevenStatesInEnglish() {
        let now = date(8, 12, 0)
        XCTAssertEqual(en.card(for: .waiting, now: now, zone: zone)?.title, "Open SCHEDULE on your iPhone")
        XCTAssertEqual(en.card(for: .signedOut, now: now, zone: zone)?.title, "Sign in on the iPhone app")
        XCTAssertEqual(en.card(for: .stale(date(7, 21, 40)), now: now, zone: zone)?.footnote, "Updated Yesterday 21:40")
        XCTAssertEqual(en.card(for: .partial(date(8, 9, 10)), now: now, zone: zone)?.title, "The rest of today is on your iPhone")
        XCTAssertEqual(en.card(for: .weekend, now: now, zone: zone)?.detail, "It's the weekend")
        XCTAssertEqual(en.card(for: .empty, now: now, zone: zone)?.title, "No lectures today")
        XCTAssertEqual(en.card(for: .finished, now: now, zone: zone)?.title, "Today's lectures are over")
    }

    func testAnItemInFocusHasNoStateCard() {
        let item = WatchItem(id: "a", source: "a", title: "T", code: "", place: "", start: date(8, 13, 0), end: date(8, 14, 0))
        let focus = WatchFocus(item: item, running: false, index: 0, count: 1, after: 0)
        XCTAssertNil(ar.card(for: .focus(focus), now: date(8, 12, 0), zone: zone))
        XCTAssertEqual(ar.shortLine(for: .focus(focus)), "")
    }

    func testShortLines() {
        XCTAssertEqual(ar.shortLine(for: .waiting), "افتح الآيفون")
        XCTAssertEqual(ar.shortLine(for: .stale(Date())), "افتح الآيفون")
        XCTAssertEqual(ar.shortLine(for: .partial(Date())), "افتح الآيفون")
        XCTAssertEqual(ar.shortLine(for: .signedOut), "سجّل الدخول من تطبيق الآيفون")
        XCTAssertEqual(ar.shortLine(for: .weekend), "لا محاضرات")
        XCTAssertEqual(ar.shortLine(for: .empty), "لا محاضرات")
        XCTAssertEqual(ar.shortLine(for: .finished), "انتهت محاضرات اليوم")
        XCTAssertEqual(en.shortLine(for: .waiting), "Open iPhone")
    }

    func testAnAppWithNoNounsOfItsOwnStillReadsPlainly() {
        let w = WatchKitWords.plain(arabic: true, appName: "ميزان")
        XCTAssertEqual(w.card(for: .empty, now: Date(), zone: zone)?.title, "لا شيء اليوم")
        XCTAssertEqual(w.card(for: .waiting, now: Date(), zone: zone)?.title, "افتح ميزان على الآيفون")
    }

    func testNumbersAndTheGroupLine() {
        XCTAssertEqual(ar.group(3, of: 5), "3 من 5")
        XCTAssertEqual(en.group(3, of: 5), "3 of 5")
        XCTAssertEqual(ar.step(4, of: 12), "الخطوة 4 من 12")
        XCTAssertEqual(ar.ahead(3), "بعد 3")
        XCTAssertEqual(ar.ahead(0), "تفضّل الآن")
        XCTAssertEqual(en.ahead(0), "Your turn")
        XCTAssertEqual(ar.waitingCount(8), "ينتظرك: 8")
        XCTAssertEqual(ar.waitingCount(140), "ينتظرك: 99+")
        XCTAssertEqual(ar.phoneOnly(15), "على الآيفون فقط: 15")
    }

    func testDurationsAreCountedProperlyInArabic() {
        XCTAssertEqual(ar.duration(25 * 60), "25 دقيقة")
        XCTAssertEqual(ar.duration(2 * 3600 + 10 * 60), "ساعتان و10 دقائق")
        XCTAssertEqual(ar.duration(0), "أقل من دقيقة")
        XCTAssertEqual(en.duration(3900), "1 hour 5 minutes")
    }

    func testTimesUseLatinDigitsInArabicToo() {
        let t = ar.when(date(8, 9, 5), now: date(8, 12, 0), zone: zone)
        XCTAssertEqual(t, "اليوم 09:05")
        XCTAssertEqual(ar.when(date(9, 8, 0), now: date(8, 12, 0), zone: zone), "غداً 08:00")
    }
}
