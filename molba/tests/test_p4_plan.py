"""P4 plan tests: tests/test_p4_plan.py — tempfile state only, no network, no project state.

Run: .venv/bin/python -B -m unittest tests.test_p4_plan
"""
import importlib
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
p4 = importlib.import_module("p4_plan")
personal = p4.personal

HOUR, MINUTE, DAY = 3600000, 60000, 86400000
TZ = personal.ZoneInfo(personal.TZ)
HAVE_SWE = personal._swe() is not None
LIVE_AT = personal.ms(datetime(2026, 12, 13, 13, 46, tzinfo=TZ))          # the reported failure time
LIVE_PROFILE = {"family_number": 1, "money_hours_note": "часы Юпитера/Венеры"}


def event_rows(n, now, ok=True, elapsed=40000, wait=24000, dup=False, tag=""):
    rows = [{"key": tag + "k%d" % i, "at": now - i * MINUTE, "id": "s%d" % i, "topic": p4.TOPICS[i % 5],
             "ok": ok, "waitMs": wait, "elapsedMs": elapsed} for i in range(n)]
    return rows + [dict(rows[0])] if dup else rows


class FakeSwe:
    """Linear sky: per-body degrees/day from a longitude fixed at ref_jd (359.6 -> tests the 360 wrap)."""
    FLG_MOSEPH = 4
    SUN, MOON, MERCURY, VENUS, MARS, JUPITER = 0, 1, 2, 3, 4, 5
    NAMES = {0: "SUN", 1: "MOON", 2: "MERCURY", 3: "VENUS", 4: "MARS", 5: "JUPITER"}
    speed = {"SUN": 1.0, "MOON": 13.2, "MERCURY": 1.4, "VENUS": 1.2, "MARS": 0.7, "JUPITER": 0.2}
    offset = {"SUN": 350.0, "MOON": 348.0, "MERCURY": 359.6, "VENUS": 20.0, "MARS": 150.0, "JUPITER": 300.0}
    ref_jd = 2461000.0

    def julday(self, y, m, d, h):
        return 367 * y - 7 * (y + (m + 9) // 12) // 4 + 275 * m // 9 + d + 1721013.5 + h / 24

    def calc_ut(self, jd, body, flags):
        key = self.NAMES[body]
        return (((self.offset[key] + (jd - self.ref_jd) * self.speed[key]) % 360, 0.0, 0.0, 0.0, 0.0, 0.0), 0)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name)
        (self.state / "profile.json").write_text(json.dumps(LIVE_PROFILE), encoding="utf8")
        self._swe = personal._swe
        self.now = datetime.fromtimestamp(LIVE_AT / 1000, TZ)
        self.now_ms = LIVE_AT

    def tearDown(self):
        personal._swe = self._swe
        self.tmp.cleanup()

    def fake(self):
        swe = FakeSwe()
        personal._swe = lambda: swe
        return swe

    def build(self, cloud=None, personal_state=None, at=None, **kw):
        return p4.build(self.state, at or self.now_ms, cloud if cloud is not None else {},
                        personal_state or {"number": 7}, **kw)

    def log(self, rows):
        with open(self.state / "p4-events.jsonl", "a", encoding="utf8") as handle:
            for row in rows:
                handle.write(json.dumps(row) + "\n")

    def local(self, ms):
        return datetime.fromtimestamp(ms / 1000, TZ)


