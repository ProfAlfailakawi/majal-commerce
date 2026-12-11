#!/bin/sh
# iPhone Duo rules v1.0 — fails the release if an app drifts from the shared rules.
cd "$(dirname "$0")/ios/App" || exit 1
fail() { echo "duo-check: $1" >&2; exit 1; }
[ "$(shasum -a 256 App/DuoLayoutRules.swift | cut -d' ' -f1)" = "ffcd443d40d7b0502fb577801df5b9c242b18def6433886e8e6c2e093a31d24c" ] || fail "DuoLayoutRules.swift differs from rules v1.0"
grep -q "DuoLayoutRules.swift in Sources" App.xcodeproj/project.pbxproj || fail "DuoLayoutRules.swift is not in the target"
grep -rqE "SidebarButton( \{|\(action)" App --include="*.swift" && fail "floating sidebar button is back (rule q6)"
grep -rq "DuoTextScale.attach" App || fail "web text scale not attached (rule q17)"
grep -rq "duoTypeCap()" App || fail "native type cap missing (rule q17)"
grep -rq "DuoTabLoading.shared.track" App || fail "tab loading state missing (rule q16)"
echo "duo-check: ok (rules v1.0)"
