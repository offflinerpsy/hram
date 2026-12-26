# Hram

**26 December 2026.** [Manual release of 4d39eb5a](https://github.com/offflinerpsy/hram/issues/14#issuecomment-8092974826) · [audit](docs/AUDIT-2026-12-26.ru.md) · [issue #8](https://github.com/offflinerpsy/hram/issues/8). Review the host-specific differences before deploying.

[Personal reading rhythm](docs/PERSONAL-RHYTHM.ru.md) · Offline 14-evening pilot and profile fallback fix in review. Neither is deployed.

[Gratitude practice](docs/GRATITUDE.ru.md) · A letter, 24 first-person readings and separate per-node accounting for matched repetitions.

[Русский](README.md) · [Edit in your browser](https://github.dev/offflinerpsy/hram) · [Continue development](PROJECT-HANDOFF.md) · [Issues](https://github.com/offflinerpsy/hram/issues)

Source code for the personal experimental Hram application. This repository contains the pixel city, dashboard and top audio player, worker scheduler, memory, phrase selection and evaluation, Cloudflare Workers, and evening audio processing. The seventh city building opens Night Shift at `/dungeon`. Gameplay state stays in the browser.

On 14 December 2026, the main source was imported from three working directories. The initial repository contained only the Dungeon prototype and its documentation.

## Source map

| Directory | Contents |
| --- | --- |
| [electronic-church](electronic-church/) | Node.js application, pixel city interface, top audio player |
| [molba/src](molba/src/) | Python engine, scheduler, SQLite ledger, adaptive scaling |
| [molba/panel](molba/panel/) | UI and visualization source fragments |
| [molba/tools](molba/tools/) | Builders, phrase selection, memory, synchronization, audio publication |
| [molba/deploy/cloudflare](molba/deploy/cloudflare/) | Workers, D1 schemas, editor, research, protected dashboard |
| [hram-azure-p9](hram-azure-p9/) | Sequence optimization, research, Azure, speech and evening music |
| [dungeon/shift](dungeon/shift/) | Night Shift game, engine and Dungeon bundle |
| [examples](examples/) | Sample configuration and a small synthetic phrase corpus |
| [docs](docs/) | Architecture, configuration, status and handoff |

Historical directory names are retained for import compatibility. The product name is Hram / Храм.

## Run a clone

Requires Node.js 22+ and Python 3.11+. The basic dashboard has no npm dependencies.

```sh
git clone https://github.com/offflinerpsy/hram.git
cd hram
npm start
```

Open http://127.0.0.1:7788/. Setup copies examples only when a destination does not exist. The default development mode does not call models or cloud APIs.

```sh
npm run check
npm test
npm run engine:demo
```

For training run `npm run dungeon` and open http://127.0.0.1:8080/shift/. The server root still serves the early prototype.

## Develop anywhere

[github.dev/offflinerpsy/hram](https://github.dev/offflinerpsy/hram) supports browser editing and commits. Running the application requires a computer, remote development environment, or Codespaces. A [.devcontainer](.devcontainer/) configuration is included. Publishing source does not create a cloud development machine.

For a new chat, provide the repository URL and ask the assistant to read [PROJECT-HANDOFF.md](PROJECT-HANDOFF.md), [AGENTS.md](AGENTS.md), and the open issues.

## Integration configuration

See [Configuration](docs/CONFIGURATION.md). Private profiles, credentials, production databases, logs, and personal recordings are excluded. Examples support local development. Existing services require the owner's separately authorized credentials.

Source publication does not switch the running website to a new release. GitHub-based production deployment is still pending. The installed evening sender still depends on its host being available.

## Implementation status

- Main application, engine, cloud handler and audio sources are present.
- Example configuration supports local development.
- The main UI is predominantly Russian. Complete RU/EN localization is pending.
- Dungeon currently has a scene and demonstration controls. Admission, evaluation, appeal and release are not a real runtime pipeline yet.
- Compute and text-selection metrics describe software behavior. They do not measure changes in luck, wealth, or physiological synchronization.

[Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