class Sky(Base):
    def test_ingress_crosses_360_without_gap(self):
        swe = self.fake()
        lo, hi = swe.julday(2026, 12, 1, 0), swe.julday(2026, 12, 14, 0)
        FakeSwe.ref_jd = lo
        items = sorted(p4.ingresses(swe, lo, hi))
        labels = [label for _, label in items]
        self.assertIn("Меркурий входит в знак Овен", labels)           # 359.6 -> 0.0
        self.assertIn("Солнце входит в знак Овен", labels)             # 350 -> 360/0, wrap is a plain change
        self.assertTrue(all("Рыбы" not in l for l in labels if l.startswith("Меркурий")))
        self.assertNotIn("Солнце входит в знак Телец", labels[:labels.index("Солнце входит в знак Овен") + 1][:-1])
        self.assertEqual(items, sorted(items))

    def test_moon_labels_cycle_strictly_no_phantom_roots(self):
        swe = self.fake()
        lo, hi = swe.julday(2026, 12, 1, 0), swe.julday(2026, 12, 30, 0)
        FakeSwe.ref_jd = lo
        phases = p4.moon_phases(swe, lo, hi)
        self.assertEqual(len(phases), 4)                      # ~29 days: exactly one lunation
        order = [label for _, label in phases]
        cycle = ["новолуние", "первая четверть", "полнолуние", "последняя четверть"]
        self.assertEqual(order, [cycle[i % 4] for i in range(len(order))])
        jds = [jd for jd, _ in phases]
        self.assertEqual(jds, sorted(jds))
        self.assertTrue(all(b - a > 6 for a, b in zip(jds, jds[1:])))         # one phase per ~7.4 days
        self.assertTrue(all(abs((jd - lo) * 1440 - round((jd - lo) * 1440)) <= 0.51 for jd in jds))   # to the minute

    @unittest.skipUnless(HAVE_SWE, "swisseph not installed")
    def test_real_sky_at_2026_12_13_matches_almanac(self):
        events = p4.compute_sky(LIVE_AT)
        found = {}
        for at, label in events:
            found.setdefault(label, datetime.fromtimestamp(at / 1000, timezone.utc))
        self.assertEqual(found["первая четверть"], datetime(2026, 12, 17, 5, 42, tzinfo=timezone.utc))   # almanac 05:43
        self.assertEqual(found["полнолуние"], datetime(2026, 12, 24, 1, 28, tzinfo=timezone.utc))       # almanac 01:29
        self.assertIn(found["Солнце входит в знак Козерог"], [datetime(2026, 12, 21, 20, 50, tzinfo=timezone.utc),
                                                            datetime(2026, 12, 21, 20, 51, tzinfo=timezone.utc)])
        moons = [label for at, label in events if "луние" in label or "четверть" in label]
        cycle = ["первая четверть", "полнолуние", "последняя четверть", "новолуние"]
        self.assertEqual(moons, [cycle[i % 4] for i in range(len(moons))])
        ats = [at for at, _ in events]
        self.assertEqual(ats, sorted(ats))
        self.assertTrue(all(LIVE_AT < at <= LIVE_AT + 59 * DAY for at in ats))
        self.assertGreaterEqual(len(events), 12)
        # 60-day horizon from the live minute: eight Moon phases, strictly cycling, USNO-checked two
        long_events = p4.compute_sky(LIVE_AT - DAY)
        moons = [label for _, label in sorted(long_events) if label in {x for _, x in p4.MOON_PHASES}]
        self.assertEqual(len(moons), 8)
        cycle = ["новолуние", "первая четверть", "полнолуние", "последняя четверть"]
        self.assertEqual(moons, [cycle[(i + 1) % 4] for i in range(8)])   # Dec 13: first quarter Dec 17, full moon Dec 24


    def test_offline_without_swisseph(self):
        personal._swe = lambda: None
        plan = self.build()
        self.assertEqual(plan["events"], [])
        self.assertEqual(len(plan["hours"]), 48)

    def test_cache_is_written_once_and_reused(self):
        self.fake()
        first = self.build()
        self.assertEqual(sorted(p.name for p in self.state.iterdir()), ["p4-sky.json", "profile.json"])
        personal._swe = lambda: None                         # the next call must come from the cache
        second = self.build()
        self.assertEqual(second["events"], first["events"])
        self.assertEqual(p4.sky_events(self.state, self.now_ms + 1 * DAY, write=False), [(e["at"], e["label"]) for e in first["events"]])
        self.assertEqual(p4.sky_events(self.state, self.now_ms + 44 * DAY, write=False), [])   # horizon passed

    def test_no_state_writing_when_disabled(self):
        plan = self.build(write_cache=False)
        self.assertEqual([p.name for p in self.state.iterdir()], ["profile.json"])
        self.assertGreater(len(plan["events"]), 0)


