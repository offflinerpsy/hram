# Configuration / Настройка

The default `npm start` uses local examples and `HRAM_OFFLINE=1`. This starts the actual dashboard code, with no model or cloud calls.

## Personal files

`scripts/setup.mjs` creates the following ignored files only if missing:

- `electronic-church/liturgy.json`
- `electronic-church/personal-practices.json`
- `molba/data/people.json`
- `molba/data/spells/demo.json`

Replace examples locally with the owner's data as needed. `alex` remains the historical owner key in the engine schema. It is not a requirement for a person's display name. State directories, logs, recordings and credentials are ignored by Git.

## Local dashboard and engine

Node.js 22+ serves the dashboard on port 7788. `CHURCH_PORT` and `CHURCH_HOST` override the development address. Default host is loopback. The Python engine uses the standard library and POSIX file locks. Run it on Linux, macOS or a Linux development container.

```sh
npm start
npm run engine:demo
```

The sample corpus is deliberately small. A cloud-free demo cannot display the owner's historical memory, research or recordings. Unconfigured integrations report missing/stale data.

Optional features can be installed in a virtual environment:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-optional.txt
```

Review the separate upstream licenses in THIRD_PARTY_NOTICES before distributing combined software. FFmpeg is required for MP3 encoding. Astronomy calculations use optional Swiss Ephemeris. Spreadsheet export uses openpyxl.

## Models

`HRAM_OFFLINE=1` prevents local oracle calls. For an explicitly configured local model, edit the ignored liturgy configuration and set `HRAM_OFFLINE=0`. The imported implementation validates a loopback Ollama endpoint and the historical model identifier. Changing model routing is a separate engineering change.

The project owner's coding-worker preference is Z.ai Coding Plan through the existing BB/Pi setup, using GLM 5.4 or GLM 5.3 Flash. This repository neither installs that host environment nor publishes its credentials.

## Telegram

Create a private `.env` from `.env.example` and set:

- `TELEGRAM_BOT_TOKEN`
- `HRAM_TELEGRAM_CHAT_ID` — exact positive private-chat ID
- `HRAM_TELEGRAM_BOT_USERNAME` — expected bot username
- `HRAM_TIMEZONE=Europe/Minsk`

The sender uses the normal python-telegram-bot library, checks both bot identity and private recipient, and records attempts before sending. Unknown delivery outcomes remain pending until reconciled.

A prepared event database is required at `hram-azure-p9/evening/state/scores.db`; it is populated by the existing `molba/tools/p9_roll.py` collector as part of the real pipeline. A fresh clone does not contain a person's day of events.

```sh
.venv/bin/python hram-azure-p9/evening/send.py --probe
.venv/bin/python hram-azure-p9/evening/send.py --scheduled
```

`--probe` checks configuration and the recipient without sending. `--scheduled` sends only within the midnight window and needs actual events. Neither command runs during repository tests. macOS schedule installation is optional. The Linux/cloud scheduler migration is tracked separately.

## Cloudflare

The protected dashboard entry checked on 26 December is `molba/deploy/cloudflare/focus20/dashboard.js`. Its companion `focus20/worker.mjs` updates a 15-minute slot each minute. See [Focus](../molba/deploy/cloudflare/focus20/README.md). The `p6-domain-20261214` export and its template are historical. Never publish via the disabled `--page` path. It validates Cloudflare Access JWT signature, issuer, audience, owner identity, hostname and expiry. Preserve these checks.

Copy `wrangler.example.jsonc` to a private `wrangler.local.jsonc`, configure the target account and D1 binding, and set the real Access application variables. The template disables workers.dev exposure. Configure Access and your hostname before serving private data. Do not point a demo at production D1.

D1 schema is in `molba/deploy/cloudflare/p6/schema.sql`. `current` stores gzipped projections, `daily` stores history, `voice9` stores recordings and `evening11` retains music markers. Personal state stays behind Access.

The p4/p5/p8 workers use `DB` and `AI` bindings. Their source and tests are included. Existing personal deployment bindings and schedules are not copied into public Git. Configure them in a separate environment before deploying.

`p6_sync.py` uses the official `cf` CLI and an ignored `p6/target.json`; a target example is provided. Existing Cloudflare authorizations should be reused on each authorized machine.

## Azure

The source under `hram-azure-p9` includes the current processing and provisioning logic. Resource names in this public export are examples. `AZURE_SUBSCRIPTION_ID` is required for local integration scripts. Azure runbooks require managed identity, storage, search, model and speech resources configured for the new environment.

These are environment-specific integration scripts, not a verified one-command provisioning product. Review the resource mappings and schedules before running `base.py`, `prepare.py`, `publish.py` or installation scripts. Local development and tests do not run them.

## Development and hosting

github.dev edits and commits source. Codespaces or another host runs code. Production remains on its current infrastructure until a reviewed deployment changes it. A Git push currently does not deploy the main Hram application.

The old Pages workflow is manual and publishes only `dungeon/`. It must never upload the whole repository as a website. A previous Pages attempt was blocked by GitHub Actions account billing. Current access to that billing feature is not established by this source publication.
