#!/bin/sh
# iPhone Duo rules v1.1 — fails the release if an app drifts from the shared rules.
cd "$(dirname "$0")/ios/App" || exit 1
fail() { echo "duo-check: $1" >&2; exit 1; }
[ "$(shasum -a 256 App/DuoLayoutRules.swift | cut -d' ' -f1)" = "fe4e84a539cc5ba2b3bb30d3ed1586f6fecdc0bed36ebdee35e04f6f31bcd2db" ] || fail "DuoLayoutRules.swift differs from rules v1.1"
grep -q "DuoLayoutRules.swift in Sources" App.xcodeproj/project.pbxproj || fail "DuoLayoutRules.swift is not in the target"
grep -rqE "SidebarButton( \{|\(action)" App --include="*.swift" && fail "floating sidebar button is back (rule q6)"
grep -rq "DuoTextScale.attach" App || fail "web text scale not attached (rule q17)"
grep -rq "duoTypeCap()" App || fail "native type cap missing (rule q17)"
grep -rq "DuoTabLoading.shared.track" App || fail "tab loading state missing (rule q16)"
grep -q "DuoRailShell" App/NativeShell.swift || fail "Duo open rail missing (rules v1.1)"
echo "duo-check: ok (rules v1.1)"