class Plan(Base):
    def test_contract_shape(self):
        plan = self.build()
        self.assertEqual(sorted(plan), sorted(["v", "at", "until", "focus", "boost", "next", "reason", "events",
                                               "hours", "actualRate", "targetRate", "baseMs", "envelope"]))
        self.assertEqual(plan["v"], 1)
        self.assertEqual(plan["at"], self.now_ms)
        self.assertIsInstance(plan["focus"], bool)
        self.assertIsInstance(plan["reason"], str)
        self.assertNotIn("<", json.dumps(plan, ensure_ascii=False))
        for word in ("гарантир", "обеща", "риск", "обязательн"):
            self.assertNotIn(word, plan["reason"])
        self.assertTrue(1.15 <= plan["boost"] <= 3.0)
        self.assertEqual(plan["baseMs"], 24000)

    def test_hours_are_absolute_ms_for_48_hours(self):
        plan = self.build()
        hours = plan["hours"]
        self.assertEqual(len(hours), 48)
        here = personal.ms(self.now.replace(minute=0, second=0, microsecond=0))
        for index, w in enumerate(hours):
            self.assertIsInstance(w["start"], int)
            self.assertGreater(w["start"], 1_500_000_000_000)                 # epoch ms, not 1..30
            hour_ms = here + index * HOUR
            self.assertTrue(hour_ms <= w["start"] < w["end"] <= hour_ms + HOUR, (index, w))
            self.assertTrue(w["end"] - w["start"] >= 16 * MINUTE)
            self.assertIn(w["planet"], personal.CHALDEAN + (p4.UNKNOWN,))
            self.assertTrue(1.15 <= w["boost"] <= 3.0)
        self.assertEqual(hours[-1]["end"] - self.now_ms <= 48 * HOUR, True)
        self.assertGreaterEqual(hours[-1]["end" - 0] if False else hours[-1]["end"], self.now_ms + 46 * HOUR)
        for key in ("until", "next"):
            self.assertGreaterEqual(plan[key], self.now_ms)
            self.assertLessEqual(plan[key], self.now_ms + 48 * HOUR)

    def test_one_window_per_hour_and_lengths(self):
        plan = self.build()
        starts = [w["start"] // HOUR for w in plan["hours"]]
        self.assertEqual(len(set(starts)), 48)
        for w in plan["hours"]:
            length = (w["end"] - w["start"]) / MINUTE
            self.assertTrue(16 <= length <= 32, length)

    def test_first_hours_agree_with_p3(self):
        plan = self.build()
        number = 7
        for index in (0, 1):
            hour = self.now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=index)
            p3_start, p3_end = p4._p3_window(self.now if index == 0 else hour, number, number)
            w = plan["hours"][index]
            self.assertLessEqual(w["start"], p3_start, index)
            self.assertGreaterEqual(w["end"], p3_end, index)

    def test_special_hours_peak_above_two(self):
        plan = self.build()
        special = [w for w in plan["hours"] if w["planet"] in personal.MONEY_HOURS]
        self.assertTrue(special)
        self.assertGreater(min(w["boost"] for w in special), 2.0)
        self.assertGreaterEqual(max(w["boost"] for w in special), 2.3)
        self.assertLessEqual(max(w["boost"] for w in plan["hours"]), 3.0)

    def test_envelope_rises_then_falls_and_focus_matches(self):
        w = plan_w = None
        now = self.now.replace(minute=2)
        plan = self.build(at=personal.ms(now))
        w = plan["hours"][0]
        self.assertGreaterEqual(w["start"], personal.ms(now))
        profile = []
        for step in range(w["start"] + MINUTE, w["end"], MINUTE):
            p = self.build(at=step)
            profile.append((p["focus"], p["boost"]))
        self.assertTrue(all(f for f, _ in profile))
        boosts = [b for _, b in profile]
        self.assertLess(boosts[0], max(boosts))                          # ramp-in from the background
        half = len(boosts) // 2
        self.assertEqual(boosts[:half], sorted(boosts[:half]))
        self.assertEqual(boosts[half:], sorted(boosts[half:], reverse=True))
        self.assertGreater(max(boosts), 1.7)
        self.assertLess(boosts[-1], max(boosts))
        self.assertEqual(p4.envelope(0.5), 1.0)

    def test_background_band(self):
        plan = self.build(at=self.now_ms + 50 * MINUTE)
        if not plan["focus"]:
            self.assertTrue(1.15 <= plan["boost"] <= 1.35)
            self.assertIsNone(plan["targetRate"])
            self.assertTrue(plan["reason"].startswith("фоновый"))

    def test_all_45d_events_listed(self):
        plan = self.build()
        cached = p4.sky_events(self.state, self.now_ms, write=False)
        self.assertEqual([(e["at"], e["label"]) for e in plan["events"]], cached)
        self.assertGreater(len(plan["events"]), 5)
        self.assertTrue(all(e["at"] >= self.now_ms for e in plan["events"]))
        self.assertNotIn("intervals", plan)

    def test_cloud_stale_or_malformed_is_neutral(self):
        none = self.build()
        self.assertEqual(self.build(cloud={"at": self.now_ms - 181000, "coherence": 1.0}), none)
        self.assertEqual(self.build(cloud={"at": "x", "coherence": 0.9}), none)
        self.assertEqual(self.build(cloud=None), none)
        high = self.build(cloud={"at": self.now_ms - 1000, "coherence": 1.0, "best": 1,
                                 "counts": [1, 2, 3, 4, 5]})
        self.assertGreater(max(w["boost"] for w in high["hours"]), max(w["boost"] for w in none["hours"]))
        self.assertEqual(len(high["hours"]), 48)


