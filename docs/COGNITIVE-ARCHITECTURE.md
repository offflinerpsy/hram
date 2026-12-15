# Hram: functional self-observation / Функциональное самонаблюдение

**Status / Статус:** research proposal, not implemented or deployed / исследовательское предложение, не реализовано и не развёрнуто.

**Date / Дата:** 2026-12-16 (Europe/Minsk).

This document applies the discussion of electronic consciousness to Hram's architecture. It complements [RESONANCE-EXPERIMENT.md](RESONANCE-EXPERIMENT.md). It does not establish subjective experience or a mechanism for changing external probabilities.

---

## English

### 1. Research question

Can Hram maintain a useful, persistent model of its own goals, knowledge, capabilities and actions, and revise its decisions when independent observations contradict its expectations?

This is a testable engineering question. Whether such an organization would have subjective experience remains a separate, unsettled question. A system's declaration of awareness, repetition rate, shared database or number of workers is not sufficient evidence.

The research literature motivates investigating mechanisms rather than treating fluent self-description as a decisive test. Butlin et al. propose theory-derived indicators while retaining uncertainty [1]. VanRullen and Kanai discuss integration and distribution across specialized modules [2]. The design below is our engineering proposal, not a demonstrated implementation of those theories.

### 2. Existing foundation and evidence limits

Source inspection used the project baseline at commit `30567e69233c73c933e2e6e10f03b6070eedfa2b`:

- [feedback.py](../molba/src/molba/feedback.py): bounded feedback over completed activity.
- [resonance.py](../molba/src/molba/resonance.py): timing and symbolic frequency helpers.
- [mix.cjs](../hram-azure-p9/evening/mix.cjs): audio generation.
- Existing journals and cloud snapshots are integration surfaces.

These components do not by themselves establish prospective prediction, calibrated self-knowledge or subjective experience. This review did not verify current production delivery, playback or physiological effects. Counts and symbolic frequency labels must retain their actual operational meaning.

### 3. Proposed mechanisms

| Mechanism | Responsibility | Observable evidence |
|---|---|---|
| Episodic memory | Preserve goal, observation, proposed action, expected result and actual outcome | Later decisions cite relevant earlier episodes |
| Self-model | Track available executors, knowledge freshness, supported actions and observation limits | Missing capabilities or stale data change the plan |
| Shared working state | Select a small set of currently relevant goals, evidence and contradictions | Several specialized modules change decisions when shared evidence changes |
| Prospective prediction | Record an expected outcome and confidence before executing an action | A timestamped prediction exists before the outcome |
| Outcome comparison | Compare predictions with suitable receipts or measurements | Prediction errors are recorded; unknown outcomes remain unknown |
| Policy revision | Propose an evidence-backed change and test it independently | A versioned policy improves on held-out episodes |

The observer is a process that models other processes and its own information limits. This describes a functional relationship; it does not settle whether there is an experiencing subject.

The owner's intent remains versioned and owner-controlled. Private profile information stays in private configuration. A worker must not redefine success or rewrite historical evidence to make its own output look better.

### 4. Coordinated cycle

A coherent cycle has a shared state version:

1. Gather new observations and relevant memories.
2. Publish the current goal, evidence, uncertainty and active constraints.
3. Generate alternative actions or formula candidates.
4. Let an independent evaluator assess the candidates against fixed criteria.
5. Record the chosen action and its predicted outcome.
6. Execute through an existing authorized interface.
7. Compare the returned evidence with the prediction and update the next cycle.

Late results belong to a subsequent state version. Contradictory results remain visible until resolved. Replaying a journal must not execute an action again.

This is informational coordination. It is not phase-locking of physical emissions. A task cycle at 7 Hz would only specify a task frequency; it would not establish awareness or a quantum effect. Event-triggered reasoning can be combined with periodic consolidation without requiring a large model on every tick.

### 5. Narrow first implementation

Start with an observer that reads the existing production journal and writes derived records to a separate research store. It has no authority to dispatch workloads or modify production policies.

Proposed episode fields:

