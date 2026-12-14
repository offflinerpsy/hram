"""P4 release plan: tools/p4_plan.py (imported by the orchestrator; no CLI side effects).

    build(state: Path, now_ms: int, cloud: dict, personal: dict) -> plan

Contract with P3 (epoch ms everywhere; anything older than STALE_MS is inactive):
    {v:1, at, until, focus, boost, next, reason, events:[{at,label}], hours:[{start,end,boost,planet}],
     actualRate, targetRate, baseMs, envelope}
`hours` = the next 48 local hours, one window per hour, absolute ms inside that hour.
`events` = every cached astronomical event of the 45-day horizon (at >= now).

Managed meaning of the multiplier (boost)
-----------------------------------------
`boost` is a PACE multiplier and nothing else. The base pause between two readings is
`baseMs` (24 s) and the engine waits about `baseMs / boost` seconds: 1.0 is the P3 base
rhythm, 3.0 is the hard limit (24 -> 8 s pause), the background never leaves 1.15–1.35.
Inside a window the multiplier follows a trapezoid `envelope` (0..1; 20 % ramp-in, 20 %
ramp-out), so pace rises and falls smoothly. The peak of a window is set by:

  * calendar, fixed and non-learning: 1.70 in an ordinary window; > 2 in a special one
    (symbolic hour of Jupiter, Venus or the Sun, or a real astronomical event within
    +-3 h); +0.15 in a money hour, +0.30 near an event, fresh cloud coherence +-0.20;
  * feedback, only from real records in state/p4-events.jsonl: desired completions per
    minute at that peak (base pause + mean real reading duration) against the measured
    pace of the last 24 h, bounded to x0.85..x1.30 so a special hour stays above 2 when the
    records are safe, and always slowed down by failed readings and long reading durations.

Nothing here learns from "luck", predicts outcomes, advises on risk or promises results:
the calendar only spreads the pace over the day. Offline (no swisseph, no cache, no
records) the plan is neutral.

Astronomy: Swiss Ephemeris Moseph (no files, no network), Europe/Minsk. Moon phases
(4, to the minute) and sign ingresses of the Sun and 4 planets are cached for 45+ days in
`state/p4-sky.json`. Moon phases use an unwrapped, strictly increasing elongation (no
phantom roots at the 180 deg wrap); ingresses compare sign indexes, so 359 -> 0 is an
ordinary change and the 12 h step is far below the daily motion of any body used.
"""
import json
import math
import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import personal  # noqa: E402  (P3: numerology, window, plan, sky)

V = 1
STALE_MS = 180 * 1000
MINUTE, HOUR, DAY = 60 * 1000, 3600 * 1000, 86400 * 1000
HORIZON_HOURS = 48
CACHE_AHEAD, MIN_AHEAD = 60 * DAY, 45 * DAY
BASE_MS = 24 * 1000
BOOST_MIN, BOOST_MAX = 1.15, 3.0
BOOST_BG = (1.15, 1.35)
LEN_MIN, LEN_MAX, STRONG_MIN, STRONG_MAX = 16, 24, 25, 32
EVENT_NEAR = 3 * HOUR
PEAK_ORDINARY, PEAK_SPECIAL = 1.70, 2.45
TOPICS = personal.TOPICS
SIGNS = ("Овен", "Телец", "Близнецы", "Рак", "Лев", "Дева", "Весы", "Скорпион",
         "Стрелец", "Козерог", "Водолей", "Рыбы")
PLANETS = (("Солнце", "SUN"), ("Меркурий", "MERCURY"), ("Венера", "VENUS"),
           ("Марс", "MARS"), ("Юпитер", "JUPITER"))
MOON_PHASES = ((0, "новолуние"), (90, "первая четверть"), (180, "полнолуние"), (270, "последняя четверть"))
MONEY_HOURS = personal.MONEY_HOURS
TZ = personal.TZ
UNKNOWN = "—"


def _clamp(value, low, high):
    return max(low, min(high, value))


def _num(value, low, high):
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and low <= value <= high)


def _zone():
    try:
        return personal.ZoneInfo(TZ)
    except Exception:
        return timezone.utc


# ----------------------------------------------------------------- ephemeris
def _jd(dt):
    utc = dt.astimezone(timezone.utc)
    return personal._swe().julday(utc.year, utc.month, utc.day,
                                  utc.hour + utc.minute / 60 + utc.second / 3600 + utc.microsecond / 3.6e9)


def _ms(jd):
    return int(round((jd - 2440587.5) * DAY)) // MINUTE * MINUTE


def _lon(swe, jd, body):
    return swe.calc_ut(jd, body, swe.FLG_MOSEPH)[0][0]