class Feedback(Base):
    def test_dedup_failures_and_long_readings_slow_down(self):
        self.log(event_rows(20, self.now_ms, dup=True))
        clean = p4.feedback(p4.read_events(self.state / "p4-events.jsonl", self.now_ms))
        self.assertEqual(clean["n"], 20)
        self.assertEqual(clean["slow"], 1.0)
        self.log(event_rows(20, self.now_ms - HOUR, ok=False, tag="b"))
        bad = p4.feedback(p4.read_events(self.state / "p4-events.jsonl", self.now_ms))
        self.assertLess(bad["slow"], clean["slow"])
        self.assertGreater(bad["fail"], 0.4)
        self.assertEqual(p4.feedback(event_rows(20, self.now_ms, elapsed=240000))["slow"], 0.7)

    def test_old_and_malformed_records_ignored(self):
        self.log([{"key": "old", "at": self.now_ms - 2 * DAY, "id": "x", "topic": "windfall", "ok": True,
                   "waitMs": 24000, "elapsedMs": 40000}, {"key": "neg", "at": self.now_ms, "elapsedMs": -1}])
        with open(self.state / "p4-events.jsonl", "a", encoding="utf8") as handle:
            handle.write("not json\n")
        self.assertEqual(p4.read_events(self.state / "p4-events.jsonl", self.now_ms), [])

    def test_no_learning_without_records_and_cap_with_fast_reader(self):
        self.assertIsNone(self.build()["actualRate"])
        self.log(event_rows(40, self.now_ms, elapsed=1000, wait=1000))
        plan = self.build()
        self.assertIsNotNone(plan["actualRate"])
        self.assertTrue(all(w["boost"] <= 3.0 for w in plan["hours"]))
        self.assertLessEqual(plan["boost"], 3.0)

    def test_slow_reader_gets_more_pace_up_to_limit(self):
        self.log(event_rows(40, self.now_ms, elapsed=30000, wait=20000))
        slow_plan = self.build()
        (self.state / "p4-events.jsonl").unlink()                                   # a different reader
        self.log(event_rows(40, self.now_ms, elapsed=8000, wait=6000, tag="f"))      # already faster than planned
        fast_plan = self.build()
        median = lambda plan: sorted(w["boost"] for w in plan["hours"])[24]
        self.assertGreater(median(slow_plan), median(fast_plan) + 0.2)       # slower reader -> more pace
        self.assertTrue(all(w["boost"] <= 3.0 for w in slow_plan["hours"]))
        self.assertLess(slow_plan["actualRate"], fast_plan["actualRate"])
        self.assertTrue(all(w["boost"] <= 3.0 for w in fast_plan["hours"]))


class Live(Base):
    """Live-shaped fixture at the reported minute: real swisseph, real profile shape, nothing written."""

    def test_live_2026_12_13_13_46(self):
        personal_state = {"number": personal.numerology(LIVE_PROFILE, self.now), "mode": "base"}
        cloud = {"v": 1, "at": self.now_ms - 20000, "coherence": 0.72, "best": 1, "counts": [3, 1, 0, 2, 0],
                 "ticks": 12, "aiCalls": 4, "aiOk": 4, "size": 5}
        self.log(event_rows(12, self.now_ms, elapsed=21000, wait=18000))
        plan = self.build(cloud=cloud, personal_state=personal_state, write_cache=False)
        self.assertEqual([p.name for p in self.state.iterdir()], ["p4-events.jsonl", "profile.json"])
        self.assertEqual(len(plan["hours"]), 48)
        self.assertTrue(all(w["start"] > 1_500_000_000_000 for w in plan["hours"]))
        self.assertTrue(plan["focus"] is False or plan["boost"] >= 1.15)
        special = [w for w in plan["hours"] if w["planet"] in personal.MONEY_HOURS]
        self.assertTrue(special and min(w["boost"] for w in special) > 2.0)
        self.assertTrue(any("полнолуние" == e["label"] for e in plan["events"]))
        for e in plan["events"]:
            self.assertIsInstance(e["at"], int)
        self.assertIsNotNone(plan["actualRate"])
        self.assertEqual(round(plan["actualRate"], 3), round(12 / (12 * 39 / 60), 3))
        self.assertTrue(1.15 <= plan["boost"] <= 3.0)
        self.assertGreaterEqual(plan["next"], self.now_ms)
        with open(self.state / "p4-events.jsonl", encoding="utf8") as handle:
            self.assertEqual(sum(1 for _ in handle), 12)                   # the journal is never touched


if __name__ == "__main__":
    unittest.main()
