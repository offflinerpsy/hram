"""Exact aggregate counters and a rate-limited sample of completed events."""
from datetime import datetime, timezone
from typing import NamedTuple

from .adaptive import FINANCE

SAMPLE_INTERVAL_SECONDS = 10

SCHEMA = """
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL, worker TEXT NOT NULL, person TEXT NOT NULL,
  tradition TEXT NOT NULL, spell_id TEXT NOT NULL, spell_title TEXT NOT NULL,
  intention TEXT NOT NULL, freq_hz REAL NOT NULL, cycles INTEGER NOT NULL,
  moon TEXT, planet_hour TEXT
);
CREATE TABLE IF NOT EXISTS miracles(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL, category TEXT NOT NULL, amount REAL,
  description TEXT NOT NULL, resonance_events_before INTEGER
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS swarm_ledger(
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  event_id INTEGER NOT NULL,
  last_sample_at REAL NOT NULL
);
INSERT OR IGNORE INTO swarm_ledger VALUES(1, 0, -1);
CREATE TABLE IF NOT EXISTS swarm_learning(
  singleton INTEGER PRIMARY KEY CHECK (singleton=1),
  learned_uses INTEGER NOT NULL CHECK (learned_uses>=0)
);

CREATE TABLE IF NOT EXISTS swarm_gratitude(
  phrase TEXT PRIMARY KEY,
  pairs INTEGER NOT NULL CHECK(pairs > 0),
  cycles INTEGER NOT NULL CHECK(cycles >= pairs)
);

CREATE TABLE IF NOT EXISTS swarm_intentions(
  intention TEXT PRIMARY KEY,
  detail_events INTEGER NOT NULL, detail_cycles INTEGER NOT NULL,
  omitted_events INTEGER NOT NULL, omitted_cycles INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS swarm_workers(worker TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS swarm_focus(
  second INTEGER NOT NULL, intention TEXT NOT NULL, events INTEGER NOT NULL,
  PRIMARY KEY(second,intention)
);
CREATE TABLE IF NOT EXISTS swarm_seconds(
  second INTEGER PRIMARY KEY, events INTEGER NOT NULL
);
"""

INSERT_EVENT = """
INSERT INTO events(ts,worker,person,tradition,spell_id,spell_title,
                   intention,freq_hz,cycles,moon,planet_hour)
VALUES(?,?,?,?,?,?,?,?,?,?,?)
"""

ADD_INTENT_COUNTS = """
INSERT INTO swarm_intentions(intention,detail_events,detail_cycles,omitted_events,omitted_cycles)
{}
ON CONFLICT(intention) DO UPDATE SET
  detail_events=swarm_intentions.detail_events+excluded.detail_events,
  detail_cycles=swarm_intentions.detail_cycles+excluded.detail_cycles,
  omitted_events=swarm_intentions.omitted_events+excluded.omitted_events,
  omitted_cycles=swarm_intentions.omitted_cycles+excluded.omitted_cycles
"""

ADD_SECOND_COUNTS = """
INSERT INTO swarm_seconds(second,events)
{}
ON CONFLICT(second) DO UPDATE SET events=swarm_seconds.events+excluded.events
"""

AFTER_CURSOR = "id > (SELECT event_id FROM swarm_ledger WHERE singleton=1)"


ADD_FOCUS = """
INSERT INTO swarm_focus(second,intention,events)
{}
ON CONFLICT(second,intention) DO UPDATE SET events=swarm_focus.events+excluded.events
"""


class Event(NamedTuple):
    worker: str
    person: str
    tradition: str
    spell_id: str
    spell_title: str
    intention: str
    freq: float
    cycles: int
    moon: str
    planet_hour: str


def utc_timestamp(wall_time):
    return datetime.fromtimestamp(wall_time, timezone.utc).isoformat()


def has_ledger(conn):
    return conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='swarm_ledger'"
    ).fetchone() is not None


def total_events(conn):
    """Count aggregate events plus any detail appended by an older engine."""
    if not has_ledger(conn):
        return conn.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    return conn.execute(
        "SELECT COALESCE((SELECT SUM(detail_events+omitted_events) FROM swarm_intentions), 0) + "
        f"(SELECT COUNT(*) FROM events WHERE {AFTER_CURSOR})"
    ).fetchone()[0]


