"""P-6 · Память Храма: public summary of intentions, formulas and readings.

``build(state: Path, now: int, api: dict) -> dict`` returns GET /api/memory::

    {at, since, days[], choices, avoided, variants, archive, events, cycles,
     themes[], recent[], nodes[], milestones[], strategies[], sync}

All instants are UTC epoch milliseconds; ``day`` is the Minsk (UTC+3) calendar day.
Sources are read-only: SQLite aggregates only (no scans of large tables), the
reading journals ``p4-events*.jsonl`` and the already parsed /api payloads.
Output never contains keys, paths, profiles or personal fields: only counts,
Russian names of themes and nodes, public milestones and the formulas themselves.
Storage is never written; unreadable sources count as empty. When nothing at all
can be read, :class:`Unavailable` is raised so the caller answers 503.
"""
from __future__ import annotations

import glob
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

WINDOW_DAYS = 14
RECENT_MAX = 80
LIVE_MS = 180_000
MINSK = timezone(timedelta(hours=3))
TOPICS = ("windfall", "money_surprise", "business_offer", "reserve", "debt_relief")

THEMES = {
    "windfall": "Везение", "money_surprise": "Достаток", "business_offer": "Свобода выбора",
    "reserve": "Запас", "debt_relief": "Свобода от долгов", "health": "Здоровье",
    "lucky_match": "Удачная встреча", "mood": "Настроение", "protection": "Защита", "synchronicity": "Синхроничность",
}
ARMS = {"frame": "Рамка", "crossover": "Скрещивание", "mutation": "Мутация", "cloud": "Облако",
        "hybrid": "Гибрид"}
NODE_SOURCES = (("state", "Храм"), ("swarm", "Рой"), ("p4", "Лаборатория формул"),
                ("p5", "Редактор формул"), ("personal", "Личный режим"))
# Names only, as the existing specifications title them; no invented content.
MILESTONES = [
    {"name": "P-1 · Живой храм и рой", "detail": ""},
    {"name": "P-2 · Живой город", "detail": ""},
    {"name": "P-3 · Личный режим на Mac", "detail": ""},
    {"name": "P-4 · Личный поиск", "detail": ""},
    {"name": "P-5 · Редактор формул", "detail": ""},
    {"name": "P-6 · Память Храма", "detail": ""},
]


class Unavailable(RuntimeError):
    """Nothing could be read: the caller answers 503."""


def _ms(value) -> Optional[int]:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    v = int(value)
    if v > 10 ** 11:          # already milliseconds
        return v
    if v > 10 ** 8:           # seconds
        return v * 1000
    return None


def minsk_day(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, MINSK).date().isoformat()


def _msinsk_midnight(ms: int) -> int:
    """Start of the Minsk day that contains ``ms`` (UTC milliseconds)."""
    local = datetime.fromtimestamp(ms / 1000, MINSK)
    return int(local.replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000)


def _ro(path: Path) -> Optional[sqlite3.Connection]:
    try:
        con = sqlite3.connect("file:%s?mode=ro" % path, uri=True, timeout=2)
        con.execute("select 1")
        return con
    except sqlite3.Error:
        return None


def _query(path: Path, sql: str, args=()) -> list:
    con = _ro(path)
    if con is None:
        return []
    try:
        return con.execute(sql, args).fetchall()
    except sqlite3.Error:
        return []
    finally:
        con.close()


def _table_exists(path: Path, name: str) -> bool:
    return bool(_query(path, "select 1 from sqlite_master where type in ('table','view') and name=?", (name,)))