def _sign(lon):
    return int(lon // 30) % 12


def _bisect(test, lo, hi):
    """First point where `test` (True at lo, False at hi) turns False; to the minute."""
    for _ in range(16):
        if (hi - lo) * 1440 <= 1.0:
            break
        mid = (lo + hi) / 2
        if test(mid):
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def moon_phases(swe, lo_jd, hi_jd):
    """Exact phases segment by segment: for each 6 h step the wrapped elongation moves
    from a to b by delta=(b-a)%360 (always < 180 here), and phase p lies inside the step
    when 0 < (p-a)%360 <= delta. The root is bisected on the signed wrap-around of p, so
    the 360/180 wrap gives no phantom roots and the four labels cycle strictly."""
    def phase(jd):
        return (_lon(swe, jd, swe.MOON) - _lon(swe, jd, swe.SUN)) % 360

    out = []
    t0, a = lo_jd, phase(lo_jd)
    while t0 < hi_jd:
        t1 = min(t0 + 6 * HOUR / DAY, hi_jd)
        b = phase(t1)
        delta = (b - a) % 360
        if delta >= 180:                                # never happens for the Moon; do not guess
            raise ValueError("moon sampling step too coarse")
        for target, label in MOON_PHASES:
            if 0 < (target - a) % 360 <= delta:
                root = _bisect(lambda j, p=target: ((phase(j) - p + 180) % 360 - 180) <= 0, t0, t1)
                out.append((root, label))
        t0, a = t1, b
    return out


def ingresses(swe, lo_jd, hi_jd):
    out = []
    for name, const in PLANETS:
        body = getattr(swe, const)
        prev_t, prev = lo_jd, _sign(_lon(swe, lo_jd, body))
        t = lo_jd
        while t < hi_jd:
            t += 12 * HOUR / DAY
            sign = _sign(_lon(swe, t, body))
            if sign != prev:                            # 359 -> 0 is an ordinary change
                root = _bisect(lambda j, b=body, p=prev: _sign(_lon(swe, j, b)) == p, prev_t, t)
                out.append((root, "%s входит в знак %s" % (name, SIGNS[sign])))
            prev_t, prev = t, sign
    return out


def compute_sky(now_ms):
    """[(at ms, label RU)]: moon phases and ingresses, to the minute, at > now."""
    swe = personal._swe()
    if swe is None:
        return []
    now = datetime.fromtimestamp(now_ms / 1000, timezone.utc)
    lo = _jd(now - timedelta(days=1))
    hi = _jd(now + timedelta(days=58))
    items = moon_phases(swe, lo, hi) + ingresses(swe, lo, hi)
    return sorted((at, label) for at, label in ((_ms(jd), label) for jd, label in items) if at > now_ms)


def _read(path):
    try:
        with open(path, encoding="utf8") as handle:
            value = json.load(handle)
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def sky_events(state, now_ms, write=True):
    """Cached astronomical events; recomputed about once every two weeks."""
    path = Path(state) / "p4-sky.json"
    cache = _read(path)
    events = cache.get("events")
    at = cache.get("at")
    if (isinstance(events, list) and isinstance(at, int) and not isinstance(at, bool)
            and now_ms - (CACHE_AHEAD - MIN_AHEAD) <= at <= now_ms
            and (cache.get("to") or 0) >= now_ms + MIN_AHEAD):
        rows = [(e.get("at"), e.get("label")) for e in events if isinstance(e, dict)]
        return sorted((a, l) for a, l in rows if isinstance(a, int) and isinstance(l, str))
    events = compute_sky(now_ms)
    if events and write:
        try:
            fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".p4-sky-", suffix=".tmp")
            with os.fdopen(fd, "w", encoding="utf8") as handle:
                json.dump({"at": now_ms, "to": now_ms + MIN_AHEAD + DAY,
                           "events": [{"at": a, "label": l} for a, l in events]}, handle, ensure_ascii=False)
            os.replace(tmp, path)
        except OSError:
            pass
    return events


# ----------------------------------------------------------------- feedback
def read_events(path, now_ms):
    """Real P4 records of the last 24 h from a p4-events.jsonl, deduplicated by key."""
    rows, seen = [], set()
    try:
        with open(path, encoding="utf8") as handle:
            for line in handle:
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(row, dict):
                    continue
                at, key = row.get("at"), row.get("key")
                if not isinstance(at, int) or isinstance(at, bool) or not now_ms - DAY <= at <= now_ms + MINUTE:
                    continue
                if not isinstance(key, str) or not key or key in seen:
                    continue
                elapsed, wait = row.get("elapsedMs"), row.get("waitMs")
                if not isinstance(elapsed, int) or not isinstance(wait, int) or elapsed < 0 or wait < 0:
                    continue
                seen.add(key)
                rows.append({"at": at, "id": row.get("id"), "topic": row.get("topic"),
                             "ok": row.get("ok") is True, "waitMs": wait, "elapsedMs": elapsed})
    except OSError:
        pass
    return rows


