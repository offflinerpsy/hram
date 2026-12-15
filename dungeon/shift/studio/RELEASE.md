# Studio Shift — owner-only playtest, 2026-12-14

Exact app commit `c30809a75dec21bb5ad80b799384a4d630c14e24`, standalone HTML SHA-256 `d3271cddc2c250d283aa256a9e1c60254dc6e7cad9e2dbd86e38c5dbebd5afa7`. This receipt does not modify the app. The private preview and the portable ZIP package the same HTML; the previous Living Shift remains separate, and the main Temple is unchanged. For local replay download the standalone HTML via GitHub's Raw/Download control and open the saved file, not the GitHub page.

- `node dungeon/shift/build.mjs --check`
- `node dungeon/shift/playtest.cjs dungeon/shift/index.html`
- `node dungeon/shift/studio-qa.cjs dungeon/shift/index.html`
- Independent gates: 268 connected tiles, four outcomes and automatic midnight; 8/8 practice → 7/8 control → correction and 8/8; 22 decisions identical muted, sounding and missing audio. Dedup, interruption/stale resume, 20 toggles, 100 steps, source selection and sound-only information parity.
- Chrome preview: choice of audio/silent, five faders, pause/mute; 320×568 silent path sees Nox, 390×844 sound path reaches mixer. Microscope QA used procedural PCM and a simulated peak measurement, not a claim of human listening or real Safari/Android certification.
- Rollback: last accepted Living Shift app commit `0d0bbc50e2517502979dec525fbed458ed9b9696` (separate owner-only preview). No main merge, production Cloudflare change, Codex review or GitHub Actions run triggered by this studio delivery.

Post-publication native Web Audio (Chrome 156 OfflineAudioContext) on the exact HTML hash: 6/6 renders at 44.1 and 48 kHz, all buses at 100%. Peak −2.26 dBFS (eight gates plus three beds), −2.86 dBFS (mixed scene), −4.80 dBFS (finale). Not a headphone/speaker listening test. No change to shipped bytes.

## v2 — narrow-screen confirmation

Code + generated index commit `09cb12411925b75a16b593264efffa09108dea4b`, exact SHA-256 `67dc6912113c801f17b8efb8422ddf7ab2c73fcb4a635235b9166b8e0c4d1f9c`. CSS-only: separate the Cancel and Commit targets. Confirmed screenshot/Playwright full 22 decisions on actual Chromium at 1366×768 and 390×844; 320×568 two-action smoke; file:// mixer, restore and zero-network checks. Same private Site, latest archive-backed version 2. Updated portable archive contains the identical HTML. Previous release remains a rollback.


## v3 — карта этажа и объём сцены (2026-12-15)

Application commit `e6b70381bc908822ae9be4a7e8bcd351c5d181f6`; HTML SHA-256 `3fa2e79d6abb131bb96338c82840997c192c9fd21ef894a738f28807c6b63ab0`. The atlas projects the same tile grid, current gate state and shortest walking path that the world uses. Art adds local lights, visual occlusion and state-driven motion; engine and audio files unchanged. Verified open → isolation → review from the same starting tile (6 → 20 → 6 steps). Map and walking do not advance the shift clock.

Independent Chromium 158: 11/11 suites; 6 runs of the 22-decision route at 1366×768, 390×844 and 320×568, web-shape and offline; same 23:05 ending and history as v2; 4,272 BFS comparisons; save, reroute, mute, real bell and reduced-motion checks. Published owner-only. Read back live HTTP 200 with the prescribed Site service credential: application bytes match after stripping one hosting-injected footer script. Anonymous check HTTP 401; game not exposed. Portable ZIP validated against the same SHA. No Safari/device certification.

Rollback: redeploy the previous owner-only Sites v2 using its matching artifact; open the v2 ZIP if needed. No main merge, Cloudflare production/D1 edit, GitHub Actions workflow, Codex review, Azure schedule or budget change.
