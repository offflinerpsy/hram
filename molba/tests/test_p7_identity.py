import json
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import p7_identity as I  # noqa: E402

import swisseph as swe  # noqa: E402

NOW_MS = 1_797_169_900_000
BIRTH = {"date": "1990-05-15", "time_local": "07:30", "timezone": "Europe/Minsk",
         "place": "Тестовск", "lat": 53.9, "lon": 27.56, "geocode_source": "test"}
SECRETS = ("1990", "05-15", "07:30", "Тестовск", "53.9", "27.56", "birth", "place", "time_local", "facts")


def reference(birth):
    """Independent path (the way src/molba/natal.py compiles the chart): default flags."""
    local = datetime.fromisoformat("%sT%s:00" % (birth["date"], birth["time_local"]))
    utc = local.replace(tzinfo=ZoneInfo(birth["timezone"])).astimezone(timezone.utc)
    jd = swe.julday(utc.year, utc.month, utc.day, utc.hour + utc.minute / 60)
    sun = swe.calc_ut(jd, swe.SUN)[0][0] % 360
    moon = swe.calc_ut(jd, swe.MOON)[0][0] % 360
    _c, ascmc = swe.houses(jd, birth["lat"], birth["lon"], b"P")
    return sun, moon, ascmc[0] % 360


