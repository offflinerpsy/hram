"""tools/personal.py: fake clock, temp state dirs, no network, no live state."""
import json
import sqlite3
import stat
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo

from tools import personal

ROOT = Path(__file__).resolve().parents[1]
DOB = "1983-04-29"
PROFILE = {"people": {"alex": {"birth": {"date": DOB, "time_local": "07:10"}, "life_path": 9}},
           "family_number": 1}
KEYS = {"v", "at", "mode", "topic", "practiceId", "reason", "calendar", "memory", "sky",
        "cloud", "boost"}
QUIET_SKY = {"moon": "молодая", "planet": "Луна", "ok": True}   # stand-in for the fake clock runs


def at(text, second=0):
    return datetime.fromisoformat(text).replace(tzinfo=ZoneInfo(personal.TZ), second=second)


def write(state, name, value):
    (state / name).write_text(json.dumps(value))


class Case(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name)
        # Exercise scheduling against explicit synthetic practices in a clean
        # checkout. Original source/corpus checks remain in test_practices.py.
        self.corpus = {"spells": [
            dict(id=f"demo-{i}-{j}", intentions=[topic], text=f"Пример {i} {j}")
            for i, topic in enumerate(personal.TOPICS) for j in range(7)]}
        fixture_root = self.state / "fixture"
        spells = fixture_root / "data/spells"
        spells.mkdir(parents=True)
        write(spells, "prosperity.json", self.corpus)
        self.enterContext(mock.patch.object(personal, "ROOT", fixture_root))
        self.now = at("2026-12-13T13:07:11")

    def tearDown(self):
        self.tmp.cleanup()

    def build(self, now=None, state=None, corpus=None):
        return personal.build(state or self.state, now or self.now, corpus or self.corpus, PROFILE)

    def sources(self, now=None, kp=4, slot=2, sky_age=1000, cloud_age=2000, status=None):
        """Documents exactly as tools/personal_sources.py writes them."""
        now = now or self.now
        stamp = personal.ms(now)
        write(self.state, "sky-source.json", {"v": 1, "checked": stamp, "status": status or "live",
                                              "kp": kp, "at": stamp - sky_age})
        write(self.state, "cloud-source.json", {"v": 1, "checked": stamp, "status": status or "live",
                                                "at": stamp - cloud_age, "ticks": 500, "slot": slot,
                                                "gaps": 0})

    def by_topic(self):
        out = {}
        for spell in self.corpus["spells"]:
            for topic in spell["intentions"]:
                out.setdefault(topic, set()).add(spell["id"])
        return out

    def rows(self, sql):
        db = sqlite3.connect(str(self.state / "personal-memory.db"))
        try:
            return db.execute(sql).fetchall()
        finally:
            db.close()


