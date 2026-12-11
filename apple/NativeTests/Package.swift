// swift-tools-version:5.9
// Unit tests for the native screens' logic (cookies, JSON decoding, cache, request building, labels, work/learn/approval rules).
// The sources are symlinks to the app's own files, so the tests run the code that ships.
// Run: cd apple/NativeTests && swift test
import PackageDescription

let package = Package(
    name: "NativeCore",
    platforms: [.macOS(.v13), .iOS(.v16)],
    targets: [
        .target(name: "NativeKit", path: "Sources/NativeKit"),
        .target(name: "MajalLogic", path: "Sources/MajalLogic"),
        .target(name: "MacLogic", path: "Sources/MacLogic"),
        .testTarget(name: "NativeCoreTests", dependencies: ["NativeKit", "MajalLogic", "MacLogic"], path: "Tests/NativeCoreTests", exclude: ["majal-live-contract.json"]),
    ]
)
