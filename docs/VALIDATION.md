# Publication validation

Source publication checked on 14 December 2026.

## Observed results

- Runtime used for checks: Node.js 26.3.1, Python 3.15.2, macOS arm64.
- Syntax validation passed for 73 JavaScript files and 96 Python files.
- Python sources also parsed successfully with the Python 3.11 grammar setting. A Python 3.11 runtime execution was not performed.
- Selected autonomous JavaScript suite: 55 tests passed, 0 failed.
- Selected Python suites: feedback 10 passed, growth 8 passed, engine scale 10 passed.
- Evening delivery test passed using a fake bot and synthetic bytes. No real Telegram send occurred.
- Dashboard HTTP check passed: main page, 10 clans, participant lookup, top-player markup, absent-audio response, read-only method restriction.
- Two-second engine CLI demo produced 24 completed events using synthetic data.
- Git whitespace check passed.
- A scan of the publication candidate found no matching credential literals, private owner identifiers, private keys, runtime databases or audio files.

## Coverage and limits

The selected suite covers the imported core components and portability changes. It does not run every historical UI, integration or release script. No cloud resources were provisioned, no model inference was purchased, and no production data was imported.

The devcontainer configuration is included but was not built or launched. The dashboard check is an HTTP scenario and source-markup check, not a new visual review in a browser. Full English localization and the real Dungeon state machine remain open work.

Private verification logs and export receipts are retained with the existing owner task P-11. Subsequent contributors should record fresh results for their own changes.
