# Live Activity: a launch you follow, and the orders waiting to be handed over

Shared mechanics: `apple/LiveActivityKit/README.md` (copied byte for byte from Order). This file says what Majal's card does.

## What it shows
- A consumer: a launch by a creator they follow, or one they wait for. A countdown to the opening, then the stock left
  with a meter, then «sold out».
- A host's staff: how many paid orders wait to be handed over, how long the oldest has waited (a count-up that runs on
  its own), and the number of capacity alerts.
- The Apple Watch Smart Stack and CarPlay get their own small view; the Always-On display gets quieter colours; the card
  is one sentence to VoiceOver; text stops growing at the first accessibility size; a stale card says so in the card and
  in the Island; the staff numbers are privacy-sensitive.

Never shown: names, phones, addresses, amounts, or what is in an order. A launch's public name, counts and times only.
Not done: spoken output of any kind.

## When it starts
- In the app: when the market (consumer) or the war room (staff) loads and there is something to show.
- From the server (iOS 17.2+): an hour before a launch opens, on the phones of people who follow its creator with alerts
  on or are on its waitlist, once per device and launch (a person's second phone is started too: the card's registration names the phone that holds it, and only that phone is skipped). The start carries a one-time ticket for that card only, so the
  app can register the card's update token even when it was launched in the background with no page.
  The server only reads launches, orders and stock; nothing in payment, cart, checkout or loyalty code calls it.

The app moves a card only from a reading the network just confirmed; a cached or failed refresh never overwrites what the server pushed.

## Updates, alerts, end
Push on every change; priority 10 when the phase moves, 5 for a count; repeated at priority 5 before the 30-minute stale
date while the card can still be alive (the system ends a card after 8 hours). A countdown goes stale at the opening and is
not repeated. One alert, when the sale opens, and it carries no sound when the person already has the app's alerts on (that
notification is the sound). Sold out and «all handed over» stay 8 minutes and are never ended twice; a launch that is paused
or gone ends at once. The server re-checks who may hold each card on every run (suspended, administrator, a staff member of
another organisation) and ends the rest. «إخفاء», a swipe, sign-out or switching Live Activities off unregisters the token
natively, retried at the next launch.

## Server
Routes under `/api/v1/live-activity/`: `register` (signed-in page, or the ticket), `unregister`, `start-token`,
`start-token/remove`, `android-token` and its proof-based remove route, `wake` (Cloud Tasks only), `state` (Android). Tables
(migrations 35–37): `live_activity_tokens`, `live_activity_start_tokens`, `live_activity_starts`, and the Android token
and generation-revocation tables.
Cloud Run gives CPU only during requests (single container, no min-instance), so the free substitute for a timer is Cloud
Tasks: run `scripts/setup-live-activity-events.sh` once after deploying. The server then books the next wake-up at the
next moment that matters (an opening, an hour before one, every 3 minutes while a counted card is up). `wake` accepts only
the OIDC token of the `majal-live-trigger` account the script creates (env `LIVE_TASKS_QUEUE`, `LIVE_WAKE_URL`,
`LIVE_TRIGGER_SA`, `LIVE_EVENTS_HOSTS`); runs are at least 5 seconds apart. Without the script a 60-second loop that runs only while the instance
is serving someone is the safety net, so updates then wait for other traffic.

## Android
No ActivityKit equivalent is available on Android. `MajalLiveNotice` keeps one standard ongoing notification, refreshed
when the app is opened or left and by its periodic `JobService`. With notification permission granted and a signed-in
account, the app also registers an authenticated FCM token; when `MAJAL_ANDROID_LIVE_FCM=1`, Cloud Tasks can send data-only
start/update/end events through the same read-only card selection. FCM delivery has no text and does not call the network
in the receiver. Android 16 promotion is not requested: an upcoming launch reminder does not meet Android's active,
user-initiated Live Update criteria. Doze may delay the JobService fallback; closed-app delivery, Doze and device surfaces
have not been verified on a physical Android device.

