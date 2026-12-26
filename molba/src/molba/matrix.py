"""Личный журнал и ежедневный выбор мольбы. Жизненные события вводит владелец."""
import json
import math
import time
from contextlib import closing
from datetime import date, datetime, timezone

from . import engine


def add_miracle(category: str, amount: float, description: str) -> None:
    if not description.strip() or (amount is not None and not math.isfinite(amount)):
        raise ValueError("Нужны описание события и конечная сумма, если она указана")
    with closing(engine.db()) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        total_before = engine.total_events(conn)
        conn.execute(
            "INSERT INTO miracles(ts,category,amount,description,resonance_events_before) "
            "VALUES(?,?,?,?,?)",
            (datetime.now(timezone.utc).isoformat(), category, amount,
             description.strip(), total_before),
        )
    print(f"Запись сохранена. Счётчик роя на этот момент — {total_before}.")


def daily_practice(day=None, theme=None):
    """Тот же выбор, что в панели. Смена темы сохраняет порядок без повторов."""
    day = day or date.today()
    catalog = "prosperity.json" if theme in (None, "Деньги") else "molba.json"
    data = json.loads((engine.ROOT / "data/spells" / catalog).read_text(encoding="utf-8"))
    options = [item for item in data["spells"] if not theme or item["theme"] == theme]
    if not options:
        raise ValueError(f"Нет мольб по теме {theme}")
    return options[((day - date(2026, 12, 12)).days * 9) % len(options)]


def today_practices(theme=None) -> str:
    item = daily_practice(theme=theme)
    return (f"{item['theme']} · {item['title']}\n{item['text']}\n\n"
            f"Один шаг на сегодня\n{item['action']}\n\n"
            "Вечером можно отметить и то, что получилось, и то, что не произошло.")


def runtime_line():
    try:
        snapshot = json.loads((engine.STATE / "swarm.json").read_text(encoding="utf-8"))
        if not snapshot["running"]:
            return "Последний сигнал роя — остановлен."
        if 0 <= time.time() - snapshot["updated_at"] < 15:
            return (f"Сейчас {snapshot['workers']} голосов. За последние 60 с "
                    f"{snapshot['events_60s']} событий, из них по денежным темам {snapshot['money_60s']}. В корпусе {snapshot['corpus_size']} текстов.")
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return "Нет свежей сводки. Текущий размер роя неизвестен."


def report() -> str:
    summary = engine.status()
    with closing(engine.db()) as conn:
        rows = conn.execute(
            "SELECT ts,category,amount,description FROM miracles ORDER BY id DESC LIMIT 10"
        ).fetchall()
    lines = ["=== ОТЧЁТ МАТРИЦЫ ===", runtime_line(),
             f"Всего событий симуляции — {summary['total_events']}. "
             f"Разных голосов за всё время — {summary['active_workers_seen']}.",
             f"Благодарность с момента включения · пар {summary['gratitude']['pairs']} · "
             f"повторов {summary['gratitude']['cycles']}",
             "По намерениям"]
    for intent, count, cycles in summary["by_intention"]:
        lines.append(f"  {intent:18} {count:9} событий, {cycles:11} условных повторов")
    lines.append(f"Личных записей — {summary['miracles_logged']}")
    for ts, category, amount, note in rows:
        value = f" ({amount})" if amount is not None else ""
        lines.append(f"  [{ts[:16]} UTC] {category} · {note}{value}")
    return "\n".join(lines)


def local_choir():
    """Чтение проверенных вариантов только на компьютере владельца."""
    selected = engine.adaptive.load_candidates(engine.STATE)
    rows = [f"{topic} · {item['text']}" for topic, group in selected.items() for item in group]
    return "\n".join(rows) if rows else "Отобранных вариантов Gemma пока нет."
