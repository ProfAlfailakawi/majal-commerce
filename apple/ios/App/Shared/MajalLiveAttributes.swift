#if canImport(ActivityKit)
import ActivityKit

/// Shared by the app (which starts and updates the activity) and the widget extension (which draws it).
@available(iOS 16.1, *)
struct MajalLiveAttributes: ActivityAttributes {
    typealias ContentState = MajalLiveState
    var identity: MajalLiveIdentity
}
#endif