class Schema(Case):
    def test_exact_contract_and_ranges(self):
        self.sources()
        with mock.patch.object(personal, "sky", return_value=QUIET_SKY):
            s = self.build()
        self.assertEqual(set(s), KEYS)
        self.assertEqual((s["v"], s["mode"]), (1, "base"))
        self.assertIn(s["topic"], personal.TOPICS)
        self.assertEqual(s["at"], int(self.now.timestamp() * 1000))
        self.assertIn(s["practiceId"], self.by_topic()[s["topic"]])
        c = s["calendar"]
        self.assertEqual(set(c), {"moon", "planet", "number", "until", "nextFocus"})
        self.assertIn(c["moon"], personal.MOON_NAMES)
        self.assertIn(c["planet"], personal.CHALDEAN)
        self.assertIsInstance(c["number"], int)
        self.assertTrue(1 <= c["number"] <= 9)
        self.assertTrue(personal.ms(self.now) < c["until"] <= c["nextFocus"])
        m = s["memory"]
        self.assertEqual(set(m), {"days", "choices", "unique", "avoided", "style", "score"})
        self.assertEqual((m["days"], m["choices"], m["unique"], m["avoided"]), (1, 1, 1, 0))
        self.assertTrue(0 <= m["score"] <= 1)
        self.assertEqual(s["sky"], {"status": "live", "kp": 4, "at": personal.ms(self.now) - 1000})
        self.assertEqual(s["cloud"], {"status": "live", "at": personal.ms(self.now) - 2000,
                                      "ticks": 500, "slot": 2})
        self.assertEqual(s["boost"], 1)                       # base is exactly 1

    def test_reason_is_short_russian_without_digits(self):
        self.sources()
        for now in (self.now, at("2026-06-21T22:30"), at("2026-12-14T00:30")):
            s = self.build(now)
            self.assertLessEqual(len(s["reason"]), 100)
            self.assertIn(personal.TOPIC_RU[s["topic"]], s["reason"])
            self.assertFalse(any(ch.isdigit() or ch.isascii() and ch.isalpha() for ch in s["reason"]))

    def test_no_private_fields_and_private_atomic_file(self):
        self.sources()
        text = json.dumps(self.build(), ensure_ascii=False)
        for secret in (DOB, "1983", "07:10", "alex", "birth", "life_path", "Алекс"):
            self.assertNotIn(secret, text)
        write(self.state, "profile.json", PROFILE)
        personal.run_once(self.state, self.now)
        path = self.state / "personal.json"
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        self.assertEqual(set(json.loads(path.read_text())), KEYS)
        self.assertFalse([p for p in self.state.iterdir() if p.name.startswith(".personal")])

    def test_real_panel_module_validates_the_output(self):
        self.sources()
        for now in (self.now, at("2026-12-13T13:20:00"), at("2026-06-21T22:30")):
            self.build(now)
            personal.run_once(self.state, now)
            script = ("import fs from 'node:fs';"
                      "import {validate} from './panel/personal.mjs';"
                      "const raw = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));"
                      "const ok = validate(raw, raw.at + 1000);"
                      "console.log(JSON.stringify(ok && {active: ok.active, boost: ok.boost}));")
            out = subprocess.run(["node", "--input-type=module", "-e", script,
                                  str(self.state / "personal.json")],
                                 cwd=str(ROOT), capture_output=True, text=True, timeout=30)
            self.assertEqual(out.returncode, 0, out.stderr)
            active = json.loads(out.stdout)
            self.assertEqual(active["active"], True)
            self.assertEqual(active["boost"], json.loads((self.state / "personal.json").read_text())["boost"])

    def test_numerology_uses_local_profile_only(self):
        day = personal.local(self.now)
        expected = personal.reduce_number(9 + personal.reduce_number(2026) + 3 + 4)
        self.assertEqual(personal.numerology(PROFILE, day), expected)
        for empty in ({}, {"people": {}}, {"people": {"x": {}}}, None):
            n = personal.numerology(empty, day)
            self.assertTrue(1 <= n <= 9)
        self.assertNotIn(DOB, json.dumps(personal.numerology(PROFILE, day)))

    def test_never_borrow_a_symbol_from_another_person(self):
        relative = {"life_path": 2}
        calendar = personal.numerology({}, self.now)
        for value in (None, {}, {"life_path": True}, {"life_path": "3"},
                      {"life_path": 0}, {"life_path": 10}):
            profile = {"people": {"other": relative, "alex": value}, "family_number": 4}
            self.assertIsNone(personal.owner_life_path(profile))
            self.assertEqual(personal.numerology(profile, self.now), calendar)
        self.assertEqual(personal.numerology({"people": {"other": relative}}, self.now), calendar)
        self.assertEqual(personal.owner_life_path(PROFILE), 9)

    def test_calendar_only_window_is_labelled_and_never_boosted(self):
        minute = personal.window("2026-12-13", 13, personal.numerology({}, self.now))[0]
        now = self.now.replace(minute=minute)
        self.sources(now, kp=9, slot=4, sky_age=0, cloud_age=0)
        with mock.patch.object(personal, "sky", return_value=dict(QUIET_SKY, planet="Солнце")):
            neutral = personal.build(self.state, now, self.corpus,
                                     {"people": {"other": {"life_path": 5}}, "family_number": 3})
            self.assertEqual(set(neutral), KEYS)
            self.assertIn("общий календарь", neutral["reason"])
            self.assertEqual((neutral["mode"], neutral["boost"]), ("focus", 1.0))
            # Personal 9 and the calendar can reduce to the same digit.
            owner = self.build(now)
            self.assertIn("число ", owner["reason"])
            self.assertGreater(owner["boost"], 1)


