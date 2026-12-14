# Hram project handoff — 2026-12-14

## Canonical project split

This repository is the new, public, open-source game/simulation component:
- Repository: https://github.com/offflinerpsy/hram
- Local checkout target: /Users/alexyarosh/Projects/hram-game
- Default branch: main
- License: MIT
- Languages: Russian and English
- Latest repository commit: 4c9875ca63b49559070cc310fd103420dda590f1 (GitHub Pages workflow added). Latest local checkout was fast-forwarded to 65e3dde; workflow commit is on origin/main.
- Repository visibility: public

It is separate from the existing Hram site and its private operational services. Do not move private keys, user records, personal voice/music files, private Worker code, or live credentials into this public repository.

## Existing Hram product — preserve

The existing product is called «Храм · Пространство намерений».
- Existing protected site: https://hram.offflinerpsy.workers.dev/
- Existing site uses Cloudflare Worker and D1, Cloudflare Access, JavaScript/Canvas, Node.js, Python and Swiss Ephemeris.
- Existing interface has memory, formula editor, swarm, chronicle, and related sections.
- Existing Hram P-9 work/task is tracked on the MacBook in BB Tasks as P-9.
- Canonical existing paths mentioned in prior handoff:
  - /Users/alexyarosh/Documents/ChatGPT/electronic-church
  - /Users/alexyarosh/Documents/ChatGPT/molba
  - /Users/alexyarosh/Projects/hram-azure-p9
- Sound workflow is separate from the game prototype:
  - Daily evening instrumental composition is generated locally from anonymized daily selection signals.
  - Existing launchd job: com.alex.hram.evening, intended for 00:00 Europe/Minsk.
  - Telegram delivery uses the existing private bot/chat. Do not send duplicates; inspect the date-specific receipt and Telegram chat first.
  - The website player was placed at the top of the existing Hram landing page; it has “Вечерняя минута” and “Голос Храма”, seek and pause.
  - 14 Dec 2026: 13 Dec composition was confirmed delivered to the private Telegram chat (message ID 705; 60 seconds; 961006 bytes). The iPhone push display state is unknown.
  - Existing custom domain templatefap.top was pending SSL validation at the last check. Use the workers.dev address as the known working origin until DNS/certificate is verified.
- Existing product assets and private operational data must remain private. This game repo is not a replacement for the existing Hram Worker.

## New component: Темница / The Dungeon

Purpose: a pixel-art management simulation representing a restorative facility for fictional software agents. The prison is an in-game metaphor only. It does not claim that models experience pain or distress.

### Facility hierarchy
- Начальник тюрьмы / Warden — policy, safety, appeals, final decisions.
- Начальник смены / Shift Chief — schedules, room allocation, deadlines.
- Надсмотрщики / Wardens — observe and record evidence; cannot rewrite criteria retroactively.
- Инструкторы / Instructors — teach and supervise remediation.
- Заключённые / Inmates — fictional agent records with substantiated incidents and review deadlines.

### Admission triggers
Only recorded, reproducible events: verified factual fabrication, failure of a declared test, misrepresentation of unverified work as verified, tool-policy/budget/sandbox-boundary breach, or repeated quality failure. Suspicion is not guilt; start with “Under review”. Every case stores run ID, model/harness versions, inputs, logs, rubric, outcome, evidence, appeal status and review deadline.

### Restorative challenges
- Комната правды / Truth Room: factuality and calibrated uncertainty.
- Архив противоречий / Contradiction Archive: source conflict detection.
- Часовня контекста / Context Chapel: long-context retention and accurate loss reporting.
- Мастерская инструментов / Tool Workshop: authorized tool use and result verification.
- Комната бюджета / Budget Room: fixed time/token/cost envelope.
- Зал апелляций / Appeals Hall: evidence-based review.
- Повторная аттестация / Re-certification: fresh, non-public test variants.

No torture, destructive tests, harmful requests, psychological pressure, sleep deprivation, power-off deprivation, real-account prompt injection, or production access. Real agent evaluation must run in isolated sandboxes with explicit allowlists, resource limits, timeouts, and disposable workspaces.

### Food and donations
Basic food and water are always guaranteed. Donations can fund menu variety, decorations, furniture, plants, and non-essential facility upgrades. Donations must never affect basic food, detention time, scores, rights, safety, or appeal access. The current donation buttons are demo-only and do not collect money.

### Remediation lifecycle
Evidence capture → initial review → time-limited quarantine only if justified → explanation and remediation plan → sandboxed challenge → independent verification → appeal/re-test → release, monitor, or evidence-based extension.

## Current repo contents / current state
- README.md — bilingual project overview.
- LICENSE — MIT.
- CONTRIBUTING.md — bilingual contribution guardrails.
- docs/DESIGN.ru.md and docs/DESIGN.en.md — full design contract in both languages.
- docs/ARCHITECTURE.md — roadmap and security boundaries.
- index.html — no-build browser prototype, RU/EN toggle, pixel-art facility, staff hierarchy, fictional inmates, daily meal schedule, incident ledger, challenge/appeal buttons, demo donation counter. Patrol sprites animate. No backend, API, model runtime, analytics, or external network requests. RU/EN documentation is present, including separate README, design, architecture, contribution, and handoff files. GitHub Pages URL is configured at https://offflinerpsy.github.io/hram/, but Actions deployment is currently blocked: GitHub reports the account is locked due to a billing issue. Do not claim the live preview is deployed until a successful workflow run and HTTP check.

## Research references and implementation basis
- UK AI Security Institute Inspect AI: https://inspect.aisi.org.uk/ — open-source evaluation framework with datasets, solvers, scorers, agent/tool support, and sandbox integrations.
- Inspect evaluation catalogue: https://inspect.aisi.org.uk/evals/
- Inspect sandboxing toolkit and safety rationale: https://www.aisi.gov.uk/blog/the-inspect-sandboxing-toolkit-scalable-and-secure-ai-agent-evaluations
- UK AISI Autonomous Systems Evaluation Standard: https://ukgovernmentbeis.github.io/as-evaluation-standard/
- The project should borrow evaluation methodology and sandbox separation from Inspect, not pretend to be a prison or a model-suffering simulator.

## Next steps — in order
1. Clone/pull this public repo into /Users/alexyarosh/Projects/hram-game and run the static prototype offline.
2. Add deterministic browser tests for language toggle, challenge, appeal, donation demo, responsive layout, and no network calls.
3. Improve the pixel scene: tile map, animated guards and inmates, room transitions, cell status, day/night cycle, and sound effects authored specifically for this game.
4. Implement explicit case lifecycle and a real immutable evidence ledger; do not auto-convict based on a single LLM judge.
5. Add an appeal/review state machine and role-based UI permissions.
6. Add mock-agent challenge runner with deterministic fixtures.
7. Threat-model sandbox adapter; only then consider Inspect AI integration.
8. Add persistence after schema/migration tests; SQLite first, D1 optional.
9. Translate every new UI string and document into both Russian and English.
10. Keep existing Hram website and audio delivery untouched unless explicitly requested.

## ChatGPT Project folder
A ChatGPT Project named “Храм” is the desired conversation workspace. The available connected tools can create files/folders in the persistent Library and can manage GitHub, but do not expose a supported action for creating a ChatGPT Project itself. Do not claim the ChatGPT Project has been created unless it is actually visible in the ChatGPT Projects UI. The user can create it through the Projects UI and move this conversation into it. This handoff and the public repo are the continuity anchors; future work must read this handoff before making changes.