class P7Identity(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.state = self.root / "state"
        self.state.mkdir()
        self.addCleanup(lambda: [p.unlink() for p in self.root.glob("*/*")] and None)

    def people(self, birth=BIRTH, life=None):
        person = {"name": "Алексей", "role": "owner", "birth": birth, "facts": ["secret fact"]}
        if life is not None:
            person["life_path"] = life
        (self.root / "data").mkdir(exist_ok=True)
        (self.root / "data" / "people.json").write_text(json.dumps(
            {"family_name": "secret", "people": {"alex": person, "diana": {"birth": {"date": "1991-01-01"}}}}), encoding="utf-8")

    def compiled(self, sun=None, life=None, offset=0.0, moon=None, asc=None):
        chart = None
        if sun is not None:
            chart = {"Солнце": {"lon": round(sun + offset, 4), "sign": "x"}, "Луна": {"lon": moon},
                     "_asc": {"lon": asc}}
        person = {"life_path": life}
        if chart:
            person["chart"] = chart
        (self.state / "profile.json").write_text(json.dumps({"people": {"alex": person}, "family_number": 3}), encoding="utf-8")

    def test_complete_profile_verified(self):
        self.people()
        sun, moon, asc = reference(BIRTH)
        self.compiled(sun=sun, life=3, moon=moon, asc=asc)
        r = I.summary(self.state, NOW_MS)
        self.assertEqual(list(r), ["name", "city", "verified", "life", "day", "sun", "moon", "rising", "longitude",
                                   "phase", "skySign"])
        self.assertTrue(r["verified"])
        self.assertEqual((r["name"], r["city"]), ("Алексей", "Минск"))
        self.assertEqual(r["life"], 3)                       # 1+9+9+0+0+5+1+5 = 30 -> 3
        self.assertEqual(r["life"], I.life_path("1990-05-15"))
        self.assertEqual(r["longitude"], round(sun, 4))
        self.assertEqual(r["sun"], I.SIGNS[int(sun // 30)])
        self.assertEqual(r["moon"], I.SIGNS[int(moon // 30)])
        self.assertEqual(r["rising"], I.SIGNS[int(asc // 30)])
        here = datetime.fromtimestamp(NOW_MS / 1000, ZoneInfo("Europe/Minsk"))
        self.assertEqual(r["day"], I._numerology()({"people": {"alex": {"life_path": 3}}, "family_number": 3}, here))
        self.assertTrue(0 <= r["phase"] < 360)
        self.assertIn(r["skySign"], I.SIGNS)
        self.assertIsInstance(r["verified"], bool)
        dumped = json.dumps(r, ensure_ascii=False)
        for secret in SECRETS:
            self.assertNotIn(secret, dumped)
        self.assertEqual(I.summary(self.state, NOW_MS // 1000), r)   # seconds and milliseconds agree

    def test_uncompiled_is_not_verified(self):
        self.people()
        self.assertFalse(I.summary(self.state, NOW_MS)["verified"])
        self.compiled(sun=reference(BIRTH)[0],life=3)
        self.assertFalse(I.summary(self.state, NOW_MS)["verified"])

    def test_sky_matches_ephemeris_now(self):
        self.people()
        r = I.summary(self.state, NOW_MS)
        utc = datetime.fromtimestamp(NOW_MS / 1000, timezone.utc)
        jd = swe.julday(utc.year, utc.month, utc.day, utc.hour + utc.minute / 60 + utc.second / 3600)
        moon = swe.calc_ut(jd, swe.MOON, swe.FLG_MOSEPH)[0][0]
        sun = swe.calc_ut(jd, swe.SUN, swe.FLG_MOSEPH)[0][0]
        self.assertEqual(r["skySign"], I.SIGNS[int(moon % 360 // 30)])
        self.assertAlmostEqual(r["phase"], (moon - sun) % 360, places=1)

    def test_tampered_chart_is_not_verified(self):
        self.people()
        sun, _moon, _asc = reference(BIRTH)
        self.compiled(sun=sun, life=5, offset=1.0)          # compiled Sun off by one degree
        r = I.summary(self.state, NOW_MS)
        self.assertFalse(r["verified"])
        self.assertEqual(r["sun"], I.SIGNS[int(sun // 30)])  # own computation is still reported
        self.assertEqual(r["longitude"], round(sun, 4))

    def test_life_path_mismatch(self):
        self.people(life=7)
        self.compiled(sun=reference(BIRTH)[0], life=7)
        r = I.summary(self.state, NOW_MS)
        self.assertFalse(r["verified"])
        self.assertEqual(r["life"], 3)                      # recomputed from the date, not taken on trust

    def test_incomplete_profile_is_not_invented(self):
        partial = dict(BIRTH)
        del partial["time_local"]
        self.people(birth=partial)
        r = I.summary(self.state, NOW_MS)
        self.assertFalse(r["verified"])
        self.assertEqual(r["life"], 3)
        self.assertEqual((r["sun"], r["moon"], r["rising"], r["longitude"]), (I.UNKNOWN, I.UNKNOWN, I.UNKNOWN, 0.0))
        self.assertIn(r["skySign"], I.SIGNS)
        no_date = dict(BIRTH)
        del no_date["date"]
        self.people(birth=no_date)
        r = I.summary(self.state, NOW_MS)
        self.assertFalse(r["verified"])
        self.assertEqual((r["life"], r["sun"], r["longitude"]), (0, I.UNKNOWN, 0.0))
        no_place = dict(BIRTH)
        del no_place["lat"]
        self.people(birth=no_place)
        r = I.summary(self.state, NOW_MS)
        self.assertFalse(r["verified"])
        self.assertEqual(r["rising"], I.UNKNOWN)             # no birth place: no ascendant
        self.assertNotEqual(r["sun"], I.UNKNOWN)

    def test_missing_files(self):
        r = I.summary(self.state, NOW_MS)
        here = datetime.fromtimestamp(NOW_MS / 1000, ZoneInfo("Europe/Minsk"))
        self.assertEqual(r, {"name": "Алексей", "city": "Минск", "verified": False, "life": 0, "day": I._numerology()({}, here),
                             "sun": I.UNKNOWN, "moon": I.UNKNOWN, "rising": I.UNKNOWN, "longitude": 0.0,
                             "phase": r["phase"], "skySign": r["skySign"]})
        self.assertIn(r["skySign"], I.SIGNS)
        self.assertTrue(0 <= r["phase"] < 360)

    def test_historical_time_uses_zoneinfo(self):
        utc = I.birth_utc({"date": "1983-07-01", "time_local": "12:00", "timezone": "Europe/Minsk"})
        self.assertIsNotNone(utc)
        self.assertEqual(utc, datetime(1983, 7, 1, 8, tzinfo=timezone.utc))   # +04:00 summer time of that period
        utc2 = I.birth_utc({"date": "2026-12-13", "time_local": "12:00", "timezone": "Europe/Minsk"})
        self.assertEqual(utc2, datetime(2026, 12, 13, 9, tzinfo=timezone.utc))   # +03:00 today
        self.assertIsNone(I.birth_utc({"date": "2026-12-13", "timezone": "Europe/Minsk"}))
        self.assertEqual(I.life_path("1990-05-15"), 3)
        self.assertEqual(I.life_path(""), 0)


if __name__ == "__main__":
    unittest.main()
