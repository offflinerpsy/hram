"""Personal practice window for the temple: tools/personal.py [--once] [--state-dir DIR].

One external LaunchAgent tick builds state/personal.json (atomic, 0600, no personal
data). Astronomy uses Swiss Ephemeris Moseph (no files, no network) for Minsk. Memory
is a bounded SQLite journal of this module's own minute choices only. Nothing here
judges the owner's outcomes; a missing swisseph degrades to "—". No repo imports.
"""
import argparse
import hashlib
import json
import math
import os
import sqlite3
import sys
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:  # Python 3.9+
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_STATE = ROOT / "state"
MINSK = (53.9045, 27.5615)  # latitude, longitude
TZ = "Europe/Minsk"
TOPICS = ("windfall", "money_surprise", "business_offer", "reserve", "debt_relief")
TOPIC_RU = {"windfall": "нежданные деньги", "money_surprise": "добрая весть",
            "business_offer": "достойное предложение", "reserve": "запас",
            "debt_relief": "свобода от долгов"}
CHALDEAN = ("Сатурн", "Юпитер", "Марс", "Солнце", "Венера", "Меркурий", "Луна")
DAY_RULER = ("Луна", "Марс", "Меркурий", "Юпитер", "Венера", "Сатурн", "Солнце")
MOON_NAMES = ("новолуние", "молодая", "первая четверть", "растущая",
              "полнолуние", "убывающая", "последняя четверть", "тёмная")
NUMBER_RU = ("ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять")
VARIANTS = ("календарь", "новизна", "покрытие")
MINUTE = 60000
HOUR = 3600000
DAY = 86400000
KEEP_DAYS = 90                      # bounded long horizon of real minute choices
MAX_ROWS = KEEP_DAYS * 1440
REPEAT_MS = 5 * MINUTE              # the same practice inside this gap is a real repeat
SKY_FRESH, SKY_CACHE = 6 * HOUR, 24 * HOUR   # the Kp feed stamps 3 h intervals
CLOUD_FRESH, CLOUD_CACHE = 12 * MINUTE, HOUR
COUNTS_FRESH = 22_000  # match wire.TTL for one-minute activity snapshots
MIN_LEN, MAX_LEN = 8, 12
TIGHT = 0.4                           # expected share of repeats inside REPEAT_MS
FOCUS_OFFLINE, FOCUS_SKY, FOCUS_CLOUD, FOCUS_HOUR, BOOST_MAX = 1.12, 0.12, 0.06, 0.06, 1.30
UNKNOWN = "—"
# The local profile's money_hours_note names the hours of Jupiter, Venus and the Sun as
# windows for money intentions. That is a symbolic tradition recorded in the profile, not a
# claim of influence on money: inside a focus window it adds one fixed small FOCUS_HOUR to
# the pacing boost, nothing else, and never beyond BOOST_MAX.
MONEY_HOURS = ("Юпитер", "Венера", "Солнце")


# ----------------------------------------------------------------- utilities
def ms(now):
    return int(now.timestamp() * 1000) // 1000 * 1000


def local(now):
    return now.astimezone(ZoneInfo(TZ)) if ZoneInfo and now.tzinfo else now


def reduce_number(n):
    while n > 9:
        n = sum(int(c) for c in str(n))
    return n


def seed(*parts):
    return int(hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:12], 16)


def whole(value, low, high):
    return isinstance(value, int) and not isinstance(value, bool) and low <= value <= high


def number(value, low, high):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and low <= value <= high)


def read_json(path):
    try:
        with open(path, encoding="utf8") as handle:
            value = json.load(handle)
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def fresh_at(value, now_ms, fresh):
    """The source's own stamp when it is not older than `fresh` ms; else None."""
    at = value.get("at")
    if not isinstance(at, (int, float)) or isinstance(at, bool) or not math.isfinite(at):
        return None
    return int(at) if -60000 <= now_ms - at <= fresh else None


def write_private(path, data):
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".personal-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf8") as handle:
            os.fchmod(handle.fileno(), 0o600)
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


# ----------------------------------------------------------------- ephemeris
def _swe():
    try:
        import swisseph as swe
        return swe
    except Exception:
        return None