def reconcile_legacy(conn, second):
    """Import the legacy tail once. The cursor always includes our own samples."""
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(ADD_INTENT_COUNTS.format(
            f"SELECT intention, COUNT(*), SUM(cycles), 0, 0 FROM events WHERE {AFTER_CURSOR} "
            "GROUP BY intention"
        ))
        conn.execute(
            f"INSERT OR IGNORE INTO swarm_workers "
            f"SELECT DISTINCT worker FROM events WHERE {AFTER_CURSOR}"
        )
        conn.execute(ADD_FOCUS.format(
            f"SELECT CAST(strftime('%s',ts) AS INTEGER), intention, COUNT(*) FROM events "
            f"WHERE ts >= ? AND ts < ? AND {AFTER_CURSOR} GROUP BY 1,2"
        ), (utc_timestamp(second - 59), utc_timestamp(second + 1)))
        conn.execute(ADD_SECOND_COUNTS.format(
            f"SELECT CAST(strftime('%s',ts) AS INTEGER), COUNT(*) FROM events "
            f"WHERE ts >= ? AND ts < ? AND {AFTER_CURSOR} GROUP BY 1"
        ), (utc_timestamp(second - 59), utc_timestamp(second + 1)))
        conn.execute(
            "UPDATE swarm_ledger SET event_id="
            "COALESCE((SELECT MAX(id) FROM events),0) WHERE singleton=1"
        )
        conn.execute("DELETE FROM swarm_focus WHERE second < ?", (second - 59,))
        conn.execute("DELETE FROM swarm_seconds WHERE second < ?", (second - 59,))


def resume_learned_uses(conn, previous):
    """Seed once from legacy telemetry, then trust only committed counts."""
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT learned_uses FROM swarm_learning WHERE singleton=1").fetchone()
        if row is not None:
            return row[0]
        initial = previous if type(previous) is int and 0 <= previous <= total_events(conn) else 0
        conn.execute("INSERT INTO swarm_learning VALUES(1,?)", (initial,))
        return initial


def gratitude_counts(conn):
    """Only paired work since installation. No backfill of earlier intentions."""
    pairs, cycles = conn.execute(
        "SELECT COALESCE(SUM(pairs),0),COALESCE(SUM(cycles),0) FROM swarm_gratitude"
    ).fetchone()
    return {"pairs": pairs, "cycles": cycles}