class Ephemeris(Case):
    def test_real_planetary_hours_including_before_sunrise(self):
        night = personal.sky(at("2026-12-13T04:00"))    # Minsk, long before the December sunrise
        day = personal.sky(at("2026-12-13T13:00"))
        first = personal.sky(at("2026-12-13T09:30"))
        self.assertTrue(night["ok"] and day["ok"])
        self.assertEqual(night["planet"], "Луна")       # Saturday's planetary day still runs
        self.assertEqual(day["planet"], "Юпитер")       # Sunday from sunrise
        self.assertEqual(personal.sky(at("2026-12-13T09:00"))["planet"], "Марс")
        self.assertEqual(first["planet"], "Солнце")     # first hour after sunrise
        self.assertEqual(personal.sky(at("2026-06-21T22:30"))["moon"], "первая четверть")
        self.assertEqual(personal.sky(at("2026-12-13T13:00"))["moon"], "молодая")

    def test_degrades_without_swisseph(self):
        with mock.patch.object(personal, "_swe", return_value=None):
            s = self.build()
            self.assertEqual((s["calendar"]["moon"], s["calendar"]["planet"]), ("—", "—"))
            self.assertTrue(s["reason"].startswith("час —"))


class Windows(Case):
    def test_one_window_of_8_to_12_minutes_every_hour(self):
        for number in range(1, 10):
            for day in ("2026-12-13", "2026-02-28", "2027-07-01"):
                for hour in range(24):
                    start, end = personal.window(day, hour, number)
                    self.assertTrue(3 <= start and end <= 57)
                    self.assertTrue(8 <= end - start <= 12)

    def test_mode_and_next_focus_follow_the_plan(self):
        number = personal.numerology(PROFILE, personal.local(self.now))
        start, end = personal.window("2026-12-13", 13, number)
        inside = self.build(at("2026-12-13T13:%02d:00" % start))
        self.assertEqual(inside["mode"], "focus")
        self.assertEqual(inside["calendar"]["until"], personal.ms(at("2026-12-13T13:%02d" % end)))
        next_start = personal.window("2026-12-13", 14, number)[0]
        self.assertEqual(inside["calendar"]["nextFocus"], personal.ms(at("2026-12-13T14:%02d" % next_start)))
        after = self.build(at("2026-12-13T13:%02d:00" % end))
        self.assertEqual(after["mode"], "base")
        self.assertEqual(after["calendar"]["until"], after["calendar"]["nextFocus"])
        self.assertEqual(after["calendar"]["until"], personal.ms(at("2026-12-13T14:%02d" % next_start)))
        before = self.build(at("2026-12-13T12:58:00"))
        self.assertEqual(before["mode"], "base")
        self.assertEqual(before["calendar"]["nextFocus"], personal.ms(at("2026-12-13T13:%02d" % start)))
        # Around midnight the next date brings its own number into the plan.
        tomorrow = personal.numerology(PROFILE, personal.local(self.now) + timedelta(days=1))
        late = self.build(at("2026-12-13T23:59:00"))
        self.assertEqual(late["calendar"]["nextFocus"], personal.ms(
            at("2026-12-14T00:%02d" % personal.window("2026-12-14", 0, tomorrow)[0])))
        self.assertEqual(late["calendar"]["until"], late["calendar"]["nextFocus"])
        s23, e23 = personal.window("2026-12-13", 23, number)
        night_start = at("2026-12-13T23:%02d:00" % s23)
        late_focus = self.build(night_start)
        self.assertEqual(late_focus["mode"], "focus")
        self.assertEqual(late_focus["calendar"]["until"], personal.ms(at("2026-12-13T23:%02d" % e23)))
        self.assertEqual(late_focus["calendar"]["nextFocus"], personal.ms(
            at("2026-12-14T00:%02d" % personal.window("2026-12-14", 0, tomorrow)[0])))

    def test_windows_vary_by_day_and_number(self):
        self.assertGreater(len({personal.window("2026-12-%02d" % d, 9, 8) for d in range(1, 15)}), 2)
        self.assertGreater(len({personal.window("2026-12-13", 9, n) for n in range(1, 10)}), 2)


