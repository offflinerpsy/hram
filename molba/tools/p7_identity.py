"""P-7 · Independent check of the owner's local profile (people.alex) and its use.

``summary(state: Path, now: int) -> dict`` returns only::

    {name:'Алексей', city:'Минск', verified:bool, life:int, day:int, sun:str, moon:str,
     rising:str, longitude:float, phase:float, skySign:str}

Sources (read-only): ``data/people.json`` next to the state directory (people.alex:
date, local time, timezone, birth place coordinates), ``state/profile.json`` (the
compiled chart and life path, when present) and the acting ``personal.numerology``
of this folder. Swiss Ephemeris is used in Moseph mode (no files, no network).

Nothing personal leaves the function: no dates, coordinates, addresses or birth
time, only zodiac signs, the natal Sun longitude, two numerological numbers and
the current Moon. A missing or inconsistent profile is reported as ``verified``
False and is never invented. The computations are symbolic and make no claim of
any outer influence. Working calculations elsewhere are not modified.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import swisseph as swe

SIGNS = ("Овен", "Телец", "Близнецы", "Рак", "Лев", "Дева", "Весы", "Скорпион", "Стрелец", "Козерог",
         "Водолей", "Рыбы")
UNKNOWN = "—"
TOL_DEG = 0.05            # recomputed vs compiled chart: Moseph against the compiled flags
MINSK = "Europe/Minsk"
FLAGS = swe.FLG_MOSEPH | swe.FLG_SPEED


def _read_json(path: Path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _reduce(n: int) -> int:
    while n > 9:
        n = sum(int(c) for c in str(n))
    return n


def life_path(date_iso: str) -> int:
    """Same rule as src/molba/natal.py: digits of the date reduced to one digit."""
    digits = [int(c) for c in date_iso.replace("-", "") if c.isdigit()]
    return _reduce(sum(digits)) if digits else 0


def _now_ms(now: int) -> int:
    now = int(now)
    return now if now > 10 ** 11 else now * 1000


def _jd(dt: datetime) -> float:
    return swe.julday(dt.year, dt.month, dt.day, dt.hour + dt.minute / 60 + dt.second / 3600)


def _sign(lon: float) -> str:
    return SIGNS[int(lon % 360 // 30)]


def birth_utc(birth: dict):
    """Historical local time -> UTC through ZoneInfo; None when the data is incomplete."""
    try:
        date, time_local, tz = birth["date"], birth["time_local"], birth["timezone"]
        if not isinstance(date, str) or not isinstance(time_local, str) or not isinstance(tz, str):
            return None
        local = datetime.fromisoformat("%sT%s:00" % (date, time_local[:5]))
        return local.replace(tzinfo=ZoneInfo(tz)).astimezone(timezone.utc)
    except Exception:  # incomplete or malformed birth data is not an error here
        return None


def natal(birth: dict) -> dict:
    """Sun, Moon and ASC at birth from the birth place (Moseph)."""
    utc = birth_utc(birth)
    if utc is None:
        return {}
    lat, lon = birth.get("lat"), birth.get("lon")
    if not isinstance(lat, (int, float)) or isinstance(lat, bool) or not isinstance(lon, (int, float)) \
            or isinstance(lon, bool) or not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
        return {"utc": utc, "sun": swe.calc_ut(_jd(utc), swe.SUN, FLAGS)[0][0] % 360,
                "moon": swe.calc_ut(_jd(utc), swe.MOON, FLAGS)[0][0] % 360}
    jd = _jd(utc)
    sun = swe.calc_ut(jd, swe.SUN, FLAGS)[0][0] % 360
    moon = swe.calc_ut(jd, swe.MOON, FLAGS)[0][0] % 360
    _cusps, ascmc = swe.houses(jd, float(lat), float(lon), b"P")
    return {"utc": utc, "sun": sun, "moon": moon, "asc": ascmc[0] % 360}


def sky(now_ms: int) -> dict:
    """Current Moon sign and phase angle 0..360 (Moon minus Sun, Moseph)."""
    utc = datetime.fromtimestamp(now_ms / 1000, timezone.utc)
    jd = _jd(utc)
    moon = swe.calc_ut(jd, swe.MOON, FLAGS)[0][0]
    sun = swe.calc_ut(jd, swe.SUN, FLAGS)[0][0]
    return {"skySign": _sign(moon), "phase": round((moon - sun) % 360, 2)}


def _numerology():
    """The acting ``numerology`` of tools/personal.py, imported without side effects."""
    import importlib.util
    import sys
    path = Path(__file__).resolve().parent / "personal.py"
    if not path.exists():
        return None
    spec = importlib.util.spec_from_file_location("_p7_personal_numerology", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod.numerology


def summary(state: Path, now: int) -> dict:
    state = Path(state)
    root = state.parent
    now_ms = _now_ms(now)
    out = {"name": "Алексей", "city": "Минск", "verified": False, "life": 0, "day": 0, "sun": UNKNOWN,
           "moon": UNKNOWN, "rising": UNKNOWN, "longitude": 0.0, "phase": 0.0, "skySign": UNKNOWN}
    people = _read_json(root / "data" / "people.json")
    entries = people.get("people") if isinstance(people, dict) else None
    person = entries.get("alex") if isinstance(entries, dict) else None
    person = person if isinstance(person, dict) else {}
    birth = person.get("birth") if isinstance(person.get("birth"), dict) else {}
    profile = _read_json(state / "profile.json")
    profile = profile if isinstance(profile, dict) else {}
    compiled = profile.get("people", {}).get("alex") if isinstance(profile.get("people"), dict) else {}
    compiled = compiled if isinstance(compiled, dict) else {}

    # --- day number by the acting personal.numerology (today in Minsk)
    here = datetime.fromtimestamp(now_ms / 1000, ZoneInfo(MINSK))
    numerology = _numerology()
    source = profile if profile else (people if isinstance(people, dict) else {})
    if numerology is not None:
        try:
            out["day"] = int(numerology(source, here))
        except Exception:
            out["day"] = 0

    # --- sky now
    out.update(sky(now_ms))

    # --- natal check
    date = birth.get("date") if isinstance(birth.get("date"), str) else ""
    life = life_path(date) if date else 0
    out["life"] = life
    chart = natal(birth)
    problems = []
    if person.get("name")!="Алексей" or compiled.get("name","Алексей")!="Алексей":
        problems.append("owner")
    if not isinstance(compiled.get("life_path"), int) or not isinstance(compiled.get("chart"), dict):
        problems.append("missing reference")
    if not life or "asc" not in chart:
        problems.append("incomplete")          # date, local time, timezone or birth place missing
    stored_life = [v for v in (person.get("life_path"), compiled.get("life_path")) if isinstance(v, int)]
    if life and any(v != life for v in stored_life):
        problems.append("life")
    if "sun" in chart:
        comp = compiled.get("chart") if isinstance(compiled.get("chart"), dict) else {}
        for key, name in (("sun", "Солнце"), ("moon", "Луна"), ("asc", "_asc")):
            ref = comp.get(name) if isinstance(comp.get(name), dict) else None
            if key in chart and isinstance(ref, dict) and isinstance(ref.get("lon"), (int, float)):
                if not abs((float(ref["lon"]) - chart[key]+180)%360-180) <= TOL_DEG:
                    problems.append(key)
            else:
                problems.append("missing reference "+name)
        out["sun"] = _sign(chart["sun"])
        out["moon"] = _sign(chart["moon"])
        out["longitude"] = round(float(chart["sun"]), 4)
        if "asc" in chart:
            out["rising"] = _sign(chart["asc"])
    out["verified"] = not problems
    return out
