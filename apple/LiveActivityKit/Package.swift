// swift-tools-version:5.9
// LiveActivityKit: the Foundation rules are tested here (`swift test`); the app compiles the same files directly.
import PackageDescription

let package = Package(
    name: "LiveActivityKit",
    platforms: [.macOS(.v13), .iOS(.v16)],
    targets: [
        .target(name: "LiveActivityKit", path: "Sources"),
        .testTarget(name: "LiveActivityKitTests", dependencies: ["LiveActivityKit"], path: "Tests/LiveActivityKitTests"),
    ]
)