class Sources(Case):
    def test_fresh_cached_and_offline_boundaries(self):
        self.assertEqual(personal.fresh_at({"at": 1000}, 1000, 10), 1000)
        self.assertEqual(personal.fresh_at({"at": 1000}, 1011, 10), None)
        self.assertEqual(personal.fresh_at({"at": 1059}, 1000, 10), 1059)     # slightly future
        self.assertEqual(personal.fresh_at({"at": 1000 + personal.HOUR}, 1000, 10), None)
        self.assertEqual(personal.fresh_at({"at": "x"}, 1000, 10), None)
        self.assertEqual(personal.fresh_at({}, 1000, 10), None)

    def test_status_matches_personal_sources_documents(self):
        hour, minute = personal.HOUR, personal.MINUTE
        now = self.now
        self.sources(now, sky_age=0)
        self.assertEqual(self.build()["sky"], {"status": "live", "kp": 4, "at": personal.ms(now)})
        self.assertEqual(personal.SKY_FRESH, 6 * personal.HOUR)
        self.sources(now, sky_age=3 * personal.HOUR + 60000)
        self.assertEqual(self.build()["sky"]["status"], "live")   # interval start, 3 h old
        self.sources(now, sky_age=personal.SKY_FRESH)
        self.assertEqual(self.build()["sky"]["status"], "live")
        self.sources(now, sky_age=personal.SKY_FRESH + 60000)
        s = self.build()
        self.assertEqual((s["sky"]["status"], s["sky"]["kp"]), ("cached", 4))   # shown, no boost
        self.sources(now, sky_age=personal.SKY_CACHE + 60000)
        self.assertEqual(self.build()["sky"], {"status": "offline", "kp": None, "at": 0})
        write(self.state, "sky-source.json", {"v": 1, "checked": 1, "status": "offline", "kp": None, "at": 0})
        self.assertEqual(self.build()["sky"], {"status": "offline", "kp": None, "at": 0})
        self.sources(now)
        self.assertEqual(self.build()["cloud"], {"status": "live", "at": personal.ms(now) - 2000,
                                                 "ticks": 500, "slot": 2})
        self.sources(now, cloud_age=personal.CLOUD_FRESH)
        self.assertEqual(self.build()["cloud"]["status"], "live")
        self.sources(now, cloud_age=personal.CLOUD_FRESH + 60000)
        s = self.build()
        self.assertEqual((s["cloud"]["status"], s["cloud"]["slot"]), ("cached", 0))
        write(self.state, "cloud-source.json", {"v": 1, "checked": 1, "status": "offline"})
        self.assertEqual(self.build()["cloud"], {"status": "offline", "at": 0, "ticks": 0, "slot": 0})
        self.assertEqual(s["boost"], 1)

    def test_boost_rules(self):
        number = personal.numerology(PROFILE, personal.local(self.now))
        now = at("2026-12-13T13:%02d:00" % personal.window("2026-12-13", 13, number)[0])
        quiet_hour = dict(QUIET_SKY, planet="Луна")
        with mock.patch.object(personal, "sky", return_value=quiet_hour):
            offline = self.build(now)                      # no sources at all
            self.assertEqual((offline["mode"], offline["boost"]), ("focus", 1.12))
            self.sources(now, kp=0, slot=0, sky_age=0, cloud_age=0)
            self.assertEqual((self.build(now)["sky"]["kp"], self.build(now)["boost"]), (0, 1.18))
            self.sources(now, kp=9, slot=4, sky_age=0, cloud_age=0)
            self.assertEqual((self.build(now)["boost"], self.build(now)["cloud"]["slot"]), (1.30, 4))
            self.sources(now, kp=9, slot=4, sky_age=5 * personal.HOUR, cloud_age=0)
            self.assertEqual(self.build(now)["boost"], 1.30)   # 5 h old 3 h reading is still live
            self.sources(now, kp=9, slot=4, sky_age=0, cloud_age=personal.CLOUD_FRESH + 60000)
            self.assertEqual(self.build(now)["boost"], 1.24)
            self.sources(now, kp=9, slot=4, sky_age=0, cloud_age=0, status="cached")
            honoured = self.build(now)
            self.assertEqual((honoured["sky"]["status"], honoured["sky"]["kp"], honoured["boost"],
                              honoured["cloud"]["status"]), ("cached", 9.0, 1.12, "cached"))
        self.assertEqual(self.build()["boost"], 1)         # outside the window: base

    def test_money_hour_adds_a_small_symbolic_bonus_inside_focus_only(self):
        number = personal.numerology(PROFILE, personal.local(self.now))
        now = at("2026-12-13T13:%02d:00" % personal.window("2026-12-13", 13, number)[0])
        boosts = {}
        for planet in ("Юпитер", "Венера", "Солнце", "Луна", "Марс", "Меркурий", "Сатурн"):
            with mock.patch.object(personal, "sky", return_value=dict(QUIET_SKY, planet=planet)):
                boosts[planet] = self.build(now)["boost"]
                self.assertIn(planet, self.build(now)["reason"])     # named, never claimed
        self.assertEqual({p: boosts[p] for p in personal.MONEY_HOURS},
                         {p: 1.18 for p in personal.MONEY_HOURS})
        self.assertEqual({boosts[p] for p in personal.CHALDEAN if p not in personal.MONEY_HOURS},
                         {1.12})
        with mock.patch.object(personal, "sky", return_value=dict(QUIET_SKY, planet="Юпитер")):
            self.assertEqual(self.build()["boost"], 1)               # base hour stays exactly 1
            self.sources(now, kp=9, slot=4, sky_age=0, cloud_age=0)
            loud = self.build(now)
            self.assertEqual(loud["boost"], 1.30)                    # capped with the bonus too
            self.sources(now, kp=3, slot=0, sky_age=0, cloud_age=0)
            self.assertEqual(self.build(now)["boost"], round(1.12 + 0.04 + 0.06 + 0.06, 2))
        self.assertEqual(personal.FOCUS_HOUR, 0.06)

    def test_kp_zero_is_a_reading_and_only_live_signals_steer(self):
        self.sources(kp=0)
        self.assertEqual(self.build()["sky"]["kp"], 0)
        self.sources(kp=0, sky_age=personal.SKY_FRESH + 60000)
        stale = self.build()
        self.assertEqual((stale["sky"]["status"], stale["sky"]["kp"]), ("cached", 0))


