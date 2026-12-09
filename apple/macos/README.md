# مجال for macOS

A native SwiftUI window (target `MajalMac`, same bundle ID and marketing version as the iOS app):

- **Sidebar** (NavigationSplitView): the account's real sections, exactly as the page publishes them
  (`window.__nativeNav`), grouped as the page groups them; ⌘1…⌘9, ⌘R refresh, ⌘F quick search,
  ⌘, Settings (theme تلقائي/نهاري/ليلي, reopen last section, page zoom). The last section and the
  sidebar state are restored at launch.
- **Native screens**, compiled from `apple/ios/App/App` (NativeKit, Screens, Screens/Logic, Shared):
  the market (consumer), the war room (host), approvals (admin), and the creator and supplier homes.
  They read real data through the page's own session (MajalWebTransport), like iOS.
- **Web container** (`MacWeb.swift`) for everything else, in the same window: JS alert/confirm/prompt
  panels, `<input type=file>` open panel, pop-ups in a child web view sheet, downloads with a save
  panel (Downloads), `window.print()` → the Mac print panel. Camera/microphone are denied (unused).
- **Navigation policy** (`MacNavigationPolicy.swift`, unit-tested in `apple/NativeTests`): only
  main-frame navigations are judged; the site stays in the app, other https pages open in the
  default browser. Once the page goes to a payment gateway, *every* main-frame step (gateway, bank,
  3-D Secure, return) stays in the app until the window is back on the site; a POST is never handed
  to the browser.
- **Sign-in** is the site's own e-mail form (and its authenticator code), inside the window.

Build without signing:

```sh
xcodebuild -project apple/macos/MajalMac.xcodeproj -scheme MajalMac -destination 'platform=macOS' CODE_SIGNING_ALLOWED=NO build
```
