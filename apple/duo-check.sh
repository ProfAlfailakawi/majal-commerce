#!/bin/sh
# iPhone Duo rules v1.0 — fails the release if an app drifts from the shared rules.
cd "$(dirname "$0")/ios/App" || exit 1
fail() { echo "duo-check: $1" >&2; exit 1; }
[ "$(shasum -a 256 App/DuoLayoutRules.swift | cut -d' ' -f1)" = "d13409a8bc0837a225b0c0f712193d75712722d3ea58bf3eb6b773ca3ab7026a" ] || fail "DuoLayoutRules.swift differs from rules v1.0"
grep -q "DuoLayoutRules.swift in Sources" App.xcodeproj/project.pbxproj || fail "DuoLayoutRules.swift is not in the target"
grep -rqE "SidebarButton( \{|\(action)" App --include="*.swift" && fail "floating sidebar button is back (rule q6)"
grep -rq "DuoTextScale.attach" App || fail "web text scale not attached (rule q17)"
grep -rq "duoTypeCap()" App || fail "native type cap missing (rule q17)"
grep -rq "DuoTabLoading.shared.track" App || fail "tab loading state missing (rule q16)"
echo "duo-check: ok (rules v1.0)"
