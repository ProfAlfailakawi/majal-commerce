import SwiftUI

// MARK: - Loading state machine (cache first, then network)

enum KitLoadState<T> {
    case idle
    case loading
    /// `stale`: shown from the offline cache, the network answer has not arrived (or failed).
    case loaded(T, stale: Bool, savedAt: Date?)
    case failed(KitError)

    var value: T? { if case .loaded(let v, _, _) = self { return v }; return nil }
}

/// One read of one endpoint. Opens from the cache at once, then refreshes; if the refresh
/// fails the cached reading stays on screen with an «offline» line instead of an empty error.
@MainActor
final class KitResource<T: Codable>: ObservableObject {
    @Published private(set) var state: KitLoadState<T> = .idle
    @Published private(set) var refreshing = false
    /// Why the reading on screen is not fresh (nil when it is).
    @Published private(set) var staleReason: KitError?
    private var key: String?

    var value: T? { state.value }

    /// Put a value on screen directly (after a write the server answered with the new state).
    func replace(_ value: T) { state = .loaded(value, stale: false, savedAt: Date()); staleReason = nil }

    func load(key plainKey: String, store: KitStore?, force: Bool = false, fetch: @escaping () async throws -> T) async {
        // The reading belongs to the person it was made for: another identity is another key,
        // so a role switch or a new sign-in never shows the previous person's numbers while loading.
        let who = store?.identity
        let key = plainKey + "|" + (who ?? "")
        if self.key != key { self.key = key; state = .idle; staleReason = nil }
        if !force, case .loaded(_, false, let at) = state, let at, Date().timeIntervalSince(at) < 20 { return }
        if state.value == nil {
            if let cached = store?.load(T.self, key: plainKey) { state = .loaded(cached.value, stale: true, savedAt: cached.savedAt) }
            else { state = .loading }
        }
        refreshing = true
        defer { refreshing = false }
        do {
            let fresh = try await fetch()
            guard self.key == key, store?.identity == who else { return }
            store?.save(fresh, key: plainKey)
            state = .loaded(fresh, stale: false, savedAt: Date())
            staleReason = nil
        } catch let error as KitError {
            guard self.key == key, error != .cancelled else { return }
            if case .loaded(let v, _, let at) = state {
                state = .loaded(v, stale: true, savedAt: at)
                staleReason = error
            } else { state = .failed(error) }
        } catch is CancellationError {
            return
        } catch {
            if state.value == nil { state = .failed(.server(0, error.localizedDescription)) }
        }
    }
}

// MARK: - Views

/// Shows the right thing for each state; the content closure only sees real data.
struct KitResourceView<T: Codable, Content: View>: View {
    @ObservedObject var resource: KitResource<T>
    var skeletonRows = 5
    var retry: () -> Void
    @ViewBuilder var content: (T) -> Content

    var body: some View {
        switch resource.state {
        case .idle, .loading:
            KitSkeletonList(rows: skeletonRows)
        case .failed(let error):
            KitErrorView(error: error, retry: retry)
        case .loaded(let value, let stale, let savedAt):
            VStack(spacing: 0) {
                if stale { KitStaleBanner(savedAt: savedAt, reason: resource.staleReason, retry: retry) }
                content(value)
            }
        }
    }
}

struct KitStaleBanner: View {
    let savedAt: Date?
    let reason: KitError?
    var retry: () -> Void
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.slash").imageScale(.small)
            Text(line).font(.footnote).lineLimit(2)
            Spacer(minLength: 4)
            Button(KitConfig.say("حدّث", "Refresh"), action: retry).font(.footnote.weight(.semibold))
        }
        .foregroundStyle(KitTheme.warning)
        .padding(.horizontal, KitTheme.Space.l).padding(.vertical, 8)
        .background(KitTheme.warning.opacity(0.12))
        .accessibilityElement(children: .combine)
    }
    private var line: String {
        let base = reason?.message ?? KitConfig.say("آخر قراءة محفوظة", "Last saved reading")
        guard let savedAt else { return base }
        let f = RelativeDateTimeFormatter(); f.locale = Locale(identifier: KitConfig.english ? "en" : "ar"); f.unitsStyle = .short
        return "\(base) — " + KitConfig.say("قراءة ", "read ") + f.localizedString(for: savedAt, relativeTo: Date())
    }
}

struct KitEmptyView: View {
    let symbol: String
    let title: String
    var message: String?
    var actionTitle: String?
    var action: (() -> Void)?
    var body: some View {
        VStack(spacing: KitTheme.Space.m) {
            Image(systemName: symbol).font(.system(size: 38, weight: .light)).foregroundStyle(KitTheme.accent.opacity(0.8))
            Text(title).font(KitTheme.headline()).multilineTextAlignment(.center)
            if let message { Text(message).font(.subheadline).foregroundStyle(KitTheme.textSecondary).multilineTextAlignment(.center) }
            if let actionTitle, let action {
                Button(actionTitle, action: action).buttonStyle(.bordered).tint(KitTheme.accent)
            }
        }
        .frame(maxWidth: 360).padding(KitTheme.Space.xl)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}

struct KitErrorView: View {
    let error: KitError
    var retry: () -> Void
    var body: some View {
        let symbol: String = {
            switch error {
            case .offline, .timeout: return "wifi.slash"
            case .unauthorized: return "lock"
            case .forbidden: return "hand.raised"
            default: return "exclamationmark.triangle"
            }
        }()
        KitEmptyView(symbol: symbol, title: error.message,
                     message: error == .unauthorized ? KitConfig.say("افتح الصفحة الرئيسية من الويب لتسجيل الدخول.", "Open the home page on the web to sign in.") : nil,
                     actionTitle: error == .unauthorized ? nil : KitConfig.say("أعد المحاولة", "Try again"), action: retry)
    }
}

// MARK: - Skeleton (shimmer)

private struct KitShimmer: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var phase: CGFloat = -1
    func body(content: Content) -> some View {
        content
            .overlay {
                if !reduceMotion {
                    GeometryReader { g in
                        LinearGradient(colors: [.clear, Color.white.opacity(0.35), .clear], startPoint: .leading, endPoint: .trailing)
                            .frame(width: g.size.width * 0.6)
                            .offset(x: phase * g.size.width * 1.6)
                    }
                    .mask(content)
                    .allowsHitTesting(false)
                }
            }
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.linear(duration: 1.3).repeatForever(autoreverses: false)) { phase = 1 }
            }
    }
}

struct KitSkeletonBlock: View {
    var height: CGFloat = 16
    var width: CGFloat? = nil
    var body: some View {
        RoundedRectangle(cornerRadius: 6, style: .continuous)
            .fill(KitTheme.separator.opacity(0.7))
            .frame(width: width, height: height)
    }
}

struct KitSkeletonList: View {
    var rows = 5
    var body: some View {
        VStack(spacing: KitTheme.Space.m) {
            ForEach(0..<rows, id: \.self) { _ in
                VStack(alignment: .leading, spacing: 10) {
                    KitSkeletonBlock(height: 14, width: 160)
                    KitSkeletonBlock(height: 12)
                    KitSkeletonBlock(height: 12, width: 220)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .kitCard()
            }
        }
        .padding(KitTheme.Space.l)
        .modifier(KitShimmer())
        .frame(maxHeight: .infinity, alignment: .top)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(KitConfig.say("جارٍ التحميل", "Loading"))
    }
}