## Tests
`server/live-activity.test.ts` (state, dispatch, routes, wake), `apple/NativeTests` (`MajalLiveTests`, with the JSON
contract `majal-live-contract.json` that both sides read), `google/android` (`MajalLiveLogicTest`).

## Phase 7: what a person waits for (cards beyond the launch and the queue)
Seven more cards, all read-only and all drawn with the kit's shared patterns (`LivePatternView`) in Majal's own colours (`MajalLiveTheme`: midnight navy and brass, system symbols only, no image, so no logo).

| Card | Who | What it says | Pattern | Server key |
|---|---|---|---|---|
| order | a buyer | «قيد التجهيز» until the order is handed over, then «تم التسليم» | approval path (2 stations) | `order:<id>` |
| decide | creator, facility owner, supervisor | how many decisions wait (access requests, offers, signatures; a supervisor's approval queues) and how long the oldest has waited | queue | `decide` |
| gates | facility owner | launch readiness «5/7», then «جاهز للإطلاق» (the one decisive moment: priority 10 and one sound) | numbered steps | `gates` |
| mine | creator | units left of the cap while the creator's own launch sells; «نفدت الكمية» | drain gauge | `mine:<launch>` |
| review | creator | a product waiting for the administration's review, then «تم الاعتماد» or «أُعيد بملاحظات» (never the note) | approval path (3 stations) | `review` |
| verify | supplier | the supplier verification status only (never the registration number or the note) | approval path (3 stations) | `verify` |
| waitlist | marketing staff | how many people wait for the next opening inside 3 hours, and when it opens | deadline | `waitlist` |

**One card per person.** The server lists every moment a person could be shown, ranks them with the kit's comparator (class, earlier end, written rank; the table is in `server/live-activity-cards.ts` `RANK` and `MajalLiveCards.rank`, pinned by `majal-live-contract.json`), keeps the first and ends any held card that is not first. The first carries «و2 غيرها». A device that holds a Phase 1 card with nothing better beside it keeps it exactly as before.
**How they start.** The app asks `GET /live-activity/cards` when it opens or comes forward (`MajalNative.refreshOutside`), starts the card the server named (when the system allows Live Activities; nothing is asked of the person), and registers its update token; the server keeps it fresh and ends it. Only a launch is started by the server's push-to-start. Nothing new runs always-on: the same Cloud Tasks wake-ups (and the 60-second loop that runs only while the instance serves someone) carry these readings.
**Priority.** 5 is silent. 10 is only for a decisive moment: a sale opening (launch) and a launch gate becoming complete. A change of count or phase on a newer card is a silent 5; its first push is a 5.
**«إخفاء».** Remembers the event (a new event of the same card shows again), not the card.
**Never shown:** names, addresses, amounts, an order's contents, a product's title, a note, a registration number. The settlement, the cart, the payment link and loyalty are not cards. The Lock Screen strings are pinned in `MajalLiveCardsTests.testEveryLockScreenStringIsAStatusACountOrATime`.
**Gallery.** `LIVE_GALLERY_DIR=<scratch> ~/.appstoreconnect/rel/heavy.sh apple/majal-live-gallery.sh` renders every state (the catalog is `apple/MajalLiveGallery`); the kit is copied to a scratch folder, never edited.
**Deferred (section 8 decisions, not assumed):** a settlement or payout card, loyalty, a cart or checkout card, any pay button or link, spoken output, and mounting the kit's control-centre page (`LiveControlCenterView`).

### Phase 7 review round (older apps, ages, words)
- **A held card is ended for a better one only when the better card is held on a device of the same person** (proof the app follows `/cards`) **or is a launch about to open** (the server starts it). Otherwise the held card stays, and `/cards` swaps it when the new app comes forward. An older app therefore never loses a card to a replacement it cannot start, and never loops start/end. A waitlist of zero is not an event: no card.
- **An ending gets its last render and its linger** even when something else is first («تم التسليم» is shown, not dropped).
- **Alert text per kind:** `GATES_READY_ALERT` («جاهزية الإطلاق اكتملت») for the gates card, always with a sound (no other notification says it); `OPENED_ALERT` only for a sale opening.
- **Age caps:** the decide card lives 24 h after its newest request, the gates card 24 h after the last change to that gate (a new change brings it back). Cards other than launch/fulfil are looked at every 15 minutes (`WAKE_SLOW_MS`), launch/fulfil keep the 3-minute interval.
- **Stale:** `context.isStale` marks the new cards old (dimmed, never current); the push's stale-date is the opening for a waitlist countdown. The waiting list's hero is the system timer (`Text(timerInterval:)`), never `0:00`; at the time it reads «حان الموعد».
- **/register** for the new kinds uses the membership-validated organisation, like `/cards` and the dispatch.
- **App:** `/cards` runs beside the Phase 1 readings with an 8-second ceiling; a failed read clears `chosenCardKey` so Phase 1 is not stood down for a card that may be gone. Review and verify say «الحالة الآن» above the station name.
- **Delta round:** a soon launch counts as a replacement only when this device has a start token and the person follows with alerts on or waits for it (or the device already holds the launch card). «Held» is per device: a card is ended only on a device that itself holds (or will be started) the better one. A waitlist's opening is its own wake-up. The gates age cap also counts the organisation's own update (a verification that makes 7/7 brings the card back). The compact and minimal islands show an icon for the waiting list, never a static clock.
- **Push-start is the exact predicate of `remoteStarts`:** a soon launch counts as a replacement only inside `START_LEAD_MS` (1 hour, not the 3-hour «soon» window) and only while no `live_activity_starts` claim exists for that device and launch (a claimed start does not come again).
- **Unverified assumption (gates age cap):** the «last change» query reads `organizations.updated_at`, but no code in this repository writes an organisation's verification after it is created (only sign-up and the seed script insert it; supplier verification, `ecosystem.ts`, is a different table and does touch its own `updated_at`). Whatever verifies a host organisation therefore happens outside this repo (a manual or external change), and whether it touches `updated_at` is not known. If it does not, a verification that makes 7/7 would not revive an aged-out gates card until another gate item or the collaboration changes. No other timestamp for it exists to read.

### Phase 10: identity touches, one celebration, Ramadan (kit sync + wiring)
- **One celebration (charter 4.4 «تم التوصيل»):** only a customer's own order that was handed over («تم التسليم», read-only tracking). Never a launch, decision, review, verification, gate or stock card, and never a payment, refund or dispute state (none has a card). A short check bounce on the leading glyph, once, 1.2 s, no sound, no speech; off under Reduce Motion and on the dimmed Always-On display. The Lock Screen card and the expanded island each play it once (`slot` «lock» and «expanded»); the compact, minimal and Watch small views never do.
- **Real time only:** the server's delivered card carries the new optional `finalAt` (the order's own update time; `server/live-activity-cards.ts` `readOrder`). The app celebrates only if `finalAt` is at most 90 seconds old, the data is not stale and the order's key has not played on this device. A state without `finalAt` (an older server) never celebrates; there is no fallback to the time of the render. Older apps ignore the key. **Deploy the server before the app build.**
- **Ramadan:** the kit computes it on the device (Umm al-Qura table); Majal injects no exam or competition dates, so those seasons never happen. A small moon on the non-compact cards; the app's colours, words, symbols and layout do not change.
- **Switches:** `MajalLiveBeauty.celebrationEnabled` and `seasonsEnabled` (compile-time kill flags, default on). There is no per-person switch: the extension cannot read the app's settings without an App Group, and none is added (the kit's control-centre page stays unmounted).
- **Tinted/clear:** `LiveRenderStyleReader` wraps the cards; best effort, a no-op until the system sets a mode, unverified on a device.
- **Gallery:** `celebration`, `season` and `tinted` entries are in `apple/MajalLiveGallery`.
