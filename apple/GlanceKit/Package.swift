// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "GlanceKit",
    platforms: [.macOS(.v13), .iOS(.v16)],
    targets: [
        .target(name: "GlanceKit", path: "Sources"),
        .testTarget(name: "GlanceKitTests", dependencies: ["GlanceKit"], path: "Tests/GlanceKitTests"),
    ]
)