def _load_events(state: Path) -> dict:
    """Validated readings from every p4-events*.jsonl: {pick id: ok}. Service lines and
    broken records are ignored; one key counts once, the first verdict wins."""
    verdicts: dict = {}
    journal: list = []      # pick id for every unique journal key (a reading event)
    seen: set = set()
    for name in sorted(glob.glob(str(state / "p4-events*.jsonl"))):
        try:
            with open(name, encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        ev = json.loads(line)
                    except ValueError:
                        continue
                    if not isinstance(ev, dict):
                        continue
                    key, pid, ok = ev.get("key"), ev.get("id"), ev.get("ok")
                    if not isinstance(key, str) or not key or key in seen or not isinstance(pid, str):
                        continue
                    seen.add(key)
                    journal.append(pid)
                    if ok is True:                     # exactly True; a later success after a failure means read
                        verdicts[pid] = True
                    else:
                        verdicts.setdefault(pid, False)
        except OSError:
            continue
    return verdicts, journal


def _picks(state: Path, db: str, verdicts: dict, since: int) -> list:
    """(at, text, topic, source, read) for picks of one lab database."""
    if not _table_exists(state / db, "picks"):
        return []
    rows = _query(state / db, "select at, text, topic, source, id from picks where at>=? order by at desc", (since,))
    out = []
    for at, text, topic, source, pid in rows:
        if not isinstance(at, int) or not isinstance(text, str):
            continue
        out.append({"at": at, "text": text, "topic": topic if isinstance(topic, str) else "",
                    "source": "cloud" if source == "cloud" else "local", "read": verdicts.get(pid, False) is True})
    return out


def _fresh(at) -> Optional[bool]:
    return None if at is None else at


def build(state: Path, now: int, api: dict) -> dict:
    state = Path(state)
    now = int(now)
    api = api if isinstance(api, dict) else {}
    for key in ("state", "swarm", "p4", "p5", "personal"):
        if not isinstance(api.get(key), dict):
            api[key] = {}
    # window starts at Minsk midnight 13 days ago: 13 full days plus today
    since = _msinsk_midnight(now - (WINDOW_DAYS - 1) * 86_400_000)
    if not state.is_dir():
        raise Unavailable("state directory is unavailable")

    # ---- readings and formulas
    verdicts, journal = _load_events(state)
    p4 = _picks(state, "p4-lab.db", verdicts, since)
    p5 = _picks(state, "p5-lab.db", verdicts, since)
    formulas = p4 + p5
    # API fallback for a lab whose database is not readable yet
    for key, db_rows in (("p4", p4), ("p5", p5)):
        if db_rows:
            continue
        lab = api[key].get("lab") if isinstance(api[key].get("lab"), dict) else {}
        at = _ms(api[key].get("at")) or _ms(lab.get("at"))
        for p in lab.get("picks") or []:
            if isinstance(p, dict) and isinstance(p.get("text"), str) and at and at >= since:
                formulas.append({"at": at, "text": p["text"], "topic": str(p.get("topic", "")),
                                 "source": "cloud" if p.get("source") == "cloud" else "local", "read": False})

    days = []
    by_day: dict = {}
    for i in range(WINDOW_DAYS):
        d = minsk_day(since + i * 86_400_000)
        by_day[d] = {"day": d, "picks": 0, "cloud": 0, "read": 0}
    for f in formulas:
        d = minsk_day(f["at"])
        if d in by_day:
            by_day[d]["picks"] += 1
            by_day[d]["cloud"] += 1 if f["source"] == "cloud" else 0
            by_day[d]["read"] += 1 if f["read"] else 0
    days = list(by_day.values())

    recent, seen_texts = [], set()
    for f in sorted(formulas, key=lambda x: -x["at"]):
        if f["text"] in seen_texts:
            continue
        seen_texts.add(f["text"])
        recent.append({"at": f["at"], "text": f["text"], "theme": THEMES.get(f["topic"], "Намерение"),
                       "source": f["source"], "read": f["read"]})
        if len(recent) >= RECENT_MAX:
            break

    # ---- personal memory (aggregates only)
    pm = state / "personal-memory.db"
    choices = avoided = 0
    variants = 0
    if _table_exists(pm, "choices"):
        row = _query(pm, "select count(*), coalesce(sum(avoided),0) from choices where minute>=?", (since,))  # minute is UTC ms
        if row:
            choices, avoided = int(row[0][0] or 0), int(row[0][1] or 0)
        row = _query(pm, "select count(distinct variant) from choices where minute>=?", (since,))
        variants = int(row[0][0]) if row else 0
        if not variants and _table_exists(pm, "variants"):
            row = _query(pm, "select count(*) from variants")
            variants = int(row[0][0]) if row else 0
    if not choices:
        mem = api["personal"].get("memory") if isinstance(api["personal"].get("memory"), dict) else {}
        choices, avoided = int(mem.get("choices") or 0), int(mem.get("avoided") or 0)

    # ---- temple aggregates (no scans of the big tables)
    archive = 0
    for db in ("p4-lab.db", "p5-lab.db"):
        if _table_exists(state / db, "archive"):
            row = _query(state / db, "select count(*) from archive")
            archive += int(row[0][0]) if row else 0
    known_ids = set()
    for db in ("p4-lab.db", "p5-lab.db"):
        if _table_exists(state / db, "picks"):
            known_ids.update(r[0] for r in _query(state / db, "select distinct id from picks"))
    events = sum(1 for pid in journal if pid in known_ids)    # unique keys of real picks only
    cycles = 0
    themes = []
    molba = state / "molba.db"
    if _table_exists(molba, "swarm_intentions"):
        rows = _query(molba, "select intention, detail_events, detail_cycles, omitted_events, omitted_cycles "
                             "from swarm_intentions")
        for name, ev, cyc, oe, oc in rows:
            cycles += int(cyc or 0) + int(oc or 0)
            themes.append({"name": THEMES.get(name, "Намерение") if isinstance(name, str) else "Намерение",
                           "count": int(ev or 0) + int(oe or 0)})
        themes.sort(key=lambda t: -t["count"])
        merged: dict = {}
        for t in themes:
            merged[t["name"]] = merged.get(t["name"], 0) + t["count"]
        themes = [{"name": n, "count": c} for n, c in merged.items()]
        themes.sort(key=lambda t: -t["count"])
    if not themes:
        sw = api["swarm"].get("focus")
        if isinstance(sw, dict):
            themes = [{"name": THEMES.get(k, "Намерение"), "count": int(v or 0)} for k, v in sw.items()
                      if isinstance(v, (int, float)) and not isinstance(v, bool)]
            themes.sort(key=lambda t: -t["count"])
    if not cycles:
        cycles = int(api["swarm"].get("total_cycles") or 0)

    # ---- nodes from the parsed API: real freshness only
    nodes = []
    for key, title in NODE_SOURCES:
        at = _ms(api[key].get("at")) or _ms(api[key].get("updated_at"))
        if at is None:
            nodes.append({"name": title, "at": 0, "detail": "Нет свежих данных узла", "status": "unknown"})
            continue
        age = now - at
        status = "live" if 0 <= age <= LIVE_MS else "stale"
        detail = "Узел обновляется" if status == "live" else "Данные узла устарели"
        if key == "swarm" and isinstance(api[key].get("workers"), int):
            detail += ", рой в сборе"
        nodes.append({"name": title, "at": at, "detail": detail, "status": status})

    # ---- strategies of both labs
    strat: dict = {}
    for db in ("p4-lab.db", "p5-lab.db"):
        if _table_exists(state / db, "strategy"):
            for name, al, be in _query(state / db, "select name, alpha, beta from strategy"):
                n = max(0, int(round((al or 1) + (be or 1) - 2)))
                wins = max(0, int(round((al or 1) - 1)))
                s = strat.setdefault(name, [0, 0])
                s[0] += n
                s[1] += wins
    strategies = [{"name": ARMS.get(k, k) if isinstance(k, str) else "Стратегия", "n": v[0], "wins": v[1]}
                  for k, v in strat.items()]
    strategies.sort(key=lambda s: -s["n"])

    # ---- sync
    cloud_at = _ms(api["p5"].get("cloud", {}).get("at")) if isinstance(api["p5"].get("cloud"), dict) else None
    if cloud_at is None:
        cloud_at = _ms(api["p4"].get("cloud", {}).get("at")) if isinstance(api["p4"].get("cloud"), dict) else None
    mode = "local"  # this summary is computed on the Mac

    readable = bool(formulas or themes or strategies or choices or nodes_readable(api))
    if not readable:
        raise Unavailable("no memory source is readable")

    return {
        "at": now,
        "since": since,
        "days": days,
        "choices": choices,
        "avoided": avoided,
        "variants": variants,
        "archive": archive,
        "events": events,
        "cycles": cycles,
        "themes": themes,
        "recent": recent,
        "nodes": nodes,
        "milestones": [dict(m) for m in MILESTONES],
        "strategies": strategies,
        "sync": {"mode": mode, "at": now, "cloudAt": cloud_at or 0},
    }


def nodes_readable(api: dict) -> bool:
    return any(_ms(api[k].get("at")) is not None for k, _t in NODE_SOURCES)