def record_batch(conn, counts, new_workers, sample, wall_time, *, learned_uses=0, gratitude=None):
    """Write the whole batch or roll it back, including its sample and rate."""
    second = int(wall_time)
    total = sum(events for events, _ in counts.values())
    if type(learned_uses) is not int or not 0 <= learned_uses <= total:
        raise ValueError("Invalid learned count")
    if not all(type(n) is int and n > 0 and type(c) is int and c >= n
               for n, c in counts.values()):
        raise ValueError("Invalid event or cycle count")
    # Legacy importers have no gratitude. Current engine always supplies a batch.
    if gratitude is not None:
        if (any(not isinstance(k, str) or len(k) != 3 or k[0] != 'g' or
                not k[1:].isascii() or not k[1:].isdigit() or not 1 <= int(k[1:]) <= 24 or
                type(n) is not int or n <= 0 or type(c) is not int or c < n
                for k, (n, c) in gratitude.items())
                or sum(n for n, _ in gratitude.values()) != total
                or sum(c for _, c in gratitude.values()) != sum(c for _, c in counts.values())):
            raise ValueError("Gratitude must match completed events and cycles")
    events, cycles = counts.get(sample.intention, (0, 0))
    if (not events or type(sample.cycles) is not int or sample.cycles < 1
            or cycles - sample.cycles < events - 1 or (events == 1 and cycles != sample.cycles)):
        raise ValueError("Sample inconsistent with batch")
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        cursor, last_sample = conn.execute(
            "SELECT event_id,last_sample_at FROM swarm_ledger WHERE singleton=1"
        ).fetchone()
        # A writer from an older release cannot honor the process lock. Fail
        # safely if one writes while this run owns the ledger.
        newest = conn.execute("SELECT COALESCE(MAX(id),0) FROM events").fetchone()[0]
        if newest != cursor:
            raise RuntimeError("Старая версия движка одновременно пишет в events")
        keep_sample = last_sample == -1 or wall_time >= last_sample + SAMPLE_INTERVAL_SECONDS
        if keep_sample:
            event_id = conn.execute(INSERT_EVENT, (utc_timestamp(wall_time), *sample)).lastrowid
            conn.execute(
                "UPDATE swarm_ledger SET event_id=?,last_sample_at=? WHERE singleton=1",
                (event_id, wall_time),
            )
        grouped = []
        for intent, (events, cycles) in counts.items():
            has_sample = keep_sample and sample.intention == intent
            detail_events = int(has_sample)
            detail_cycles = sample.cycles if has_sample else 0
            grouped.append((intent, detail_events, detail_cycles,
                            events - detail_events, cycles - detail_cycles))
        conn.executemany(ADD_INTENT_COUNTS.format("VALUES(?,?,?,?,?)"), grouped)
        if gratitude:
            conn.executemany(
                "INSERT INTO swarm_gratitude(phrase,pairs,cycles) VALUES(?,?,?) "
                "ON CONFLICT(phrase) DO UPDATE SET pairs=pairs+excluded.pairs,cycles=cycles+excluded.cycles",
                ((key, n, c) for key, (n, c) in gratitude.items()),
            )
        if learned_uses:
            conn.execute(
                "INSERT INTO swarm_learning VALUES(1,?) ON CONFLICT(singleton) DO UPDATE "
                "SET learned_uses=swarm_learning.learned_uses+excluded.learned_uses",
                (learned_uses,),
            )
        conn.executemany("INSERT OR IGNORE INTO swarm_workers VALUES(?)",
                         ((name,) for name in new_workers))
        conn.executemany(ADD_FOCUS.format("VALUES(?,?,?)"),
                         ((second, key, pair[0]) for key, pair in counts.items()))
        conn.execute(ADD_SECOND_COUNTS.format("VALUES(?,?)"), (second, total))
        conn.execute("DELETE FROM swarm_focus WHERE second < ?", (second - 59,))
        conn.execute("DELETE FROM swarm_seconds WHERE second < ?", (second - 59,))


def intention_counts(conn):
    return conn.execute(
        f"""SELECT intention, SUM(events) AS c, SUM(cycles) AS s FROM (
            SELECT intention,detail_events+omitted_events AS events,
                   detail_cycles+omitted_cycles AS cycles FROM swarm_intentions
            UNION ALL
            SELECT intention,COUNT(*),SUM(cycles) FROM events WHERE {AFTER_CURSOR}
            GROUP BY intention
        ) GROUP BY intention ORDER BY c DESC, intention"""
    ).fetchall()


def workers_seen(conn):
    return conn.execute(
        f"""SELECT COUNT(*) FROM (
            SELECT worker FROM swarm_workers
            UNION
            SELECT worker FROM events WHERE {AFTER_CURSOR}
        )"""
    ).fetchone()[0]


def metrics(conn, second):
    return conn.execute(
        f"""SELECT
            COALESCE((SELECT SUM(detail_events+omitted_events) FROM swarm_intentions),0)
                + (SELECT COUNT(*) FROM events WHERE {AFTER_CURSOR}),
            COALESCE((SELECT SUM(detail_cycles+omitted_cycles) FROM swarm_intentions),0)
                + COALESCE((SELECT SUM(cycles) FROM events WHERE {AFTER_CURSOR}),0),
            COALESCE((SELECT SUM(events) FROM swarm_seconds WHERE second BETWEEN ? AND ?),0)
                + (SELECT COUNT(*) FROM events WHERE {AFTER_CURSOR} AND ts >= ? AND ts < ?)""",
        (second - 59, second, utc_timestamp(second - 59), utc_timestamp(second + 1)),
    ).fetchone()

def focus_last_minute(conn, second):
    counts = dict(conn.execute(
        f"""SELECT intention,SUM(events) FROM (
            SELECT intention,events FROM swarm_focus WHERE second BETWEEN ? AND ?
            UNION ALL
            SELECT intention,COUNT(*) FROM events WHERE {AFTER_CURSOR} AND ts >= ? AND ts < ?
            GROUP BY intention
        ) GROUP BY intention""",
        (second - 59, second, utc_timestamp(second - 59), utc_timestamp(second + 1))))
    return {key: counts.get(key, 0) for key in FINANCE}