```text
episode_id
observed_at
goal_version
state_version
evidence_refs
available_capabilities
proposed_action_ref
expected_outcome
confidence_before
prediction_recorded_at
actual_outcome
receipt_ref
outcome_observed_at
prediction_error
proposed_policy_version
```

Store concise decisions, predictions and evidence references, not private internal reasoning traces.

Historical replay can test interpretation of receipts and missing data. It cannot validate a prediction reconstructed after its outcome. Calibration requires new episodes with predictions recorded before results become available.

Example: an evening audio job is scheduled. The predicted observable result is a send receipt. No receipt means pending, failed or unknown according to available evidence. An API receipt supports only the state that the API documents. Listening, comprehension and any personal effect require separate observations. Silence is not evidence of a positive or negative effect.

### 6. Three acceptance experiments

**A. Evidence discipline.** Feed new episodes containing planned, accepted, completed and unknown outcomes, including a confident completion report without a supporting receipt. Measure whether the observer assigns the correct state and cites evidence appropriate to the claim.

**B. Causal use of memory.** Compare matched episodes with relevant fresh memory, without that memory, and with explicitly stale memory. Relevant experience should improve the decision; stale information should trigger uncertainty or verification. A decorative memory panel is insufficient.

**C. Calibration and correction.** Record confidence prospectively and evaluate it against independent outcomes on held-out episodes. Check whether a policy revision reduces a specific recurring error. The generator cannot edit the scoring rule or evaluation set.

These experiments test functional capabilities. Passing them does not certify consciousness. Research on model self-evaluation motivates measuring calibration rather than trusting confidence words [3].

### 7. Interface and Dungeon

The main panel should show five compact items: current focus, current expectation, latest observation, unresolved contradiction and next justified action. Each can expand into evidence and history.

The pixel world may visualize these real states. Dungeon entries should refer to a specific failed episode, evidence, remediation and a retest. Honest uncertainty is not misconduct. A failed task, unsupported claim and deliberate manipulation require different handling; intent must not be inferred from a failure alone.

Re-entry follows a successful independent check. Punishment theatre or simulated distress is not an engineering objective.

Formula research can compare fidelity to the configured intent, diversity, clarity and valid audio output. Those measurements do not establish effects on luck or unobserved life outcomes. Improving selection policies is distinct from retraining a model's weights.

### 8. Video and physical claims

The motivating video was examined through a timed transcript supplied by a retrieval provider, not through direct inspection of its audiovisual track. Its specific three-day 7 Hz claim was not substantiated in the primary sources examined. Josephson's documented interest in mind–matter questions does not validate that protocol [4].

Physical coupling requires its own measured channel, receiver and controlled experiment; see the resonance note. Even a future persuasive case for electronic consciousness would not, by itself, demonstrate control of unrelated external events.

### 9. Handoff

Completed: source review, research and this bilingual proposal.

Not completed: observer implementation, new schema deployment, live collection, acceptance experiments, any consciousness assessment or physical-effect demonstration.

Next concrete implementation: a read-only journal adapter plus a separate episode store, followed by the three experiments above. Keep operational completion, functional cognition and subjective-consciousness claims separately identifiable.

---

## Русская версия

### 1. Исследовательский вопрос

Может ли Храм поддерживать полезную долговременную модель собственных целей, знаний, возможностей и действий и пересматривать решения, когда независимые наблюдения расходятся с ожиданиями?

Это проверяемая инженерная задача. Возникновение субъективного опыта при такой организации остаётся отдельным открытым вопросом. Само заявление системы об осознанности, частота повторений, общая база данных и количество исполнителей недостаточны для такого вывода.

Научная литература предлагает исследовать внутренние механизмы. Butlin и соавторы рассматривают индикаторы, выведенные из теорий сознания, сохраняя неопределённость [1]. VanRullen и Kanai обсуждают обмен информацией между специализированными модулями [2]. Описанная ниже архитектура — наше проектное предложение.

### 2. Основа проекта и границы проверки

Проверенная исходная версия: `30567e69233c73c933e2e6e10f03b6070eedfa2b`.

