# مجال for Windows

This packaged Windows desktop application uses WinUI 3, Fluent navigation, keyboard shortcuts, native Windows permission prompts, and Microsoft WebView2. It loads the existing application at https://majal.web.app and reads its role-aware native navigation contract so all site sections remain reachable from the desktop shell.

## Build

Open DesktopShell.csproj in Visual Studio with the Windows App SDK workload, or run this command on Windows:

    dotnet build windows/DesktopShell.csproj -c Release -p:Platform=x64 -p:AppxPackageSigningEnabled=false

The Windows MSIX GitHub Actions workflow produces an unsigned x64 package for review. Its package publisher is a development placeholder. Before Store submission, replace it with the exact publisher and package identity issued by the Microsoft Store account.

## Feature parity

Include Windows in the same feature change whenever Apple or Google behavior changes. Preserve app routes, role-based navigation, file selection, print commands, downloads, WebView popups, account access, and the device permissions enabled for this app. Authentication providers that reject embedded browsers need an approved system-browser flow. Verify each sign-in provider and each native-only feature on Windows before calling the app release-ready.

This is a native WinUI 3 desktop package, not a PWA. WebView2 hosts the existing service UI so its routes and shared data remain available. A successful package build does not certify feature parity. Before release, every capability offered by the Apple or Google app—including authentication, offline behavior, files/media, notifications, widgets, watch, and Live Activities—must have a tested Windows equivalent. Keep the pull request in draft until that audit and a Windows runtime check pass.

The `Windows parity guard` CI check requires a Windows code change in every pull request that changes native Apple or Google behavior. It runs alongside the Windows MSIX build; maintain the same account flows, roles, permissions, file actions, and app destinations across platforms.
