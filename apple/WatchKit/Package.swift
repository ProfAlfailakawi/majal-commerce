// swift-tools-version:5.9
// WatchKit (the family's Apple Watch foundation): the Foundation rules are tested here (`swift test`, on the Mac);
// the apps compile the same files directly. `Sources/Core` is pure logic and builds everywhere (the iPhone sender
// included); `Sources/Views` is SwiftUI for watchOS only and is compiled by the two watch targets.
// The module is called WatchKitKit so it can never be confused with Apple's own WatchKit framework.
import PackageDescription

let package = Package(
    name: "WatchKitKit",
    platforms: [.macOS(.v13), .iOS(.v16), .watchOS(.v10)],
    targets: [
        .target(name: "WatchKitKit", path: "Sources"),
        .testTarget(name: "WatchKitTests", dependencies: ["WatchKitKit"], path: "Tests/WatchKitTests"),
    ]
)
