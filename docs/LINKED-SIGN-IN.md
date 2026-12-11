# «حسابٌ واحد»: linked Apple / Google sign-in

Ported from Mirasedu #400 (itself a port of schedule-kw #712, #716–#722). Majal issues its own
server sessions (HttpOnly `__session` cookie, CSRF derived from it, TOTP MFA), so this follows the
Miras pattern: the server verifies the provider's ID token itself and then issues the normal Majal
session. Firebase Auth is not involved.

## What the user sees

1. Accounts are created exactly as today (email + password registration, or `auth:bootstrap` for staff).
2. Signed in, the owner opens **أمان الحساب → الدخول عبر Apple أو Google → ربط**, confirms the
   password, and completes the provider's page.
3. From then on, on that device, the sign-in dialog shows **الدخول عبر Apple / Google**. One tap signs in.
   Owner decision: a provider's button appears only when the server enables it **and** this device has an
   account linked to it. The device flag is `localStorage["majal.linkedProviders"]`, a JSON array of provider
   names only (`"apple"` / `"google"`): no id, email, `sub` or token. It is set after a link and after a
   linked sign-in, and it is rewritten whenever a signed-in user's links list loads. A provider is removed
   from it on unlink or when the server answers «غير مربوط», and the key is deleted when the list is empty.
   The iPhone sheet is opened only from these buttons, so it follows the same flag. The flag only hides
   buttons. It grants nothing, and every server rule below still applies. The «ربط» section in أمان الحساب
   stays visible to signed-in users.
   Accounts the server refuses to link (any role off the allowlist below) see no linking UI at all: no section, no
   rows, no sheet and no disabled buttons. `/links` answers `reason: "role-excluded"` and the page hides the
   section. For such an account the device flag is left untouched.
   If the account has two-step verification on, the 6-digit code is still asked.
4. An Apple or Google identity that is not linked is refused with «غير مربوط». It never creates an account.

## Rules (all enforced server-side, `server/identity-links.ts`)

| Rule | How |
|---|---|
| Matching | Only `sha256(provider \| sub)`. The IdP email is never compared with any account email and never written to `users`. Only a masked label (`ab•••@gmail.com`) is stored for the owner's list. |
| Who may link (allowlist) | Default-deny. Only `CONSUMER` (supplier accounts included, since SUPPLIER is an account type) `HOST_OWNER` (restaurants and the other host business types) and `CREATOR` (the self-registered public role, not staff) may link. Every other role is refused: `ADMIN`, `SUPER_ADMIN`, host staff (`HOST_OPERATIONS`, `HOST_CHEF`, `HOST_FINANCE`, `HOST_MARKETING`, `HOST_SUPPORT`), and any unknown or future role. `users.role` and every organization-membership role must all be on the list. This is checked at link start, at link confirm (again inside the insert transaction), at sign-in and for the links list. Every path that grants a role, changes a membership or reactivates an account calls `enforceIdentityEligibility`, which drops the links (and writes the revocation stamp) when the account falls off the list, so a later demotion cannot bring a link back. Paths covered: moderation role and status, team invite accept / member change / removal, host provisioning, membership auto-repair, and the super-admin reactivation. |
| No admin from email | `SUPER_ADMIN_EMAILS` / admin addresses are never consulted by this code. Test: `server/identity-links.test.ts` «an IdP email equal to an admin address grants nothing». |
| Who can link | A signed-in, active, non-staff user, with CSRF and the current password every time. A wrong password counts toward the normal login lockout. |
| One-to-one | `identity_links.id` (one identity → one account) and `UNIQUE(user_id, provider)` (one per provider). |
| Revocation | Password reset (`/reset-password-verify`) and account-deletion request drop every link in the same transaction, and write `identity_revocations`; a link flow started before that can never complete. Unlink from the account screen any time. |
| Gates | Sign-in goes through the same checks as `/login`: status `ACTIVE`, lockout, MFA (code asked, never skipped), then the same session and `LOGIN_SUCCEEDED` auth event. |
| Flow binding | `state` + `nonce` are one-time (10 min). They are bound to a `bind` secret kept in the starting tab's `sessionStorage` (Firebase Hosting strips every cookie except `__session`). The result is a one-time ticket (5 min). |
| Token checks | RS256 only, against the provider's JWKS (cached 10 min); `iss`, `aud`, `azp`, `exp`, `iat` ≤ 15 min, `nonce` constant-time. Done with `node:crypto`, no new dependency. |
| Multi-instance | Flows, intents and tickets live in `identity_transients` (database), keyed by a SHA-256 of the value the browser holds. Each is taken exactly once (`DELETE` that changes one row). |
| Origin | POSTs must be same-origin (`Origin` / `Sec-Fetch-Site`). Return URLs are built only for `https://majal.web.app`, `IDENTITY_EXTRA_ORIGINS`, or localhost outside production. |
| Logs | No ID token, `sub`, ticket or email in logs, `auth_events` or `identity_link_events` (test: «no token, subject, ticket or email…»). |
| Demo sandbox | Refused (`demoGuard` blocks the routes; the router also checks the header). |
| Off by default | No `IDENTITY_*` env var → `/providers` answers `{apple:false, google:false}` and every start is refused. |

## Routes

All under `/api/v1/auth/identity`: `GET providers`, `POST signin/start`, `POST link/start`,
`GET app/start`, `GET start.js`, `GET return.js`, `GET :provider/return`, `POST :provider/complete`,
`POST redeem`, `POST link/confirm`, `GET links`, `DELETE links/:provider`. Plus `GET /app-handoff/done`
(the iPhone sheet's callback page). The test compares this list with what is registered.

## Platforms

- **Browser:** full flow (redirect to Apple/Google, back to `/api/v1/auth/identity/<p>/return`).
- **iPhone / iPad app (iOS 17.4+):** `IdentitySheet.swift` registers `webkit.messageHandlers.majalIdentity`.
  The page posts a PKCE challenge; the app opens `ASWebAuthenticationSession` on `app/start`, which ends
  on `https://majal.web.app/app-handoff/done#code=…`. Only this app receives that https callback
  (`webcredentials:majal.web.app` is already in the entitlements and the hosted AASA). The code is
  redeemed only with the verifier the page kept. Below iOS 17.4 the handler is not registered and the
  page hides the buttons.
- **Mac app, Android app:** buttons hidden (no secure sheet there yet). Linked accounts still work in the browser.

## Owner setup (nothing of this is done by the PR)

Cloud Run service `majal-app` (region `europe-west2`), env vars:

- `IDENTITY_GOOGLE_CLIENT_ID` — Google Cloud Console → APIs & Services → Credentials → OAuth client ID,
  type *Web application*. Authorised JavaScript origin `https://majal.web.app`; authorised redirect URI
  `https://majal.web.app/api/v1/auth/identity/google/return`. The OAuth consent screen needs only the
  `openid` and `email` scopes.
- `IDENTITY_APPLE_SERVICES_ID` — Apple Developer → Identifiers → Services IDs → new ID with
  *Sign in with Apple*, primary App ID `com.dralfailakawi.majal` (team `55V8UB9X3H`), domain
  `majal.web.app`, return URL `https://majal.web.app/api/v1/auth/identity/apple/return`.
  No key or client secret is needed (the code is never exchanged).
- `IDENTITY_EXTRA_ORIGINS` — optional, only if another https origin is registered with both providers.

No Firebase Hosting change is needed (`**` already rewrites to `majal-app`). The iPhone sheet reaches
users only with the next App Store build (build 10).
