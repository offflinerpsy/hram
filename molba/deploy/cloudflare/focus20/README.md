# Focus / Фокус

Cloudflare runs worker.mjs once a minute. It needs a DATA binding to the dashboard D1 and no public trigger. Before the first run execute:

```sql
CREATE TABLE IF NOT EXISTS hram_focus_v1(slot INTEGER PRIMARY KEY,checked INTEGER NOT NULL,body TEXT NOT NULL);
```

One row per 15-minute UTC slot. Each tick refreshes the last observation. History covers about 30 days. Timestamps use milliseconds. Missing or stale input leaves the two-node estimate empty. The independent six-theme sequence keeps turning without a laptop. No model calls. No personal prompts in this table.

dashboard.js is the full manual deployment snapshot of the protected dashboard. Preserve existing bindings and Access. The /api/focus endpoint returns only lines, freshness and slot time. The HTML is enhanced after the player at response time. Keep the city and dungeon artifacts intact. Do not deploy a historical dashboard without comparing the current production version.

## Проверка

Раз в минуту сверяйте checked в hram_focus_v1. Первая запись может быть ручной. При задержке планировщика Worker рассчитывает серию по запросу. При потере сети панель сообщает об отсутствии связи. Смена серии каждые 15 минут. Расчёт учитывает обе машины при свежих данных. Показатели производительности не измеряют самочувствие или удачу. Система не заменяет основной сборщик, Telegram или архив частных данных.
