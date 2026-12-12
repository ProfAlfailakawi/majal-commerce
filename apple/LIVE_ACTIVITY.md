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
`start-token/remove`, `wake` (Cloud Tasks only), `state` (Android). Tables (migration 35): `live_activity_tokens`,
`live_activity_start_tokens`, `live_activity_starts`.
Cloud Run gives CPU only during requests (single container, no min-instance), so the free substitute for a timer is Cloud
Tasks: run `scripts/setup-live-activity-events.sh` once after deploying. The server then books the next wake-up at the
next moment that matters (an opening, an hour before one, every 3 minutes while a counted card is up). `wake` accepts only
the OIDC token of the `majal-live-trigger` account the script creates (env `LIVE_TASKS_QUEUE`, `LIVE_WAKE_URL`,
`LIVE_TRIGGER_SA`, `LIVE_EVENTS_HOSTS`); runs are at least 5 seconds apart. Without the script a 60-second loop that runs only while the instance
is serving someone is the safety net, so updates then wait for other traffic.

## Android
No Live Activity, and no Firebase Cloud Messaging in this app. `MajalLiveNotice` keeps an ongoing notification (a Live
Update on Android 16) with the countdown or the waiting time running on the system's own clock, refreshed when the app is
opened or left and about every 15 minutes, with one sound when a countdown becomes the open sale.

## Tests
`server/live-activity.test.ts` (state, dispatch, routes, wake), `apple/NativeTests` (`MajalLiveTests`, with the JSON
contract `majal-live-contract.json` that both sides read), `google/android` (`MajalLiveLogicTest`).
