#!/bin/sh
# iPhone Duo rules v1.1 — fails the release if an app drifts from the shared rules.
cd "$(dirname "$0")/ios/App" || exit 1
fail() { echo "duo-check: $1" >&2; exit 1; }
[ "$(shasum -a 256 App/DuoLayoutRules.swift | cut -d' ' -f1)" = "3ef3c931bf30302e133f94c900e097434471c9f4ac0f5bb6a3d92fda0ecd3e59" ] || fail "DuoLayoutRules.swift differs from rules v1.1"
grep -q "DuoLayoutRules.swift in Sources" App.xcodeproj/project.pbxproj || fail "DuoLayoutRules.swift is not in the target"
grep -rqE "SidebarButton( \{|\(action)" App --include="*.swift" && fail "floating sidebar button is back (rule q6)"
grep -rq "DuoTextScale.attach" App || fail "web text scale not attached (rule q17)"
grep -rq "duoTypeCap()" App || fail "native type cap missing (rule q17)"
grep -rq "DuoTabLoading.shared.track" App || fail "tab loading state missing (rule q16)"
grep -q "DuoRailShell" App/NativeShell.swift || fail "Duo open rail missing (rules v1.1)"
echo "duo-check: ok (rules v1.1)"
