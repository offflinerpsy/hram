# Hram — continuation handoff

**26 December 2026.** [Manual release of 4d39eb5a](https://github.com/offflinerpsy/hram/issues/14#issuecomment-8092974826) · [audit](docs/AUDIT-2026-12-26.ru.md) · [issue #8](https://github.com/offflinerpsy/hram/issues/8). Review the host-specific differences before deploying.

[Personal reading rhythm](docs/PERSONAL-RHYTHM.ru.md) · Offline 14-evening pilot and profile fallback fix in review. Neither is deployed.

Use `focus20/dashboard.js`, `focus20/worker.mjs` and `dungeon/shift/index.html`. Disregard historical `--page` instructions. Release requires separate authorization, version checks and rollback preparation.

## Archive from 14 December · historical context only

Updated 14 December 2026, Europe/Minsk. Canonical repository: https://github.com/offflinerpsy/hram, branch main. Begin with the current repository and open issues, not reconstructed chat memory.

## Owner intent

A personal experimental Hram with a pixel city, persistent worker activity, memory, phrase improvement and evening audio. Product name: Hram / Храм. The owner's personal installation uses Алексей. Do not introduce a good/bad-day diary, long technical text on the home screen, or client prospecting into this product.

Calendar, astronomy and symbolic inputs are experimental features. Distinguish measurable software activity from hypotheses about external effects. Software tests cannot establish changes to reality, luck or physiology.

## Source publication repair

The original main a404f8c had 14 files covering the Dungeon prototype and documentation. The core application was missing. The source import adds 191 original source files from the dashboard, engine and P-9/P-10/P-11 operations, with clean-clone support.

The public copy has portable command paths, sample personal configuration, standard Telegram environment variables and development checks. This export changes repository copies. It does not replace the currently running private installation.

## Entry points

- `electronic-church/server.mjs`: server, scene scheduler and API.
- `electronic-church/public/index.html`: assembled city interface and top `sound11` player.
- `molba/src/molba/`: engine, adaptation, ledger, profiles, node link.
- `molba/panel/`, `molba/tools/`: UI fragments, builders, memory and synchronization.
- `molba/deploy/cloudflare/p8/`: cloud editor.
- `molba/deploy/cloudflare/p6-domain-20261214/main.mjs`: latest imported protected dashboard Worker. p6 retains the earlier variant and shared schema.
- `hram-azure-p9/`: research, sequence optimization, Azure and publication.
- `hram-azure-p9/evening/`: 60-second stereo audio and private delivery.
- `dungeon/index.html`: early Dungeon prototype.
- `docs/CONFIGURATION.md`: environment setup.

## Evening audio

Accepted time: 00:00 Europe/Minsk, rendering the completed day. Retry window ends at 00:25. Preserve the private-recipient check, one receipt per date and pending status on an ambiguous outcome. Reconcile an uncertain send before retrying.

The private installation previously had verified delivery and a published player. This source transfer is not a fresh check of today's delivery. Private receipts and recordings must stay out of public Git. The installed sender has not yet been migrated off its Mac host.

## Dungeon backlog

Build a separate pixel-art building within the main city. Roles: guards, shift chief, warden and detained workers. Admission is based on evidence of misleading reports, failed evaluation or manipulated metrics. Each case needs evidence, a finite term, a specific challenge, independently checked results, appeal and release.

The owner proposed scheduled game meals whose funding and variety depend on actual donations. Current donations and controls are demonstrations. No payment provider or real budget model is integrated. Earlier arbitrary restrictions are proposals, not owner-approved rules.

Challenges should target observable errors and yield verifiable improvements. Versioned rules, holdout tasks, independently computed scores and decision history are planned. The prototype does not implement this runtime.

## Language and infrastructure

The main UI remains predominantly Russian. Full RU/EN localization is pending. README and handoff are bilingual. Historical internal directory names remain for compatibility.

Azure milestones and daily spend are a separate private tracker task, AOC-45. This export neither changes spending nor verifies program eligibility.

The Mac BB tracker records the export as P-11, previous audio/dashboard work as P-9, and domains as P-10. GitHub Issues is the public continuation backlog.

## Next-session procedure

1. Read README, AGENTS, this handoff and open issues.
2. Inspect main and local changes without overwriting unrelated work.
3. Use `npm start`, `npm run check`, and `npm test` for relevant changes.
4. Configure actual integrations separately. Keep private data out of public Git.
5. Complete the next issue and record evidence, limitations and commit.

Next milestones: integrated Dungeon, real evaluation workflow, full localization, reproducible cloud deployment and host-independent evening delivery. Documentation alone does not mean these features are implemented.

## Pixel UI deployment · 14 Dec 2026

PR #5 was merged to main as `c82dfa14909ac52872cc1650c03607c89e92c8f7`. The cloud/local host detection was then corrected without hardcoded production hostnames in `24bda3f1eaadad0aba3374b349259022bdb6d261`. Both commits are on GitHub main.

The main page is live on the existing protected `hram` Worker through the single D1 `current.ui` row. The Worker source and APIs were not changed. The player, memory and other D1 rows were not overwritten. The HTML SHA-256 matches GitHub main, the local production copy and D1: `01e16909b7853406dd14611cf2f40aa31dc9a2b05628cae572c8729b263b9261`. URL: https://hram.offflinerpsy.workers.dev/ (Cloudflare Access).

Post-merge validation: 55 JS tests, 28 Python tests, 4 Deft build tests; Deft check reports `main: up to date` and `dungeon: up to date`. No runtime CDN/script/style requests.

`dungeon/index.html` is updated but remains a separate demo, not integrated into the main city. GitHub Pages workflow cannot run because the GitHub Actions account is locked due to a billing issue (run 49300807149). Alternative publication without bypassing Access is tracked in issue #6. Do not claim that the standalone Dungeon is already live.

## Manual Dungeon deployment · 14 Dec 2026

The Dungeon page is now live at `https://hram.offflinerpsy.workers.dev/dungeon`, behind the same Cloudflare Access application as `/`. No GitHub Actions or GitHub Pages workflow was used. Deployment was performed manually through the Cloudflare API: a compressed static HTML snapshot was added as the D1 `current.dungeon` row, and the existing `hram` Worker was updated to serve `/dungeon` from that row. Existing D1 `ui`, API endpoints, player/audio data, bindings, domain and Access authorization were preserved.

The unauthenticated `/dungeon` request was verified to redirect to the existing Cloudflare Access login with `/dungeon` as its return path. The D1 HTML was decompressed and verified against `dungeon/index.html` (SHA-256 `4822fdae7a076dc56c5e63417ac2a1b0f71009386aef0f0f8480cce8714ee084`).

> **Obsolete.** This command is disabled to preserve both pages.