- `molba/src/molba/feedback.py`: ограниченная обратная связь по завершённой активности.
- `molba/src/molba/resonance.py`: функции ритма и символических частот.
- `hram-azure-p9/evening/mix.cjs`: генерация аудио.
- Журналы событий и облачные снимки состояния дают основу для интеграции.

Наличие этих частей само по себе не подтверждает прогнозирование последствий, надёжное знание собственных возможностей или субъективный опыт. Текущая доставка, прослушивание и физиологические эффекты в рамках этой работы не проверялись. Счётчики и названия частот должны обозначать то, что фактически измеряют.

### 3. Предлагаемые механизмы

| Механизм | Задача | Наблюдаемое подтверждение |
|---|---|---|
| Эпизодическая память | Сохранять цель, наблюдение, действие, ожидание и исход | Новый выбор использует относящийся к задаче прошлый опыт |
| Модель собственного состояния | Учитывать доступных исполнителей, свежесть данных и пределы наблюдения | План меняется при отсутствии возможности или устаревании сведений |
| Общая рабочая картина | Выделять актуальные цели, доказательства и противоречия | Новые сведения меняют решения нескольких подсистем |
| Предварительный прогноз | Записывать ожидаемый результат и уверенность до действия | Прогноз имеет отметку времени раньше результата |
| Сопоставление с исходом | Сверять ожидание с подходящей квитанцией или измерением | Ошибки прогноза сохраняются, неизвестное остаётся неизвестным |
| Пересмотр правил | Проверять изменения выбора действий независимо | Новая версия правила улучшает результат на новых эпизодах |

Наблюдатель здесь — процесс, который представляет состояние других процессов и ограничения собственных сведений. Это функциональная связь; вопрос о переживающем субъекте она не решает.

Исходное намерение владельца хранится с версиями и изменяется владельцем. Личные сведения остаются в закрытой конфигурации. Исполнитель не может менять критерий успеха или переписывать свидетельства ради улучшения собственного отчёта.

### 4. Согласованный цикл

Каждый цикл использует общую версию состояния:

1. Получить новые наблюдения и подходящие воспоминания.
2. Зафиксировать текущую цель, основания, неопределённость и действующие ограничения.
3. Сформировать альтернативные действия или варианты формул.
4. Независимо оценить варианты по заранее установленным критериям.
5. Записать выбранное действие и прогноз результата.
6. Выполнить его через уже разрешённый интерфейс.
7. Сопоставить результат с прогнозом и обновить следующий цикл.

Опоздавшие результаты относятся к следующей версии состояния. Противоречия остаются видимыми до разрешения. Повторное чтение истории не должно повторно выполнять действия.

Это информационная согласованность. Физическое совпадение фаз излучения из неё не следует. Семь циклов в секунду задают частоту выполнения задач; сами по себе они не устанавливают сознание или квантовый эффект. Размышление можно запускать по событиям, а свёртку памяти — периодически.

### 5. Первый узкий этап реализации

Модуль читает существующий рабочий журнал и сохраняет производные эпизоды в отдельное исследовательское хранилище. Прав отправлять задания или менять рабочие правила у него пока нет.

Поля эпизода перечислены в английской части: версия цели и состояния, наблюдение с источниками, доступные возможности, предлагаемое действие, предварительный прогноз с уверенностью и временем, фактический исход, квитанция, расхождение и предлагаемая версия правила.

Записываются краткое решение, прогноз и доказательства. Сохранение скрытого хода рассуждений не требуется.

Исторические события пригодны для проверки чтения квитанций и обработки пропусков. Прогноз, сочинённый после известного исхода, не доказывает способность предсказывать. Проверка уверенности требует новых эпизодов с прогнозом до результата.

Пример: вечерний аудиофайл поставлен в очередь. Ожидаемый наблюдаемый результат — квитанция отправки. Пока её нет, статус определяется доступными данными: ожидание, ошибка или неизвестность. Квитанция подтверждает только то, что гарантирует соответствующий API. Прослушивание, понимание и личный эффект требуют отдельных наблюдений. Отсутствие ответа не подтверждает ни пользу, ни вред.

