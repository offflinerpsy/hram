# Architecture & roadmap

## v0.1 — browser prototype
Static HTML, CSS, and Canvas; no dependencies and no network calls. Pixel-art scene is decorative; state is local to the browser session. The prototype demonstrates roles, cells, incidents, restorative challenges, food schedule, donation cosmetics, timers, and RU/EN localization. No model is executed or connected.

## v0.2
- TypeScript modules and typed domain schema.
- Immutable case ledger with evidence, decision history, rubric version, appeal, and review deadlines.
- Deterministic challenge runner with mock agents and fixtures.
- Separate evaluator from agent runtime; sandbox adapters behind a narrow interface.
- Exportable JSON/JSONL audit bundles.

## v0.3
- Optional Inspect AI adapter and sandbox providers.
- Model, harness, and version provenance; repeated trials and confidence intervals.
- Role-based UI permissions and signed operator decisions.
- SQLite local persistence first; optional D1 adapter only after threat model and migration tests.

## Security boundaries
- No credentials in browser or repository.
- No production accounts, customer data, or unrestricted network access in challenges.
- Sandbox is the enforcement boundary; UI labels are not security controls.
- Challenge runner uses explicit allowlists, resource limits, timeouts, and disposable workspaces.
- Donations never affect evaluation, confinement, basic food, or appeal rights.

## v0.1 acceptance
- Loads offline in a current browser.
- RU and EN cover all visible labels and actions.
- Cell assignment and release are deterministic.
- Expired detention is marked for review, not silently extended.
- Basic food remains available at zero donations.
- No external requests, API keys, analytics, or real-agent execution.