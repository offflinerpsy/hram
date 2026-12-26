# Architecture

Hram is a repository containing the existing application and service code plus a new experimental Dungeon module.

| Component | Responsibilities | State |
| --- | --- | --- |
| Node.js dashboard | City, participants, live feed, local API, audio player | Local JSON and logs |
| Python engine | Scheduling, completed-event ledger, adaptive worker count | SQLite and local snapshots |
| Cloudflare editors | Phrase variants, ranking, research and ordered sequences | D1, Workers AI |
| Cloudflare dashboard | Authenticated projection of private UI and API data | D1 with Cloudflare Access |
| Azure processing | Embeddings, sequence optimization, speech, research archive | Managed identity, Search and Blob |
| Evening audio | Daily event aggregation, deterministic synthesis, private delivery | Local SQLite, MP3 and receipts |
| Night Shift | Seventh building, cases, trials and appeals | Browser game and read-only Hram snapshot |

The deployed protected dashboard receives projections from the current producer host. Publishing its source does not remove that runtime dependency. The audio sender also remains host-dependent until migrated.

Historical imports depend on neighboring `electronic-church` and `molba` directories. The export keeps that relationship and adds `hram-azure-p9` as their sibling. New portable tools resolve these paths relative to their own source.

`electronic-church/public/index.html` is the assembled UI. `molba/panel` contains source fragments and historical builders under `molba/tools`. Before rebuilding, inspect the relevant builder; some builders apply migrations to a pre-existing page rather than generating every revision from scratch.
The seventh building opens `/dungeon`. In production `focus20/dashboard.js` serves both the city and Night Shift from D1. The game reads `/api/memory` and keeps decisions local. [Data flow and verification](AUDIT-2026-12-26.ru.md).