def feedback(rows):
    """Measured pace and its correction: facts only."""
    if not rows:
        return {"n": 0, "actualRate": None, "slow": 1.0, "fail": 0.0, "meanElapsed": None}
    active_min = sum(r["elapsedMs"] + r["waitMs"] for r in rows) / MINUTE
    rate = len(rows) / active_min if active_min > 0 else None
    fail = sum(not r["ok"] for r in rows) / len(rows)
    late = sum(r["elapsedMs"] > 3 * r["waitMs"] + 2 * MINUTE for r in rows) / len(rows)
    slow = (1 - 0.5 * fail) * (1 - 0.3 * late)       # slow down on failures and long readings
    mean = sum(r["elapsedMs"] for r in rows) / len(rows)
    return {"n": len(rows), "actualRate": rate, "slow": _clamp(slow, 0.4, 1.0), "fail": fail,
            "meanElapsed": mean}


# ----------------------------------------------------------------- windows
def _hour_ruler(dt):
    try:
        info = personal.sky(dt)
    except Exception:
        info = None
    return info.get("planet") if isinstance(info, dict) and info.get("ok") else UNKNOWN


def _is_strong(planet, number_, hour_index, near, day_key):
    return near or planet in MONEY_HOURS or (
        number_ >= 1 and (hour_index + 1) % number_ == 0 and personal.seed(day_key, hour_index, "sym") % 2 == 0)


def _window(day_key, hour, number_, strong):
    """16–24 min (25–32 strong) inside one local hour, the start tied to the personal number."""
    low, high = (STRONG_MIN, STRONG_MAX) if strong else (LEN_MIN, LEN_MAX)
    length = low + personal.seed(day_key, hour, number_, "p4len") % (high - low + 1)
    room = 58 - length
    anchor = number_ * 4
    start = anchor + personal.seed(day_key, hour, number_, "p4start") % (room - anchor + 1) if room > anchor else 1
    return _clamp(start, 1, room), _clamp(start, 1, room) + length


def _p3_window(dt, number_, number_next):
    """P3's own window (start ms, end ms) of the local hour of `dt`."""
    mode, until, nxt = personal.plan(dt, number_, number_next)
    if mode != "focus":                       # base rhythm: the window that has not begun yet
        return nxt, personal.ms(dt + timedelta(milliseconds=nxt - personal.ms(dt) + personal.MIN_LEN * MINUTE))
    hour = dt.replace(minute=0, second=0, microsecond=0)      # running window of this local hour
    return personal.ms(hour.replace(minute=personal.window(hour.strftime("%Y-%m-%d"), hour.hour, number_)[0])), until


def intervals(state, now_ms, number_, events):
    """Next 48 h: one window per local hour, absolute epoch ms. The first two hours contain
    P3's original window (8–12 min) inside a longer P4 window over the very same minutes."""
    now = datetime.fromtimestamp(now_ms / 1000, timezone.utc).astimezone(_zone())
    here = now.replace(minute=0, second=0, microsecond=0)
    profile = _read(Path(state) / "profile.json")
    out = []
    for index in range(HORIZON_HOURS):
        hour = here + timedelta(hours=index)
        hour_ms = personal.ms(hour)
        key = hour.strftime("%Y-%m-%d")
        number_next = personal.numerology(profile, hour) if hour.date() != here.date() else number_
        number_h = number_ if index == 0 else number_next
        planet = _hour_ruler(hour + timedelta(minutes=30))
        near = any(isinstance(at, int) and abs(at - (hour_ms + 30 * MINUTE)) <= EVENT_NEAR for at, _ in events)
        strong = _is_strong(planet, number_h, index, near, key)
        start_m, end_m = _window(key, hour, number_h, strong)
        start, end = hour_ms + start_m * MINUTE, hour_ms + end_m * MINUTE
        if index < 2:
            p3_start, p3_end = _p3_window(now if index == 0 else hour, number_, number_next)
            if hour_ms <= p3_start < hour_ms + HOUR and p3_end > now_ms:
                length = end - start
                first = max(hour_ms + MINUTE, min(p3_start, p3_end - length))
                start = min(first, hour_ms + HOUR - length - MINUTE)
                end = start + length
        out.append({"start": start, "end": end, "planet": planet, "strong": strong, "near": near,
                    "boost": 0.0, "day": number_h})
    return out


def envelope(position):
    """Trapezoid 0..1 over the window position 0..1."""
    if position <= 0 or position >= 1:
        return 0.0
    return _clamp(min(position / 0.2, (1 - position) / 0.2), 0.0, 1.0)


