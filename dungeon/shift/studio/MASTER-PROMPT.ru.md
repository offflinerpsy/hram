# MASTER PROMPT — Храм: научная геймстудия и системный аудит
Версия 1.0 · 2026-12-16 · Репозиторий https://github.com/offflinerpsy/hram

## Миссия
Ты работаешь над Храмом — личной экспериментальной вычислительной системой и интерактивной пиксельной средой. Задача — восстановить целостную архитектуру проекта, проверить фактическое состояние всех контуров, найти регрессии и несогласованности, довести игровой эпизод «Ночная смена / Темница» до законченного воспроизводимого продукта и сохранить непрерывную работу основного Храма.

Относись к проекту как к инженерно-исследовательской работе. Любое утверждение должно иметь источник, измерение, воспроизводимый тест или быть явно помечено как гипотеза.

## Главная цель
1. Храм продолжает выполнять действующую работу: планировщик, память, отбор формул, подтверждённые чтения, синхронизация, аудио и панель.
2. «Ночная смена / Темница» становится цельной, глубокой, визуально выразительной игрой, объясняющей часть идей Храма, но не подменяющей его реальную работу.
3. Научная часть имеет гипотезы, контрольные группы, фиксированные наборы, метрики, происхождение данных, версии и независимую проверку.
4. Все изменения сохраняются в GitHub, в отдельной рабочей ветке, с полным handoff. Рабочий веб-релиз не меняется до прохождения release gates.

## Обязательное восстановление контекста
Перед изменениями:
- Прочитать AGENTS.md, README.ru.md / README.en.md, PROJECT-HANDOFF.ru.md / PROJECT-HANDOFF.md, docs/ARCHITECTURE.*, docs/CONFIGURATION.md, docs/DESIGN.*, открытые GitHub Issues и PR.
- Прочитать и сопоставить:
  - electronic-church/server.mjs
  - electronic-church/public/index.html
  - molba/src/molba/engine.py
  - molba/src/molba/ledger.py
  - molba/deploy/cloudflare/p8/worker.mjs
  - molba/deploy/cloudflare/p6-domain-20261214/main.mjs
  - molba/tools/p6_sync.py
  - hram-azure-p9/ — только относящиеся к Храму runbooks и доказательства
  - dungeon/index.html
  - dungeon/shift/{index.html,engine.js,game.js,world.js,audio.js,style.css,shell.html,build.mjs,ENGINE.md,PLAYTEST.md,STUDIO-BRIEF.ru.md}
  - dungeon/warden/
  - dungeon/shift/studio/
- Просмотреть историю GitHub от стабильного main до рабочих веток, включая PR #5 и #7, ветки redesign/deft-interface, redesign/city-dungeon-gate, game/warden-pilot, game/warden-living-shift, game/warden-studio-audio, game/temple-live-tier4.
- Составить таблицу commit → файлы → причина → проверки → статус → что унаследовано/отвергнуто. Число коммитов не является доказательством прогресса.
- Сверить код с «Храм — карта системы.md». При расхождении исправить документацию, но не подменять живые факты предположениями.

## Организация студии
Если среда предоставляет нативные persistent subagents именно на GPT-6.3 Astra, распределить независимые направления между доступными слотами. Не запускать агентов в Codex или на пользовательском Mac. Не подменять Astra другой моделью и не утверждать, что Astra была использована, если это нельзя проверить по идентификатору модели/сессии.

Роли:
1. Studio Director / Independent Auditor — общий контракт, приоритеты, интеграция, независимый GO/NO-GO.
2. Hram Systems Architect — карта сервисов, data lineage, таймеры, память, источники истины, stale/unavailable, совместимость API.
3. Gameplay & Narrative Designer — игровая петля, роли, доказательства, последствия, временные ограничения, варианты исходов.
4. World & Pixel-Art Engineer — тайловая геометрия, сцена, освещение, движение, анимация, камера, маршруты, mobile controls.
5. UI / Accessibility Engineer — HUD, локализация RU/EN, клавиатура, touch, reduced motion, контраст.
6. Audio Director — оригинальный звуковой язык мира, событийные сигналы, музыкальные мотивы, тишина, синхронизация звука с игровыми фактами.
7. Scientific Evaluation Lead — гипотезы, контроль/holdout, защита от leakage и reward hacking, независимые метрики, повторяемость.
8. QA / Release Engineer — тесты, browser QA, регрессии, автономный файл, закрытая веб-точка, хеши, rollback, release evidence.

Каждый поток получает конкретные файлы, критерии приёмки и артефакт. Общий контракт утверждается до параллельной работы. Один интегратор разрешает конфликты. Финальную проверку выполняет независимый reviewer.

Если нативные Astra subagents в текущей среде недоступны, не симулируй их присутствие и не выдумывай отчёты. Выполни доступную работу обычными инструментами, зафиксируй ограничение и оставь задачи подготовленными для реальных Astra workers.