class Memory(Case):
    def test_idempotent_inside_one_minute_and_no_invented_history(self):
        first = self.build()
        second = self.build(at("2026-12-13T13:07:59"))
        for key in ("mode", "topic", "practiceId", "calendar", "memory", "boost"):
            self.assertEqual(first[key], second[key])
        self.assertEqual(self.rows("SELECT COUNT(*) FROM choices")[0][0], 1)
        self.assertEqual(self.rows("SELECT COUNT(*) FROM variants")[0][0], 1)
        fresh = self.state / "empty"
        fresh.mkdir()
        self.assertEqual(self.build(state=fresh)["memory"]["choices"], 1)

    def test_never_the_same_practice_twice_in_a_row_while_alternatives_exist(self):
        with mock.patch.object(personal, "sky", return_value=QUIET_SKY):
            previous = None
            for step in range(24 * 60):
                s = self.build(at("2026-12-13T00:03") + timedelta(minutes=step))
                if previous and self.by_topic()[s["topic"]] - {previous}:
                    self.assertNotEqual(s["practiceId"], previous)
                previous = s["practiceId"]
            self.assertEqual(self.rows("SELECT COUNT(*) FROM choices")[0][0], 1440)
        # A theme with a single practice is allowed to repeat: nothing else is available.
        tiny = {"spells": [dict(self.corpus["spells"][0])]}
        only = tiny["spells"][0]["id"]
        single = self.state / "single"
        single.mkdir()
        self.assertEqual(self.build(state=single, corpus=tiny)["practiceId"], only)
        self.assertEqual(self.build(at("2026-12-13T13:08"), state=single, corpus=tiny)["practiceId"], only)

    def test_novelty_is_the_capped_elapsed_share_of_a_day_from_the_newest_occurrence(self):
        with mock.patch.object(personal, "sky", return_value=QUIET_SKY):
            picks = [self.build(at("2026-12-13T12:%02d" % m))["practiceId"] for m in (0, 30)]
            memory = personal.Memory(self.state / "personal-memory.db", personal.ms(self.now))
            ctx = dict(state=self.state, now=personal.ms(self.now), number=8, day="2026-12-13",
                       hour=13, index=personal.TOPICS.index("reserve"), slot=None, coverage=None,
                       signal=0.0)
            topic, practice, variant, repeat, avoided, novelty = personal.choose(memory, self.corpus, ctx)
        self.assertEqual(topic, "reserve")
        rows = self.rows("SELECT practice FROM choices ORDER BY minute")
        self.assertEqual(rows, [(p,) for p in picks])           # the journal holds real choices only
        newest = max(i for i, (p,) in enumerate(rows) if p == practice) if practice in picks else None
        expected = 1.0 if newest is None else min(
            1.0, (personal.ms(self.now) - personal.ms(at("2026-12-13T12:%02d" % (0, 30)[newest]))) / personal.DAY)
        self.assertAlmostEqual(novelty, round(expected, 4), places=4)
        self.assertTrue(0 <= novelty <= 1)

    def test_stale_or_missing_slot_and_counts_are_neutral(self):
        memory = personal.Memory(self.state / "personal-memory.db", personal.ms(self.now))
        ctx = dict(state=self.state, now=personal.ms(self.now), number=8, day="2026-12-13", hour=13,
                   index=0, slot=None, coverage=None, signal=0.0)
        base = personal.choose(memory, self.corpus, ctx)
        write(self.state, "cloud-source.json", {"v": 1, "checked": 1, "status": "live", "at": 1,
                                                "ticks": 500, "slot": 3, "gaps": 0})
        stale = self.build()
        self.assertEqual(stale["cloud"]["slot"], 0)
        self.assertEqual(personal.choose(memory, self.corpus, ctx), base)
        for slot in (0, 1, 2, 3, 4):
            self.sources(slot=slot)
            live = personal.choose(memory, self.corpus, dict(ctx, slot=slot))
            self.assertEqual(live[0], personal.TOPICS[slot])       # index 0 turned by the slot
            self.assertIn(live[1], self.by_topic()[live[0]])



