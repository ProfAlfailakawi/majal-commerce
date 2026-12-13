#if os(watchOS)
import SwiftUI

// MARK: - Why there is nothing to count down to (the seven standard states)

struct WatchKitStateCard: View {
    let symbol: String
    let lines: WatchKitWords.Lines
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(theme.accent)
                .accessibilityHidden(true)
            Text(lines.title)
                .font(.headline)
                .fixedSize(horizontal: false, vertical: true)
            if let detail = lines.detail {
                Text(detail)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let footnote = lines.footnote {
                Text(footnote)
                    .font(.caption2)
                    .foregroundStyle(theme.highlight)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: 16, style: .continuous).fill(theme.card)
        }
        .accessibilityElement(children: .combine)
    }
}

/// «آخر تحديث 9:10» under a reading, quiet and small; nothing when the reading is fresh.
struct WatchKitUpdatedLine: View {
    let readAt: Date
    let now: Date
    let zone: TimeZone
    let words: WatchKitWords
    @Environment(\.watchKitTheme) private var theme

    var body: some View {
        if let line = WatchKitFreshness.line(for: readAt, now: now, zone: zone, words: words) {
            Text(line)
                .font(.caption2)
                .foregroundStyle(theme.highlight)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
#endif