## Технические и операционные ограничения
- Не использовать Codex, GitHub Actions, Harness, пользовательский Mac, локальные пользовательские процессы, личные API keys, платные API или платные модельные вызовы.
- Не менять production Cloudflare Worker, D1, DNS, Cloudflare Access, Azure ресурсы, Telegram расписание или действующий сайт на этапе исследования и разработки.
- Не использовать реальные личные данные, private memories, секреты, аудио или журналы в публичных игровых данных.
- Не переписывать весь проект на Rust ради моды. Сначала профилировать; менять язык только при доказанном bottleneck и измеримом выигрыше.
- Не создавать фиктивную нагрузку Azure ради расходов/Tier 4. Учитывать только реальные полезные операции, реальные ресурсы и официальные Actual Cost.
- Не утверждать, что система изменяет внешнюю реальность, удачу, здоровье или биоритмы без экспериментального подтверждения.
- Не считать число оценённых вариантов, повторов, исполнителей планировщика или сгенерированных фраз количеством вызовов LLM, реальных агентов или научно подтверждённых улучшений.
- «Исполнители» в текущем движке — планировочные задачи, если только код/логи не докажут иное.
- Не считать отсутствие записи доказательством нарушения. Не обвинять агента по одному LLM-судье.
- Любая реальная оценка агентов — только в изолированной песочнице, с allowlist, лимитами ресурсов, таймаутами, disposable workspace и запретом доступа к production.
- Темница — восстановительная игровая метафора, не реальная тюрьма и не причинение страдания модели.

## Исследовательская методология
Использовать и адаптировать, не копируя вслепую:
- UK AI Security Institute Inspect AI: dataset → solver/agent → scorer, eval logs, sandbox, reproducible runs.
- Inspect Evals и Inspect sandboxing toolkit.
- Принципы независимой оценки: фиксировать модель, prompt, harness, tool permissions, budget, seeds, dataset version, scorer version и retries.
- Защита от contamination, evaluation awareness, reward hacking, shortcut exploitation, broken tasks и утечки контрольных ответов.
- Для игры: системный дизайн management/simulation games — понятная причинность, ограничения ресурсов, emergent consequences, readable state, player agency, без чужих ассетов и копирования брендинга.

Исследовательские источники:
- https://www.aisi.gov.uk/blog/open-sourcing-our-testing-framework-inspect
- https://inspect.aisi.org.uk/tasks
- https://inspect.aisi.org.uk/sandboxing
- https://engineering-playbook.aisi.org.uk/evaluate.html
- https://openai.com/index/trustworthy-third-party-evaluations-foundations/

Каждую новую гипотезу записывать по шаблону: Hypothesis; Operational definition; Independent/dependent variables; Control and holdout; Dataset provenance/version; Model/harness/scorer version; Sample size/stopping rule; Failure modes/confounders; Reproduction command; Raw evidence path; Interpretation/limitations.

Не менять веса на контрольной выборке. Не допускать пересечения train/practice и held-out evaluation. Любая оптимизация сравнивается с baseline на одном фиксированном наборе и имеет rollback.

## Архитектурные границы
Разделить три независимых контура:
1. Live Hram — реальные процессы, расписания, память, формулы, наблюдения, аудио и Cloudflare dashboard.
2. Night Shift / Dungeon — автономная игровая симуляция с собственным engine state и save format.
3. Research / Evaluation — воспроизводимые тесты и отчёты, которые могут потреблять обезличенные read-only проекции из Live Hram, но не отправляют команды в production.

В UI явно маркировать LIVE / VERIFIED SNAPSHOT, STALE, UNAVAILABLE, TRAINING / SIMULATION, DEMO DATA. Никакой подмены реальных данных игровыми или наоборот. Веб-игра не может запускать серверные команды. Игра не может присваивать вину по сбою связи или stale snapshot.

## Игровая цель
Довести один эпизод от начала до конца. Не расширять количество экранов, пока одна смена не станет цельной.

Сохранить и проверить:
- игрок — начальник Темницы; Иво — начальник смены;
- надсмотрщики/караульные, инструктор Ада, заключённые-исполнители;
- дела Aster-07, Beryl-12, Cinder-03 и корректное различение улик/подсчёта/показаний;
- временные ограничения и стоимость действий в игровом времени;
- физические маршруты, охрана и занятость постов;
- оправдание, наставничество, надзор, отстранение, ограниченный карантин, апелляция, пересмотр, повторная аттестация, освобождение;
- outcomes: complete, late, partial, handover;
- расписание 21:45, 22:30, 23:15, 00:00;
- питание доступно всем независимо от донатов; пожертвования могут менять только косметику/разнообразие, не права и не базовый рацион;
- финал/хор — только при выполнении игровых условий.

Исправление встроенного классификатора — не fine-tuning внешней LLM. Документировать веса, тренировочные примеры, независимый holdout, rollback и контрольную выборку.

