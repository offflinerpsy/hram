"""Натальная математика: реальные эфемериды (Swiss Ephemeris) + нумерология.

Компилирует state/profile.json — самодостаточный файл для воркеров
(движок на Linux работает БЕЗ swisseph, только с профилем).
"""
import json
import math
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import swisseph as swe

ROOT = Path(__file__).resolve().parents[2]

SIGNS = ["Овен", "Телец", "Близнецы", "Рак", "Лев", "Дева",
         "Весы", "Скорпион", "Стрелец", "Козерог", "Водолей", "Рыбы"]

PLANETS = [
    (swe.SUN, "Солнце"), (swe.MOON, "Луна"), (swe.MERCURY, "Меркурий"),
    (swe.VENUS, "Венера"), (swe.MARS, "Марс"), (swe.JUPITER, "Юпитер"),
    (swe.SATURN, "Сатурн"), (swe.URANUS, "Уран"), (swe.NEPTUNE, "Нептун"),
    (swe.PLUTO, "Плутон"), (swe.TRUE_NODE, "Северный узел"),
]

# Тоны планет по Hans Cousto, «The Cosmic Octave» (1982): оклады орбит в Гц
PLANET_TONES = {
    "Солнце": 126.22, "Луна": 210.42, "Меркурий": 141.27, "Венера": 221.23,
    "Марс": 144.72, "Юпитер": 183.58, "Сатурн": 110.0, "Уран": 207.36,
    "Нептун": 211.44, "Плутон": 140.25,
}
CHALDEAN = ["Сатурн", "Юпитер", "Марс", "Солнце", "Венера", "Меркурий", "Луна"]
DAY_RULER = {0: "Луна", 1: "Марс", 2: "Меркурий", 3: "Юпитер",
             4: "Венера", 5: "Сатурн", 6: "Солнце"}  # пн..вс, weekday()


def to_utc(birth: dict) -> datetime:
    local = datetime.fromisoformat(f"{birth['date']}T{birth['time_local']}:00")
    return local.replace(tzinfo=ZoneInfo(birth["timezone"])).astimezone(ZoneInfo("UTC"))