def sky(now):
    """Moon phase and the real planetary-hour ruler; night hours before sunrise belong to
    the previous planetary day."""
    empty = {"moon": UNKNOWN, "planet": UNKNOWN, "ok": False}
    swe = _swe()
    if swe is None:
        return empty
    utc = now.astimezone(timezone.utc).replace(microsecond=0)
    try:
        nowjd = swe.julday(utc.year, utc.month, utc.day,
                           utc.hour + utc.minute / 60 + utc.second / 3600)
        flags = swe.FLG_MOSEPH
        phase = (swe.calc_ut(nowjd, swe.MOON, flags)[0][0]
                 - swe.calc_ut(nowjd, swe.SUN, flags)[0][0]) % 360
        position = (MINSK[1], MINSK[0], 0)

        def crossing(start, flag):
            status, result = swe.rise_trans(start, swe.SUN, flag, position, 0.0, 0.0, flags)
            return result[0] if status == 0 else None

        rise = crossing(nowjd - 1.5, swe.CALC_RISE)
        if rise is None or rise > nowjd:
            return empty
        following = crossing(rise + 0.5, swe.CALC_RISE)
        if following is not None and following <= nowjd:
            rise, following = following, crossing(following + 0.5, swe.CALC_RISE)
        sunset = crossing(rise, swe.CALC_SET)
        if following is None or sunset is None or not rise < sunset < following or nowjd >= following:
            return empty
        risen = datetime(2000, 1, 1, 12, tzinfo=timezone.utc) + timedelta(days=rise - 2451545.0)
        ruler = DAY_RULER[(risen + timedelta(seconds=MINSK[1] * 240)).weekday()]
        index = int(12 * (nowjd - rise) / (sunset - rise)) if nowjd < sunset \
            else 12 + int(12 * (nowjd - sunset) / (following - sunset))
    except Exception:
        return empty
    return {"moon": MOON_NAMES[int((phase + 22.5) // 45) % 8],
            "planet": CHALDEAN[(CHALDEAN.index(ruler) + index) % 7], "ok": True}


def numerology(profile, day):
    """Personal number from the local profile's life path and today's date. The date of
    birth is never read here and nothing personal leaves this function."""
    people = profile.get("people") if isinstance(profile, dict) else None
    life = family = 0
    if isinstance(people, dict):
        person = people.get("alex")
        if not isinstance(person, dict):
            first = next(iter(people.values()), None)
            person = first if isinstance(first, dict) else {}
        life = person.get("life_path")
    value = profile.get("family_number") if isinstance(profile, dict) else None
    family = value if isinstance(value, int) and not isinstance(value, bool) else 0
    life = life if isinstance(life, int) and not isinstance(life, bool) and 1 <= life <= 9 \
        else (family if 1 <= family <= 9 else 0)
    return reduce_number(life + reduce_number(day.year) + reduce_number(day.month)
                         + reduce_number(day.day)) or 9


# ----------------------------------------------------------------- windows
def window(day_key, hour, number_):
    """Seeded 8–12 minute window inside one local hour, ending before the next hour."""
    length = MIN_LEN + seed(day_key, hour, number_, "len") % (MAX_LEN - MIN_LEN + 1)
    start = 3 + seed(day_key, hour, number_, "start") % (57 - length - 2)
    return start, start + length


def plan(now, number_, tomorrow=None):
    """(mode, until, nextFocus) in ms. One focus window every local hour; `until` ends the
    window running now, `nextFocus` starts the first window that has not begun. A window on
    the next local date uses that date's number, so the plan stays right around midnight."""
    tomorrow = number_ if tomorrow is None else tomorrow

    def start_of(hour, value):
        return ms(hour.replace(minute=window(hour.strftime("%Y-%m-%d"), hour.hour, value)[0]))

    here = local(now).replace(minute=0, second=0, microsecond=0)
    now_ms = ms(now)
    for step in (0, 1):                  # this hour, or the next one after its window
        hour = here + timedelta(hours=step)
        new_day = hour.strftime("%Y-%m-%d") != here.strftime("%Y-%m-%d")
        value = tomorrow if new_day else number_
        start_ms = start_of(hour, value)
        end_ms = ms(hour.replace(minute=window(hour.strftime("%Y-%m-%d"), hour.hour, value)[1]))
        if now_ms < start_ms:
            return "base", start_ms, start_ms
        if now_ms < end_ms:
            following = hour + timedelta(hours=1)
            return "focus", end_ms, start_of(following, tomorrow if following.date() != hour.date() else value)
    raise RuntimeError("unreachable")


# ----------------------------------------------------------------- memory
SCHEMA = """
CREATE TABLE IF NOT EXISTS choices (
  minute INTEGER PRIMARY KEY, day TEXT NOT NULL, topic TEXT NOT NULL,
  practice TEXT NOT NULL, variant INTEGER NOT NULL, repeat INTEGER NOT NULL, avoided INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS variants (
  variant INTEGER PRIMARY KEY, picks INTEGER NOT NULL, novelty REAL NOT NULL
);
"""


class Memory:
    """Bounded journal of real choices. `minute` is the start of the minute in ms."""

    def __init__(self, path, now_ms):
        self.db = sqlite3.connect(str(path))
        self.db.executescript(SCHEMA)
        self.db.execute("DELETE FROM choices WHERE minute < ? OR minute <= (SELECT COALESCE(MAX(minute), ?) "
                        "FROM choices) - ?", (now_ms - KEEP_DAYS * DAY, now_ms, MAX_ROWS * MINUTE))
        self.db.commit()

    def get(self, minute):
        return self.db.execute("SELECT topic, practice, variant FROM choices WHERE minute=?",
                               (minute,)).fetchone()

    def day(self, minute):
        """Rows of the last 24 h: (minute start in ms, practice)."""
        return self.db.execute("SELECT minute, practice FROM choices WHERE minute >= ? ORDER BY minute",
                               (minute - DAY,)).fetchall()

    def totals(self):
        return dict(self.db.execute("SELECT practice, COUNT(*) FROM choices GROUP BY practice"))

    def topics(self):
        return dict(self.db.execute("SELECT topic, COUNT(*) FROM choices GROUP BY topic"))

    def stats(self):
        return {v: [p, n] for v, p, n in self.db.execute(
            "SELECT variant, picks, novelty FROM variants")}

    def add(self, minute, day, topic, practice, variant, repeat, avoided, novelty):
        picks, mean = self.stats().get(variant, [0, 0.0])
        with self.db:
            self.db.execute("INSERT INTO choices VALUES (?,?,?,?,?,?,?)",
                            (minute, day, topic, practice, variant, repeat, avoided))
            self.db.execute("INSERT OR REPLACE INTO variants VALUES (?,?,?)",
                            (variant, picks + 1, (mean * picks + novelty) / (picks + 1)))

    def summary(self):
        q = self.db.execute
        rows = q("SELECT COUNT(*), COUNT(DISTINCT day), COUNT(DISTINCT practice), "
                 "COALESCE(SUM(avoided), 0) FROM choices").fetchone()
        recent = q("SELECT COUNT(*), COALESCE(SUM(repeat), 0) FROM (SELECT repeat FROM choices "
                   "ORDER BY minute DESC LIMIT 200)").fetchone()
        total, days, unique, avoided = rows
        rate = recent[1] / recent[0] if recent[0] else 0.0   # share of tight repeats
        coverage = unique / 32
        tight = min(1.0, rate / TIGHT)      # an even rotation of a six-practice theme repeats ~TIGHT
        score = round(max(0.0, min(1.0, 0.55 * (1 - tight) + 0.45 * min(1.0, coverage / 0.5))), 3)
        if total < 24:
            style = "знакомство"
        elif rate <= TIGHT * 0.6 and coverage >= 0.5:
            style = "широкий"
        elif rate <= TIGHT * 1.3:
            style = "ровный"
        else:
            style = "осторожный"
        return {"days": days, "choices": total, "unique": unique, "avoided": avoided,
                "style": style, "score": score}


# ----------------------------------------------------------------- selection
def candidates(corpus, topic):
    return sorted({s.get("id") for s in corpus.get("spells", []) if isinstance(s, dict)
                   and isinstance(s.get("id"), str) and topic in (s.get("intentions") or [])
                   and isinstance(s.get("text"), str) and s["text"].strip()})


def calendar_practice(ids, number_, day_key, hour, topic):
    return sorted(ids)[seed(day_key, hour, number_, topic) % len(ids)] if ids else None


def swarm_counts(state, now_ms):
    """Fresh aggregate finance-topic counts from swarm.json {updated_at, focus:{topic:n}}."""
    value = read_json(state / "swarm.json")
    focus = value.get("focus")
    updated = value.get("updated_at")
    if value.get("running", True) is not True or not isinstance(focus, dict) or not number(updated, 0, 1e12):
        return None
    if not -5 <= now_ms / 1000 - updated <= COUNTS_FRESH / 1000:
        return None
    return [focus.get(t) for t in TOPICS]


def remote_counts(state, now_ms):
    """Fresh aggregate counts from remote.json {at, data:{at, focus:[five numbers in TOPICS order]}}."""
    data = read_json(state / "remote.json").get("data")
    focus = data.get("focus") if isinstance(data, dict) else None
    at = data.get("at") if isinstance(data, dict) else None
    if not isinstance(data, dict) or data.get("online", 1) != 1 or not number(at, 0, now_ms + 5000):
        return None
    if not isinstance(focus, list) or len(focus) != 5 or fresh_at({"at": at}, now_ms, COUNTS_FRESH) is None:
        return None
    return focus


def topic_coverage(state, now_ms):
    """Share of each finance topic (0..1) across the fresh sources; None when nothing is fresh.
    Only counts are used: stale, malformed or missing sources are neutral."""
    lists = []
    for values in (swarm_counts(state, now_ms), remote_counts(state, now_ms)):
        if values and all(whole(v, 0, 10 ** 12) for v in values) and sum(values) > 0:
            lists.append([v / sum(values) for v in values])
    return [sum(column) / len(column) for column in zip(*lists)] if lists else None


def sky_signal(sky_src, now_ms):
    """(status, kp or None, at) from sky-source.json {v, checked, status, kp, at}."""
    """(status, kp or None, at). The feed stamps the start of a 3 h interval, so a reading
    is live for 6 h; the source's own "cached" is honoured and never boosts."""
    at = fresh_at(sky_src, now_ms, SKY_CACHE)
    status = sky_src.get("status")
    if at is None or status not in ("live", "cached"):
        return "offline", None, 0
    kp = sky_src.get("kp")
    if not number(kp, 0, 9):
        return "offline", None, 0
    kp = round(float(kp), 3)
    if status != "cached" and now_ms - at <= SKY_FRESH:
        return "live", kp, at
    return "cached", kp, at


def cloud_signal(cloud_src, now_ms):
    """(status, slot or None, ticks, at) from cloud-source.json {v, checked, status, at, ticks, slot, gaps}."""
    at = fresh_at(cloud_src, now_ms, CLOUD_CACHE)
    status = cloud_src.get("status")
    if at is None or status not in ("live", "cached"):
        return "offline", None, 0, 0
    slot, ticks = cloud_src.get("slot"), cloud_src.get("ticks")
    if not whole(slot, 0, 4) or not whole(ticks, 0, 10 ** 12):
        return "offline", None, 0, 0
    if status != "cached" and now_ms - at <= CLOUD_FRESH:
        return "live", slot, ticks, at
    return "cached", None, ticks, at


def calendar_topic(number_, hour, moon):
    return (number_ + hour + (MOON_NAMES.index(moon) if moon in MOON_NAMES else 0)) % 5


def choose(memory, corpus, ctx):
    """(topic, practice, variant, repeat, avoided, novelty) from the journal and public signals."""
    now_ms = ctx["now"]                  # the start of the current minute, in ms
    day_rows = memory.day(now_ms)        # ascending: the newest occurrence wins
    last = {practice: at for at, practice in day_rows}
    previous = day_rows[-1][1] if day_rows else None
    total = memory.totals()
    topic_seen = memory.topics()
    index = ctx["index"]
    if ctx["slot"] is not None:             # the real remote slot turns the theme a little
        index = (index + ctx["slot"]) % 5
    coverage = ctx["coverage"]
    if coverage and (ctx["number"] + ctx["hour"]) % 3 == 0:   # a mild nod to a rare theme
        low = min(range(5), key=lambda i: (coverage[i] + topic_seen.get(TOPICS[i], 0) / 1000.0, i))
        index = low
    topic = TOPICS[index]
    ids = candidates(corpus, topic)
    if not ids:
        topic = next((t for t in TOPICS if candidates(corpus, t)), None)
        ids = candidates(corpus, topic) if topic else []
    if not ids:
        return None
    if len(ids) > 1 and previous in ids:    # never the same practice twice in a row
        ids = [i for i in ids if i != previous]
    cal = calendar_practice(ids, ctx["number"], ctx["day"], ctx["hour"], topic)
    peak = max(total.values(), default=1)
    # Three compared variants: the calendar's pick, the least recently used, the least used.
    table = memory.stats()
    # Include unseen options in the denominator and rank before rounding.
    elapsed_days = {i: max(0.0, min(1.0, (now_ms - last[i]) / DAY)) if i in last else 1.0
                    for i in ids}
    widest = max(elapsed_days.values())
    best = None
    for variant, pick in enumerate((
            cal,
            min(ids, key=lambda i: (last.get(i, -1), i)),                 # least recently used
            min(ids, key=lambda i: (total.get(i, 0), i)))):
        elapsed = elapsed_days[pick]
        novelty = round(elapsed, 4)
        picks, mean = table.get(variant, [0, 0.0])
        learned = max(-0.1, min(0.1, (mean - 0.7) * 0.5)) if picks >= 40 else 0.0
        # Novelty counts relative to the least recently used practice, so a minute-scale
        # rotation is compared fairly while the journal keeps the plain share of a day.
        quality = 0.5 * (elapsed / widest if widest else 0.0) + 0.3 * (1 - total.get(pick, 0) / peak) \
            + 0.2 * (1.0 if pick == cal else 0.0) + learned
        key = (round(quality, 6), -variant, pick)
        if best is None or key > best[0]:
            best = (key, variant, pick, novelty)
    _, variant, practice, novelty = best
    repeat = int(practice in last and now_ms - last[practice] < REPEAT_MS)
    avoided = int(cal in last and cal != practice)
    return topic, practice, variant, repeat, avoided, novelty


def build(state, now, corpus=None, profile=None):
    """The whole snapshot for this minute. Re-running inside a minute reuses its journal row."""
    state = Path(state)
    at_ms = int(now.timestamp() * 1000)
    now_ms = ms(now)                     # whole seconds
    minute = now_ms // MINUTE * MINUTE   # the minute start in ms: the journal key
    here = local(now)
    day_key = here.strftime("%Y-%m-%d")
    if corpus is None:
        corpus = read_json(ROOT / "data" / "spells" / "prosperity.json")
    if profile is None:
        profile = read_json(state / "profile.json")
    number_ = numerology(profile, here)
    sky_now = sky(now)
    mode, until, next_focus = plan(now, number_, numerology(profile, here + timedelta(days=1)))
    sky_src = read_json(state / "sky-source.json")
    cloud_src = read_json(state / "cloud-source.json")
    sky_status, kp, sky_at = sky_signal(sky_src, now_ms)
    cloud_status, slot, ticks, cloud_at = cloud_signal(cloud_src, now_ms)
    ctx = dict(state=state, now=minute, number=number_, day=day_key, hour=here.hour,
               index=calendar_topic(number_, here.hour, sky_now["moon"]), slot=slot,
               coverage=topic_coverage(state, now_ms))
    memory = Memory(state / "personal-memory.db", now_ms)
    stored = memory.get(minute)
    if stored:
        topic, practice, variant = stored
    else:
        picked = choose(memory, corpus, ctx)
        if picked is None:
            raise RuntimeError("prosperity.json has no usable practices")
        topic, practice, variant, repeat, avoided, novelty = picked
        memory.add(minute, day_key, topic, practice, variant, repeat, avoided, novelty)

    # Symbolic pacing only: the base is exactly 1, a focus window keeps a floor when offline,
    # only fresh public signals and the profile's money hours add, never beyond BOOST_MAX.
    # Kp 0 is a real quiet reading and adds nothing.
    boost = 1.0
    if mode == "focus":
        boost = FOCUS_OFFLINE + (FOCUS_SKY * kp / 9 if sky_status == "live" and kp is not None
                                 else 0.0) \
            + (FOCUS_CLOUD if cloud_status == "live" else 0.0) \
            + (FOCUS_HOUR if sky_now["planet"] in MONEY_HOURS else 0.0)
    boost = round(min(BOOST_MAX, boost), 2)
    reason = " · ".join(["час " + sky_now["planet"], "луна " + sky_now["moon"],
                         "число " + NUMBER_RU[number_],
                         "фокус-окно" if mode == "focus" else "фоновый ритм",
                         TOPIC_RU.get(topic, topic), VARIANTS[variant] if variant in (0, 1, 2) else "календарь"])
    return {
        "v": 1, "at": at_ms, "mode": mode, "topic": topic, "practiceId": practice,
        "reason": reason[:120],
        "calendar": {"moon": sky_now["moon"], "planet": sky_now["planet"], "number": number_,
                     "until": until, "nextFocus": next_focus},
        "memory": memory.summary(),
        "sky": {"status": sky_status, "kp": kp, "at": sky_at},
        "cloud": {"status": cloud_status, "at": cloud_at, "ticks": ticks,
                  "slot": slot if slot is not None else 0},
        "boost": boost,
    }


def run_once(state, now=None):
    state = Path(state)
    state.mkdir(parents=True, exist_ok=True)
    now = now or datetime.now(ZoneInfo(TZ))
    snapshot = build(state, now)
    write_private(state / "personal.json", snapshot)
    return snapshot


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build state/personal.json once.")
    parser.add_argument("--state-dir", default=str(DEFAULT_STATE))
    parser.add_argument("--once", action="store_true", default=True,
                        help="single tick (default; the LaunchAgent calls every minute)")
    args = parser.parse_args(argv)
    try:
        snapshot = run_once(args.state_dir)
    except Exception as error:  # a failed tick leaves the previous file in place
        print("personal: " + type(error).__name__, file=sys.stderr)
        return 1
    print(json.dumps({k: snapshot[k] for k in ("at", "mode", "topic", "practiceId")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
