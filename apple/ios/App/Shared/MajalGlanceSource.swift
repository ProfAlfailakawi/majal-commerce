import Foundation

extension GlanceSource where Reading == MajalGlance {
    /// The app and its widgets open the same drawer of the shared keychain group.
    static var majal: GlanceSource<MajalGlance> {
        GlanceSource(vault: GlanceVault(service: MajalShared.service, accessGroup: MajalShared.accessGroup),
                     baseURL: URL(string: "https://majal.web.app")!, path: "/api/v1/widget")
    }

    /// `refresh`, and a refused key also drops the app's briefing: otherwise its old lines would come back.
    func renew() async -> GlanceAnswer<MajalGlance>? {
        let answer = await refresh()
        if answer == .refused { MajalShared.clear() }
        return answer
    }
}
