import Foundation
import WidgetKit

/// The app's half of the widgets: a key once somebody is signed in, a fresh reading while the app is open, and nothing left
/// behind after sign-out, another account or another role.
@MainActor
final class MajalWidgetLink {
    static let shared = MajalWidgetLink()
    private var refreshedAt = Date.distantPast
    /// The app cannot read the session (the page holds it), so a new value per launch and per sign-out makes the next
    /// enrolment go to the server again, which binds the key to whatever session is signed in now.
    private var signIn = UUID().uuidString
    private let deviceKey = "majal.widget.device"

    private lazy var enrollment: GlanceEnrollment<MajalGlance> = {
        var source = GlanceSource<MajalGlance>.majal
        let direct = source.send
        // Enrolment goes through the app's signed-in client (session cookie and CSRF); everything else carries the key alone.
        source.send = { request in
            guard request.url?.lastPathComponent == "enroll" else { return await direct(request) }
            guard let body = request.httpBody.flatMap({ try? JSONSerialization.jsonObject(with: $0) }) as? [String: String] else { return nil }
            return await MajalWidgetLink.ask(body)
        }
        return GlanceEnrollment(source: source, prefix: "majal")
    }()

    private static func ask(_ body: [String: String]) async -> (Int, Data)? {
        do {
            try await MajalNative.shared.api.sendIgnoringBody("POST", "/api/v1/widget/enroll", json: body)
            return (200, Data())
        } catch { return nil }
    }

    private var deviceID: String {
        if let id = UserDefaults.standard.string(forKey: deviceKey) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: deviceKey)
        return id
    }

    /// A signed-in person (never the demo). A new sign-in makes a new key: the old one died with its session.
    func update(account: String, role: String) {
        let native = MajalNative.shared
        guard !account.isEmpty, native.isSignedIn, !native.demo else { return }
        var proof = ["deviceId": deviceID, "language": "ar", "signIn": signIn]
        if let device = GlanceSilent.deviceToken { proof["device"] = device }
        let owner = [account, role].joined(separator: "|")
        Task {
            _ = await enrollment.enroll(owner: owner, proof: proof)
            _ = await refresh()
        }
    }

    /// The server's reading, at most once a minute unless a push asked for it.
    @discardableResult func refresh(force: Bool = false) async -> Bool {
        guard force || Date().timeIntervalSince(refreshedAt) > 60 else { return false }
        refreshedAt = Date()
        switch await GlanceSource<MajalGlance>.majal.renew() {
        case .reading?: WidgetCenter.shared.reloadAllTimelines(); return true
        case .refused?: WidgetCenter.shared.reloadAllTimelines(); return false
        default: return false
        }
    }

    /// The session ran out by itself: the key and its reading stay; the next sign-in enrols again.
    func sessionEnded() {
        signIn = UUID().uuidString
    }

    /// The reading goes at once, then the key is withdrawn (told to the server until it answers).
    func signedOut() {
        refreshedAt = .distantPast
        signIn = UUID().uuidString
        GlanceSource<MajalGlance>.majal.vault.set(.reading, nil)
        WidgetCenter.shared.reloadAllTimelines()
        Task { await enrollment.withdraw(); WidgetCenter.shared.reloadAllTimelines() }
    }
}