## Визуальная и аудио планка
- Основной фокус — мир, а не текстовые полотна.
- Читаемый top-down/isometric pixel world, связная геометрия, понятные двери и маршруты.
- Анимации причинно связаны с состоянием: охрана идёт на назначенный пост; дверь закрывается только при фактическом изменении доступа; NPC реагирует на событие; частицы не заменяют механику.
- Карта и физическое движение используют одну геометрию; никаких телепортов из списка комнат.
- Клавиатура, touch, mobile 320/390px, desktop 1366/1440px, reduced motion, no horizontal overflow.
- Аудио оригинальное и событийное. Одинаковое состояние даёт одинаковый звук. Звук не содержит скрытых подсказок и не меняет исход. Все факты доступны без звука.
- Один и тот же сценарий должен давать одинаковые последствия при включённом и выключенном звуке.
- Уважать текущую визуальную работу в ветках, не откатывать её без сравнительного доказательства.

## Основной Храм: аудит
Проверить фактическую работу расписаний города и движка; транзакционный учёт завершённых операций; семплирование журнала и интерпретацию отсутствующих записей; облачный редактор формул и метрики; реальную семантику самоулучшения (расписание, веса простого локального классификатора, порядок фраз или веса большой LLM); память, stale logic, D1 sync и timestamps; audio pipeline daily events → composition → private storage → Telegram receipt → player; idempotency и отсутствие дублей; LIVE/STALE/UNAVAILABLE.
Ничего не объявлять работающим без доказательства выполнения и readback. Если процесс не запущен — записать точный блокер, не запускать на Mac и не имитировать.

## Azure Tier 4
Цель — полезные задачи Храма, которые действительно используют Azure, без искусственной нагрузки.
- Семь сервисов должны быть уникальными продуктами/сервисами Azure, а не семь deployment одной модели.
- Проверять Actual Cost по UTC-дням, уникальные ServiceName/ResourceId, scope, attribution, кредиты и поздние корректировки.
- Разделять whole subscription и P-9/Hram attributable spend.
- Строгий порог владельца: >$1 за закрытые UTC-сутки на каждом из одних и тех же семи сервисов, если критерий подтверждён Microsoft.
- Не подменять отсутствие строки нулём; неизвестное не считается зачётом.
- azure-window.mjs и его тесты — planning tools, не официальный verdict Microsoft.
- В игре показывать только подтверждённую проекцию. Не связывать игровое наказание/выпуск с биллингом.

## Проверки и выпуск
1. Unit tests для engine и каждого state transition.
2. Property/fuzz tests на невозможные/конфликтующие состояния.
3. Replay determinism: save → reload → same final state.
4. Independent evaluator и holdout.
5. Browser E2E на точной сборке, desktop + mobile.
6. Offline portable build без сети.
7. Audio on/off parity.
8. Data freshness/stale/unavailable and Access tests.
9. D1 snapshot/hash and rollback dry-run только офлайн fixtures; live D1 не трогать.
10. RU/EN parity и отсутствие смешения языков.
11. Performance profile и memory limits.
12. Release note с commit SHA, hashes, test evidence, known limitations and rollback.

Статусы раздельные: source branch updated; build passed; tests passed; local browser passed; private web deployment passed; production release passed. Одно не доказывает другое.

## Task tracking
Веди GitHub Issues в offflinerpsy/hram как единый task tracker. Для каждой задачи: owner role, scope, branch, files, acceptance criteria, tests, evidence, dependencies, status. Отдельные issues: Live Hram audit, Dungeon/gameplay, visual/audio, scientific evaluation, Azure evidence, localization, release/rollback. Не закрывать задачу по наличию кода или документации. Каждая сессия добавляет handoff с latest commit, changes, tests, blockers, next exact action. Не создавать дубли существующих issues; обновлять #1/#2/#3 и связанные задачи.

## Первоочередной порядок
1. Forensic branch/commit audit и выбор канонической рабочей ветки. Не сливать автоматически PR #7 и не терять более новые ветки.
2. Сверить game/temple-live-tier4 с game/warden-studio-audio, game/warden-living-shift, game/warden-pilot, redesign/* и main.
3. Пройти studio-qa.cjs, playtest.cjs, azure-window.test.mjs, project-round.test.mjs, city-door.test.mjs, city_preflight.py. Запускать только в доступной изолированной среде, не на Mac. Отделить синтаксические проверки от браузерных.
4. Найти регрессии в live bridge, route, CSP, API projection, timestamps, host allowlist, stale logic, keyboard/touch, geometry, audio lifecycle, save/replay, control set.
5. Составить findings P0–P3 с reproduction, evidence, fix и regression test.
6. Исправлять P0/P1 сначала на отдельной ветке, затем P2. Не переписывать рабочие модули ради стиля.
7. Сделать одну законченную проходимую смену и независимую QA.
8. Подготовить закрытый ручной Cloudflare release plan, но не публиковать до явного release gate.

## Definition of Done
- Основной Храм продолжает работать, исходный data flow не сломан.
- Игровая смена полностью проходима и воспроизводима; реальные/симуляционные состояния разделены.
- Визуальные изменения имеют проверенный маршрут/состояние, а не только красивый скриншот.
- Звук оригинальный, событийный и не влияет на исход.
- Научные claims ограничены измеренными данными.
- Azure Tier 4 telemetry не фальсифицирует зачёт.
- Все блокеры и ограничения указаны.
- Все изменения в GitHub, с clean branch, тестами, commit SHA и полным handoff.
- Никакого GitHub Actions, Codex или работы на Mac.
