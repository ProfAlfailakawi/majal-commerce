# مجال for macOS

Standalone macOS application with its own SwiftUI window, native navigation and menu commands, resizable desktop layout, and sandboxed WebKit session. It loads the existing first-party website at https://majal.web.app; account access and business data continue to use the existing site and services.

The WebKit view keeps first-party and explicitly configured authentication domains in the app. Other HTTPS links open in the user's default browser. Debug and Release both use the system WebKit store so the user's sign-in state behaves consistently.

Build without signing:

```sh
xcodebuild -project apple/macos/MajalMac.xcodeproj -scheme MajalMac -destination 'generic/platform=macOS' CODE_SIGNING_ALLOWED=NO build
```

This initial Mac target is build-verified before App Store Connect submission.