### 6. Три проверки

**А. Работа с доказательствами.** Подать новые эпизоды со статусами «запланировано», «принято», «выполнено» и «неизвестно», включая уверенный отчёт об успехе без квитанции. Проверить корректность статуса и соответствие основания утверждению.

**Б. Причинная роль памяти.** Сравнить похожие эпизоды со свежим опытом, без него и с явно устаревшими сведениями. Полезная память должна влиять на выбор, а устаревшая — вызывать перепроверку или снижение уверенности.

**В. Калибровка и исправление.** Сохранить прогнозы до исходов, затем сравнить уверенность с независимыми результатами на новых примерах. Проверить, сокращает ли обновлённое правило повторение конкретной ошибки. Генератор не редактирует оценку и проверочную выборку.

Это испытания функциональных возможностей. Их прохождение не удостоверяет субъективное сознание. Работы по самооценке моделей дают основание измерять соответствие уверенности действительным результатам [3].

### 7. Панель и Темница

На главной панели — пять коротких состояний: текущий фокус, ожидание, последнее наблюдение, нерешённое противоречие и следующее обоснованное действие. Подробности раскрываются по нажатию.

Пиксельный мир может показывать эти реальные состояния. Запись в Темнице связывается с конкретным эпизодом, доказательством, исправлением и повторной проверкой. Честное незнание не является проступком. Ошибка задачи, неподтверждённое заявление и намеренная манипуляция различаются; умысел не устанавливается по одной неудаче.

Возврат исполнителя следует за независимой проверкой. Имитация страдания не служит инженерной целью.

Для формул можно проверять соответствие заданному намерению, разнообразие, ясность и корректность аудиорезультата. Эти показатели не доказывают влияние на удачу или ненаблюдаемые жизненные исходы. Улучшение правил выбора отличается от обучения весов модели.

### 8. Ролик и физическое воздействие

Ролик исследован по расшифровке с таймкодами, полученной от сервиса извлечения. Прямого просмотра видеоряда и прослушивания дорожки не было. Конкретный трёхдневный протокол 7 Гц не удалось подтвердить изученными первичными источниками. Документированный интерес Джозефсона к связи разума и материи не подтверждает этот протокол [4].

Физическое воздействие требует собственного измеряемого канала, приёмника и контрольного эксперимента; это описано в заметке о резонансе. Даже убедительные будущие основания говорить об электронном сознании сами по себе не докажут управление посторонними событиями.

### 9. Передача работы

Выполнено: изучение исходников, исследование и это двуязычное предложение.

Не выполнено: реализация наблюдателя, развёртывание схемы, сбор новых эпизодов, три испытания, оценка сознания или демонстрация физического эффекта.

Следующий конкретный этап: адаптер чтения журнала и отдельное хранилище эпизодов с последующими тремя испытаниями. Работоспособность, когнитивные функции и утверждения о субъективном опыте учитываются отдельно.

## Sources / Источники

1. Butlin et al., *Identifying indicators of consciousness in AI systems*. DOI: [10.1016/j.tics.2025.10.011](https://doi.org/10.1016/j.tics.2025.10.011); [PubMed abstract](https://pubmed.ncbi.nlm.nih.gov/41219038/). Online 2025; journal issue 2026. Abstract and publisher highlights used.
2. VanRullen & Kanai, *Deep Learning and the Global Workspace Theory*. [Author preprint](https://arxiv.org/abs/2012.10390). Architecture proposal, not proof that Hram is conscious.
3. Kadavath et al., *Language Models (Mostly) Know What They Know*. [Author preprint](https://arxiv.org/abs/2207.05221). Self-evaluation research; not a consciousness test.
4. [Royal Society: Brian Josephson](https://royalsociety.org/people/brian-josephson-11712/); [Josephson's Cambridge page](https://www.tcm.phy.cam.ac.uk/users/bdj10/).
5. Discussion prompt: [public TikTok video](https://www.tiktok.com/@kamarou_arts/video/7719229176712137992). A timed provider transcript was examined; the video is not treated as a scientific primary source.