def chart(birth: dict) -> dict:
    utc = to_utc(birth)
    jd = swe.julday(utc.year, utc.month, utc.day, utc.hour + utc.minute / 60)
    out = {}
    for pid, name in PLANETS:
        pos, _ = swe.calc_ut(jd, pid)
        lon_deg = pos[0] % 360
        sign_idx = int(lon_deg // 30)
        out[name] = {
            "lon": round(lon_deg, 4), "sign": SIGNS[sign_idx],
            "deg_in_sign": round(lon_deg % 30, 2),
            "retro": bool(pos[3] < 0), "tone_hz": PLANET_TONES.get(name),
        }
    cusps, ascmc = swe.houses(jd, birth["lat"], birth["lon"], b"P")
    out["_asc"] = {"lon": round(ascmc[0] % 360, 4), "sign": SIGNS[int(ascmc[0] % 360 // 30)],
                   "deg_in_sign": round(ascmc[0] % 30, 2)}
    out["_mc"] = {"lon": round(ascmc[1] % 360, 4), "sign": SIGNS[int(ascmc[1] % 360 // 30)]}
    out["_houses"] = [round(c % 360, 3) for c in cusps]
    return out


def life_path(date_iso: str) -> int:
    digits = [int(c) for c in date_iso.replace("-", "") if c.isdigit()]
    while sum(digits) > 9:
        digits = [int(c) for c in str(sum(digits))]
    return sum(digits)


def moon_phase(now_utc: datetime) -> dict:
    jd = swe.julday(now_utc.year, now_utc.month, now_utc.day,
                    now_utc.hour + now_utc.minute / 60)
    angle, _ = swe.calc_ut(jd, swe.MOON)
    sun, _ = swe.calc_ut(jd, swe.SUN)
    diff = (angle[0] - sun[0]) % 360
    names = ["новолуние", "молодая", "первая четверть", "растущая",
             "полнолуние", "убывающая", "последняя четверть", "тёмная"]
    return {"angle": round(diff, 2), "name": names[int((diff + 22.5) // 45) % 8]}


def planetary_hours(now_utc: datetime, lat: float, lon: float) -> dict:
    """Двенадцать дневных и двенадцать ночных долей от последнего восхода.

    Астрономический расчёт границ отделён от символического соответствия.
    День начинается на восходе. Перед ним ещё продолжается предыдущая ночь.
    """
    utc = now_utc.astimezone(ZoneInfo("UTC")) if now_utc.tzinfo else now_utc
    midnight = swe.julday(utc.year, utc.month, utc.day, 0)
    now = midnight + (utc.hour + utc.minute / 60 + utc.second / 3600) / 24
    position = (lon, lat, 0)

    def next_crossing(start, flag):
        status, result = swe.rise_trans(start, swe.SUN, flag, position)
        return result[0] if status == 0 else None

    unknown = {"current": "—", "day_ruler": "—", "next_money_hour": None, "money_now": False}
    # Search relative to the instant, not UTC midnight (the rise may belong
    # to the previous UTC date). Use longitude for the local solar weekday.
    rise = next_crossing(now - 1.5, swe.CALC_RISE)
    if rise is None or rise > now:
        return unknown
    following = next_crossing(rise + 0.5, swe.CALC_RISE)
    if following is not None and following <= now:
        rise = following
        following = next_crossing(rise + 0.5, swe.CALC_RISE)
    sunset = next_crossing(rise, swe.CALC_SET)
    if following is None or sunset is None or not rise < sunset < following or now >= following:
        return unknown
    offset = math.floor(rise - midnight + lon / 360)
    day_ruler = DAY_RULER[(utc.weekday() + offset) % 7]
    if now < sunset:
        index = int(12 * (now - rise) / (sunset - rise))
    else:
        index = 12 + int(12 * (now - sunset) / (following - sunset))
    ruler_index = CHALDEAN.index(day_ruler) + index
    ruler = CHALDEAN[ruler_index % 7]
    boost = {"Юпитер", "Венера", "Солнце"}
    upcoming = next(CHALDEAN[i % 7] for i in range(ruler_index + 1, ruler_index + 8)
                    if CHALDEAN[i % 7] in boost)
    return {"current": ruler, "day_ruler": day_ruler, "next_money_hour": upcoming,
            "money_now": ruler in boost}


def synastry(a: dict, b: dict) -> list:
    """Аспекты между картами супругов (орб 8°)."""
    result = []
    for pa, va in a.items():
        if pa.startswith("_"):
            continue
        for pb, vb in b.items():
            if pb.startswith("_"):
                continue
            d = abs(va["lon"] - vb["lon"]) % 360
            d = min(d, 360 - d)
            for aspect, ang, orb in [("соединение", 0, 8), ("секстиль", 60, 5),
                                     ("квадрат", 90, 6), ("трин", 120, 7), ("оппозиция", 180, 8)]:
                if abs(d - ang) <= orb:
                    result.append(f"{pa}({a is not None}){va['sign']} — {pb} {vb['sign']}: {aspect}")
                    break
    return result


def build_profile() -> dict:
    people = json.loads((ROOT / "data" / "people.json").read_text())["people"]
    profile = {"generated": datetime.utcnow().isoformat() + "Z", "people": {}}
    for key, p in people.items():
        b = p["birth"]
        entry = {"name": p["name"], "role": p["role"], "birth": b}
        if b.get("date"):
            entry["chart"] = chart(b)
            entry["life_path"] = life_path(b["date"])
            sun = entry["chart"]["Солнце"]
            entry["sun_sign"] = sun["sign"]
            # персональная базовая частота: тон Солнца × гармоника асц. градуса (золотое сечение)
            asc_deg = entry["chart"]["_asc"]["lon"] if "_asc" in entry["chart"] else 0
            detune = 1.0 + ((asc_deg / 360) * 0.01618)  # φ/100 по градусу асцендента
            entry["personal_hz"] = round(PLANET_TONES["Солнце"] * detune, 3)
            ruler = {"Скорпион": "Плутон", "Лев": "Солнце", "Рак": "Луна"}.get(sun["sign"], "Юпитер")
            entry["ruler"] = ruler
            entry["ruler_hz"] = PLANET_TONES.get(ruler)
        else:
            entry["life_path"] = None
            entry["note"] = "дата рождения неизвестна — обновить data/people.json"
        profile["people"][key] = entry

    alex = profile["people"]["alex"]
    diana = profile["people"]["diana"]
    if "chart" in alex and "chart" in diana:
        profile["synastry"] = synastry(alex["chart"], diana["chart"])

    # Совместное «счастливое число семьи»: жизнь-пути ядра
    nums = [p["life_path"] for p in profile["people"].values() if p.get("life_path")]
    profile["family_number"] = (sum(nums) % 9) or 9
    profile["money_hours_note"] = "В часы Юпитера, Венеры и Солнца симуляция удваивает условное число повторов для денежных намерений."
    return profile


def main():
    profile = build_profile()
    out = ROOT / "state"
    out.mkdir(exist_ok=True)
    (out / "profile.json").write_text(json.dumps(profile, ensure_ascii=False, indent=2))
    a = profile["people"]["alex"]
    print(f"Алексей: Солнце {a['sun_sign']} {a['chart']['Солнце']['deg_in_sign']}°, "
          f"Asc {a['chart']['_asc']['sign']} {a['chart']['_asc']['deg_in_sign']}°, "
          f"Луна {a['chart']['Луна']['sign']}, life-path {a['life_path']}, "
          f"личная частота {a['personal_hz']} Гц, управитель {a['ruler']} ({a['ruler_hz']} Гц)")
    d = profile["people"]["diana"]
    if "chart" in d:
        print(f"Диана: Солнце {d['sun_sign']} {d['chart']['Солнце']['deg_in_sign']}°, "
              f"Луна {d['chart']['Луна']['sign']}, life-path {d['life_path']}")
    print(f"Синтрия супругов: {len(profile.get('synastry', []))} аспектов; "
          f"число семьи: {profile['family_number']}")
    print(f"Профиль сохранён: {out / 'profile.json'}")


if __name__ == "__main__":
    main()
