# The screenshot gallery (charter 4.7)

A picture of every state of every pattern on every surface, light and dark, Arabic and English, rendered by the kit's own views
with SwiftUI `ImageRenderer` on the Mac. The catalog is code (`Tests/LiveActivityKitTests/LiveGallery.swift`); the pictures are not
committed.

## Make the gallery
From `apple/LiveActivityKit`, through the machine gate (see `~/.appstoreconnect/rel/AGENT-RULES.md`):

```
LIVE_GALLERY_DIR=<scratch folder> ~/.appstoreconnect/rel/heavy.sh swift test --filter LiveGalleryTests
open <scratch folder>/index.html
```

It writes `<pattern>-<state>/<surface>-<light|dark>-<ar|en>.png` (2x), plus `<surface>-light-<ar|en>-<ax1|ax3>.png` for the accessibility text sizes, plus `lockScreen-light-<ar|en>-x1.8.png` and `-x2.4.png` (the Lock Screen card scaled as the system scales it in StandBy), and one `index.html` contact sheet, and nothing else
outside that folder. Without `LIVE_GALLERY_DIR` the writing test is skipped. A smoke test that renders every state on every
surface in both languages, checks each picture is a real, non-blank PNG, and that Arabic and English differ, runs in every
`swift test`.

## What a catalog entry is
`LiveGalleryEntry(pattern:state:make:)`; `make(surface, english)` returns the bare card; `LiveGalleryChrome.framed` adds the picture frame (size, background, language, appearance, text size). The catalog already covers the six patterns that
have a view, plus Phase 10's `celebration` (rest and peak frame for each of the four endings), `season` (off, Ramadan, exams, competition) and `tinted` (accented and vibrant) entries (`BEAUTY.md`), with example themes for all nine progress shapes. The example colours and symbols are for the gallery only.

## How an app PR attaches its gallery
1. In the app's worktree, copy the kit (`node scripts/sync-live-activity-kit.mjs`), add the app's own entries to a catalog file in
   the app's test target or in a scratch copy: its theme (`LiveTheme`), its models in each real state, and its `accessory`/`control`
   closures with the glyph the real button uses. Do not edit `LiveGallery.swift` in the kit for one app.
2. Run the command above with the folder in the session's scratch directory.
3. Look at the pictures yourself: every state, light and dark, Arabic and English, the compact island (icon and one value, no words),
   the small family, Always-On, and the stand. Check the Arabic cards read right to left.
4. In the PR body, under `## Apple / Google / iPhone Duo`, list the states you rendered, attach (drag in) the key PNGs, say what the
   gallery cannot show (the real Dynamic Island and Lock Screen chrome, the system tint and clear styles, motion), and say which
   were seen on a device or simulator.
5. Delete the scratch folder when the task ends. Never commit PNGs, `index.html` or `.build`.
