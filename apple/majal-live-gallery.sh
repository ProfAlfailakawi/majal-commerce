#!/bin/bash
# Renders Majal's Live Activity gallery (phase 7) on the Mac: every card state on every surface, light and dark, Arabic and English.
# The kit is copied into a scratch folder together with Majal's pure card sources and apple/MajalLiveGallery, so apple/LiveActivityKit
# is never touched. Run it through the machine gate, with the output folder in the scratch directory:
#   LIVE_GALLERY_DIR=<scratch>/majal-gallery ~/.appstoreconnect/rel/heavy.sh apple/majal-live-gallery.sh
# Nothing is written outside LIVE_GALLERY_DIR and the scratch copy, which is removed at the end.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
: "${LIVE_GALLERY_DIR:?set LIVE_GALLERY_DIR to a scratch folder}"
work="$(mktemp -d "${TMPDIR:-/tmp}/majal-live-gallery.XXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/Sources" "$work/Tests/LiveActivityKitTests"
cp "$here/LiveActivityKit/Package.swift" "$work/Package.swift"
cp "$here/LiveActivityKit/Sources/"*.swift "$work/Sources/"
cp "$here/LiveActivityKit/Tests/LiveActivityKitTests/LiveGallery.swift" "$work/Tests/LiveActivityKitTests/"
app="$here/ios/App/Shared"
cp "$app/MajalLive.swift" "$app/MajalLiveCards.swift" "$app/MajalLiveTheme.swift" "$app/MajalShared.swift" "$app/MajalBriefing.swift" "$work/Sources/"
cp "$here/MajalLiveGallery/MajalLiveGallery.swift" "$work/Tests/LiveActivityKitTests/"
cd "$work"
swift test --filter MajalLiveGalleryTests