class Coverage(Case):
    def test_repeats_coverage_and_score_over_simulated_days(self):
        seen, topics = [], set()
        with mock.patch.object(personal, "sky", return_value=QUIET_SKY):
            now = at("2026-12-13T00:03")
            for step in range(3 * 24 * 60):
                self.sources(now, kp=step % 10, slot=step % 5)
                if step % 60 == 0:
                    write(self.state, "swarm.json", {"updated_at": personal.ms(now) / 1000,
                                                     "focus": {t: (step * (i + 3)) % 700 for i, t in enumerate(personal.TOPICS)}})
                    write(self.state, "remote.json", {"at": personal.ms(now), "data": {
                        "v": 1, "at": personal.ms(now), "focus": [(step + i * 100) % 900 for i in range(5)]}})
                s = self.build(now)
                seen.append(s["practiceId"])
                topics.add(s["topic"])
                self.assertIn(s["practiceId"], self.by_topic()[s["topic"]])
                self.assertTrue(1 <= s["boost"] <= 1.30)
                now += timedelta(minutes=1)
        m = s["memory"]
        self.assertEqual(self.rows("SELECT COUNT(*) FROM choices")[0][0], 3 * 24 * 60)
        self.assertEqual((m["choices"], m["days"]), (3 * 24 * 60, 4))   # touches four local days
        self.assertEqual(m["unique"], len(set(seen)))
        self.assertGreaterEqual(m["unique"], 24)
        self.assertEqual(topics, set(personal.TOPICS))
        self.assertLessEqual(self.rows("SELECT SUM(repeat) FROM choices")[0][0], 3 * 24 * 60 * 0.4)
        self.assertGreaterEqual(self.rows("SELECT SUM(avoided) FROM choices")[0][0], 1)
        self.assertGreater(m["score"], 0.5)

    def test_journal_key_is_ms_and_keeps_everything_inside_90_days(self):
        base = personal.ms(self.now) // personal.MINUTE * personal.MINUTE
        day = personal.DAY
        kept = [base - 89 * day, base - 45 * day, base - day, base - personal.MINUTE]
        gone = base - 90 * day - personal.MINUTE           # just past the horizon
        stamps = ["2026-09-15", "2026-10-29", "2026-12-12", "2026-12-13"]
        personal.Memory(self.state / "personal-memory.db", personal.ms(self.now))
        db = sqlite3.connect(str(self.state / "personal-memory.db"))
        db.executemany("INSERT INTO choices VALUES (?,?,?,?,?,?,?)", [
            (m, d, "reserve", "prosper-home", 0, 0, 0)
            for m, d in zip(kept + [gone], stamps + ["2026-09-14"])])
        db.commit()
        db.close()

        late = self.build(at("2026-12-13T13:08", second=59))
        self.assertEqual(late["at"] % personal.MINUTE, 59000)              # the clock keeps seconds
        # The just-recorded choice is found by its minute start, with the practice it reported.
        self.assertEqual(self.rows("SELECT minute, practice FROM choices ORDER BY minute DESC LIMIT 1"),
                         [(base + personal.MINUTE, late["practiceId"])])

        s = self.build(at("2026-12-13T13:09"))
        minutes = sorted(r[0] for r in self.rows("SELECT minute FROM choices"))
        self.assertEqual(minutes, kept + [base + personal.MINUTE, base + 2 * personal.MINUTE])
        self.assertEqual([m % personal.MINUTE for m in minutes], [0] * len(minutes))
        self.assertEqual((s["memory"]["choices"], s["memory"]["days"]), (6, 4))   # nothing live lost
        self.assertEqual(self.rows("SELECT COUNT(*) FROM choices WHERE day='2026-09-14'"), [(0,)])
        self.assertLessEqual(s["memory"]["choices"], personal.MAX_ROWS)
        self.assertEqual(personal.MAX_ROWS, personal.KEEP_DAYS * 1440)

    def test_mixed_ninety_day_journey_expires_and_bounds_without_loss(self):
        end = personal.ms(self.now) // personal.MINUTE * personal.MINUTE
        personal.Memory(self.state / "personal-memory.db", end)
        db = sqlite3.connect(str(self.state / "personal-memory.db"))
        # one real choice every 37 minutes for 100 days: 3,892 rows, 10 days of them expired
        stamps = [end - i * 37 * personal.MINUTE for i in range(3900, 0, -1)]
        db.executemany("INSERT INTO choices VALUES (?,?,?,?,?,?,?)", [
            (m, "d", "reserve", "prosper-home", 0, 0, 0) for m in stamps])
        db.commit()
        db.close()
        s = self.build()
        alive = [m for m in stamps if m >= end - personal.KEEP_DAYS * personal.DAY]
        minutes = sorted(r[0] for r in self.rows("SELECT minute FROM choices"))
        self.assertEqual(len(alive), len(stamps) - sum(m < end - personal.KEEP_DAYS * personal.DAY for m in stamps))
        self.assertGreater(len(stamps) - len(alive), 100)                  # some really expired
        self.assertEqual(minutes, alive + [end])                           # none still valid was lost
        self.assertEqual(s["memory"]["choices"], len(alive) + 1)
        self.assertLessEqual(s["memory"]["choices"], personal.MAX_ROWS)

class Cli(Case):
    def test_once_writes_snapshot_and_failure_keeps_the_previous_file(self):
        write(self.state, "profile.json", PROFILE)
        self.assertEqual(personal.main(["--state-dir", str(self.state)]), 0)
        path = self.state / "personal.json"
        good = path.read_bytes()
        self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        with mock.patch.object(personal, "build", side_effect=RuntimeError("boom")):
            self.assertEqual(personal.main(["--state-dir", str(self.state)]), 1)
        self.assertEqual(path.read_bytes(), good)


if __name__ == "__main__":
    unittest.main()