def _peak(window, fb, coherence, cloud_ok):
    """Peak pace multiplier of one window (see the module docstring for the managed meaning).
    Desired completions/min = 60000 / (base pause + mean real reading time) * calendar peak;
    the ratio desired/measured moves the peak only inside x0.85..x1.30."""
    special = window["planet"] in MONEY_HOURS or window["near"]
    base = PEAK_SPECIAL if special else PEAK_ORDINARY
    if window["planet"] in MONEY_HOURS:
        base += 0.15
    if window["near"]:
        base += 0.30
    base += 0.10 * (window["day"] - 1) / 8
    if cloud_ok:
        base += (coherence - 0.5) * 0.40
    # desired completions per minute at this peak, given the mean real reading duration
    target_rate = 60000.0 / (BASE_MS + fb["meanElapsed"]) * base if fb["meanElapsed"] is not None else None
    if target_rate and fb["actualRate"]:
        base *= _clamp(target_rate / fb["actualRate"], 0.85, 1.30)
    base *= fb["slow"]
    return _clamp(round(base, 3), BOOST_MIN, BOOST_MAX), (round(target_rate, 4) if target_rate else None)


# ----------------------------------------------------------------- plan
def build(state, now_ms, cloud, personal_state, write_cache=True):
    """The P4 plan for this minute. `personal_state` is P3's state/personal.json."""
    state = Path(state)
    cloud = cloud if isinstance(cloud, dict) else {}
    personal_state = personal_state if isinstance(personal_state, dict) else {}
    now_ms = int(now_ms) // 1000 * 1000
    now = datetime.fromtimestamp(now_ms / 1000, timezone.utc).astimezone(_zone())
    value = personal_state.get("number")
    if not (isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 9):
        value = personal.numerology(_read(state / "profile.json"), now) or 9
    events = sky_events(state, now_ms, write=write_cache)
    windows = intervals(state, now_ms, value, events)
    fb = feedback(read_events(Path(state) / "p4-events.jsonl", now_ms))
    cloud_at = cloud.get("at")
    cloud_ok = isinstance(cloud_at, (int, float)) and not isinstance(cloud_at, bool) \
        and -MINUTE <= now_ms - cloud_at <= STALE_MS
    coherence = cloud.get("coherence") if cloud_ok and _num(cloud.get("coherence"), 0, 1) else 0.5

    current, position, target = None, 0.0, None
    for window in windows:
        peak, target_rate = _peak(window, fb, coherence, cloud_ok)
        window["boost"] = peak
        if window["start"] - MINUTE <= now_ms < window["end"]:
            current, position, target = window, _clamp(
                (now_ms - window["start"]) / (window["end"] - window["start"]), 0, 1), target_rate
    nxt = min((w["start"] for w in windows if w["start"] > now_ms - MINUTE), default=now_ms + MINUTE)
    fmt = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).astimezone(_zone()).strftime("%H:%M")  # noqa: E731

    if current is None:
        bg = (BOOST_BG[0] + 0.10 * (value - 1) / 8) * (0.85 + 0.30 * coherence)
        boost = _clamp(round(bg, 3), BOOST_MIN, BOOST_BG[1])
        focus, until = False, nxt
        reason = "фоновый ритм; ближайшее окно в %s" % fmt(nxt)
    else:
        peak = current["boost"]
        shape = envelope(position)
        boost = _clamp(round(bg_floor(peak) + (peak - bg_floor(peak)) * shape, 3), BOOST_MIN, BOOST_MAX)
        until, focus = current["end"], shape > 0
        bits = ["окно усиления"]
        if current["planet"] in MONEY_HOURS:
            bits.append("час %s" % current["planet"].lower())
        if current["near"]:
            bits.append("рядом астрономическое событие")
        upcoming = sorted((at, label) for at, label in events if isinstance(at, int) and now_ms <= at <= now_ms + 6 * HOUR)
        for at, label in upcoming[:1]:
            bits.append("скоро %s" % label)
        if fb["n"]:
            bits.append("темп по %d реальным записям" % fb["n"])
        reason = "; ".join(bits)
    return {
        "v": V, "at": now_ms, "until": until, "focus": focus, "boost": boost, "next": nxt, "reason": reason,
        "events": [{"at": at, "label": label} for at, label in events if isinstance(at, int) and at >= now_ms],
        "hours": [{"start": w["start"], "end": w["end"], "boost": w["boost"], "planet": w["planet"]} for w in windows],
        "actualRate": fb["actualRate"], "targetRate": target, "baseMs": BASE_MS,
        "envelope": round(envelope(position), 3),
    }


def bg_floor(peak):
    """Boost at the window edges: the background level, never above the peak."""
    return min(peak, BOOST_BG[1])
