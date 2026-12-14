import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import p6_memory as M  # noqa: E402

NOW = 1_797_169_900_000            # 2026-12-13 10:31:40 UTC -> 13:31 Minsk
LAB_SQL = (
    "create table archive(topic text, style text, text text primary key, parts text, score real, at integer)",
    "create table picks(id text primary key, minute integer, topic text, text text, arm text, source text, score real, at integer)",
    "create table events(key text primary key, ok integer)",
    "create table strategy(name text primary key, alpha real, beta real, trials integer, successes integer)",
)


def lab(path: Path, picks, archive=3, strategies=(("frame", 4.0, 2.0), ("cloud", 2.0, 3.0)), with_lead=False):
    con = sqlite3.connect(str(path))
    for sql in LAB_SQL:
        con.execute(sql)
    lead = ", lead text" if with_lead else ""
    if with_lead:
        con.execute("alter table picks add column lead text")
    for pid, at, topic, text, source in picks:
        con.execute("insert into picks(id, minute, topic, text, arm, source, score, at) values(?,?,?,?,?,?,?,?)",
                    (pid, at // 60000, topic, text, "frame", source, 0.5, at))
    for i in range(archive):
        con.execute("insert into archive values('reserve','local',?,NULL,0.5,?)", ("архивная фраза %d" % i, NOW))
    for name, al, be in strategies:
        con.execute("insert into strategy values(?,?,?,0,0)", (name, al, be))
    con.commit()
    con.close()


class P6Memory(unittest.TestCase):
    def setUp(self):
        self.state = Path(tempfile.mkdtemp())
        self.addCleanup(lambda: [p.unlink() for p in self.state.iterdir()])
        self.api = {
            "state": {},
            "swarm": {"updated_at": (NOW - 60_000) / 1000, "workers": 3, "total_cycles": 10 ** 7, "focus": {"reserve": 5}},
            "p4": {"at": NOW - 30_000, "lab": {"at": NOW - 30_000, "picks": []}},
            "p5": {"at": NOW - 20_000, "cloud": {"at": NOW - 10_000, "status": "live"}},
            "personal": {"at": NOW - 90_000, "mode": "topic", "practiceId": "SECRET-PRACTICE", "topic": "SECRET-TOPIC",
                         "memory": {"choices": 4, "avoided": 1}},
        }

    def temple(self, intentions=(("windfall", 10, 100, 1, 5), ("health", 4, 50, 0, 0))):
        con = sqlite3.connect(str(self.state / "molba.db"))
        con.execute("create table events(id integer primary key, ts text, worker text, person text)")
        con.execute("create table swarm_intentions(intention text primary key, detail_events integer, detail_cycles integer,"
                    " omitted_events integer, omitted_cycles integer)")
        for row in intentions:
            con.execute("insert into swarm_intentions values(?,?,?,?,?)", row)
        con.commit()
        con.close()

    def personal_memory(self, rows):
        con = sqlite3.connect(str(self.state / "personal-memory.db"))
        con.execute("create table choices(minute integer primary key, day text, topic text, practice text, variant integer,"
                    " repeat integer, avoided integer)")
        con.execute("create table variants(variant integer primary key, picks integer, novelty real)")
        for i, (minute, variant, avoided) in enumerate(rows):
            con.execute("insert into choices values(?,?,?,?,?,?,?)",
                        (minute, "2026-12-13", "SECRET-TOPIC", "SECRET-PRACTICE-%d" % i, variant, 0, avoided))
        con.commit()
        con.close()

    def events(self, name, rows):
        with open(self.state / name, "w", encoding="utf-8") as fh:
            for r in rows:
                fh.write((r if isinstance(r, str) else json.dumps(r)) + "\n")

    def test_full_contract(self):
        old = NOW - 20 * 86_400_000
        lab(self.state / "p4-lab.db", [
            ("p4-a", NOW - 1000, "windfall", "Я впускаю удачу в свою жизнь с лёгкостью", "local"),
            ("p4-b", NOW - 2000, "reserve", "Я с благодарностью пополняю резерв", "cloud"),
            ("p4-old", old, "reserve", "Я старая фраза вне окна", "local"),
            ("p4-dup", NOW - 3000, "windfall", "Я впускаю удачу в свою жизнь с лёгкостью", "local"),
        ], archive=5)
        lab(self.state / "p5-lab.db", [
            ("p5-a", NOW - 500, "debt_relief", "Я спокойно освобождаюсь от долгов шаг за шагом", "cloud"),
            ("p5-b", NOW - 1500, "business_offer", "Я спокойно выбираю свой путь", "local"),
        ], archive=7, with_lead=True)
        self.temple()
        self.personal_memory([(NOW - 1000, 1, 0), (NOW - 70_000, 2, 1), (NOW - 130_000, 1, 0), (old, 9, 0)])
        self.events("p4-events.jsonl", [
            {"key": "k0", "at": NOW, "id": "p5-b", "topic": "business_offer", "ok": False, "waitMs": 10, "elapsedMs": 0},
            {"key": "k1", "at": NOW, "id": "p4-b", "topic": "reserve", "ok": True, "elapsedMs": 4000, "waitMs": 10},
            {"key": "k2", "at": NOW, "id": "p5-a", "topic": "debt_relief", "ok": True, "elapsedMs": 3000, "waitMs": 10},
            {"key": "k3", "at": NOW, "id": "p4-a", "topic": "windfall", "ok": False, "waitMs": 10, "elapsedMs": 0},
            {"key": "k6", "at": NOW, "id": "p4-a", "ok": "true"},          # not exactly True
            {"key": "k7", "at": NOW, "id": "p4-a", "ok": True, "elapsedMs": 4000, "waitMs": 1},  # success after failure
            {"key": "k1", "at": NOW, "id": "p4-a", "ok": True},            # duplicate key
            {"key": "k4", "at": NOW, "id": "p4-unknown", "ok": True},       # unknown pick
            {"key": "k5", "at": NOW, "id": "p4-dup", "ok": True, "elapsedMs": 4000, "waitMs": 1},
            "not json", {"at": NOW, "id": "p5-b", "ok": True},                # service / broken lines
        ])
        self.events("p4-events-other.jsonl", [{"key": "o1", "at": NOW, "id": "p5-b", "ok": True, "elapsedMs": 5000, "waitMs": 1}])
        r = M.build(self.state, NOW, self.api)
        self.assertEqual(list(r), ["at", "since", "days", "choices", "avoided", "variants", "archive", "events", "cycles",
                                   "themes", "recent", "nodes", "milestones", "strategies", "sync"])
        import datetime as dt
        midnight = int(dt.datetime(2026, 12, 13, 0, 0, tzinfo=M.MINSK).timestamp() * 1000)
        self.assertEqual(r["since"], midnight - 13 * 86_400_000)      # Minsk midnight 13 days ago
        self.assertTrue(r["since"] % 60_000 == 0)
        self.assertEqual([d["day"] for d in r["days"]][0], M.minsk_day(r["since"]))
        self.assertEqual(len(r["days"]), 14)
        self.assertEqual(r["days"][-1], {"day": "2026-12-13", "picks": 5, "cloud": 2, "read": 5})
        self.assertEqual(r["choices"], 3)
        self.assertEqual(r["avoided"], 1)
        self.assertEqual(r["variants"], 2)
        self.assertEqual(r["archive"], 12)
        self.assertEqual(r["events"], 8)        # k0,k1,k2,k3,k5,k6,k7,o1 unique keys; unknown pick and duplicate key excluded
        self.assertEqual(r["cycles"], 155)      # 100+5+50
        self.assertEqual(r["themes"], [{"name": "Везение", "count": 11}, {"name": "Здоровье", "count": 4}])
        self.assertEqual([x["text"] for x in r["recent"]][:3], [
            "Я спокойно освобождаюсь от долгов шаг за шагом",
            "Я впускаю удачу в свою жизнь с лёгкостью",
            "Я спокойно выбираю свой путь"])
        texts = [x["text"] for x in r["recent"]]
        self.assertEqual(len(texts), len(set(texts)))
        self.assertNotIn("Я старая фраза вне окна", texts)
        by_id = {x["text"]: x for x in r["recent"]}
        self.assertEqual(by_id["Я впускаю удачу в свою жизнь с лёгкостью"]["read"], True)   # dup pick p4-dup was read
        self.assertEqual(by_id["Я спокойно выбираю свой путь"]["read"], True)
        self.assertEqual(by_id["Я спокойно освобождаюсь от долгов шаг за шагом"]["source"], "cloud")
        self.assertEqual(by_id["Я спокойно выбираю свой путь"]["theme"], "Свобода выбора")
        for x in r["recent"]:
            self.assertEqual(list(x), ["at", "text", "theme", "source", "read"])
            self.assertIn(x["source"], ("cloud", "local"))
            self.assertIsInstance(x["read"], bool)
        names = {n["name"]: n for n in r["nodes"]}
        self.assertEqual(names["Рой"]["status"], "live")
        self.assertEqual(names["Личный режим"]["status"], "live")   # 90 s old
        self.assertEqual(names["Храм"]["status"], "unknown")
        self.assertEqual(len(r["nodes"]), 5)
        self.assertEqual(r["strategies"], [{"name": "Рамка", "n": 8, "wins": 6}, {"name": "Облако", "n": 6, "wins": 2}])
        self.assertEqual(r["sync"], {"mode": "local", "at": NOW, "cloudAt": NOW - 10_000})
        self.assertEqual(len(r["milestones"]), 6)
        self.assertTrue(all(m["name"].startswith("P-%d" % (i + 1)) for i, m in enumerate(r["milestones"])))
        self.assertTrue(all(m["detail"] == "" for m in r["milestones"]))
        self.assertIn("protection", M.THEMES)
        self.assertIn("synchronicity", M.THEMES)
        self.assertEqual(M.THEMES["protection"], "Защита")
        self.assertEqual(M.THEMES["synchronicity"], "Синхроничность")
        dumped = json.dumps(r, ensure_ascii=False)
        self.assertNotIn("SECRET", dumped)
        self.assertNotIn(str(self.state), dumped)
        self.assertNotIn(".db", dumped)

    def test_recent_cap_and_dedupe(self):
        picks = [("p4-%d" % i, NOW - i * 1000, "reserve", "Я фраза номер %d в ряду" % i, "local") for i in range(120)]
        picks += [("p5-%d" % i, NOW - i * 1000, "reserve", "Я фраза номер %d в ряду" % i, "local") for i in range(120)]
        lab(self.state / "p4-lab.db", picks, archive=0)
        lab(self.state / "p5-lab.db", picks[60:], archive=0)
        r = M.build(self.state, NOW, self.api)
        self.assertEqual(len(r["recent"]), 80)
        self.assertEqual(len({x["text"] for x in r["recent"]}), 80)
        self.assertEqual(r["recent"][0]["text"], "Я фраза номер 0 в ряду")
        self.assertEqual([x["at"] for x in r["recent"]], sorted((x["at"] for x in r["recent"]), reverse=True))
        self.assertEqual(r["archive"], 0)
        self.assertEqual(r["events"], 0)

    def test_sync_local_and_missing_sources(self):
        self.temple()
        r = M.build(self.state, NOW, {})
        self.assertEqual(r["sync"], {"mode": "local", "at": NOW, "cloudAt": 0})
        self.assertEqual(r["choices"], 0)
        self.assertEqual(r["recent"], [])
        self.assertTrue(all(n["status"] == "unknown" for n in r["nodes"]))
        self.assertEqual(r["cycles"], 155)
        # the summary is computed on the Mac: mode is always local
        live = {"p5": {"cloud": {"at": NOW, "status": "live"}}, "personal": {"cloud": {"status": "live"}}}
        self.assertEqual(M.build(self.state, NOW, live)["sync"]["mode"], "local")

    def test_api_fallbacks_and_503(self):
        api = {"p4": {"at": NOW, "lab": {"picks": [{"topic": "reserve", "text": "Я фраза из api", "source": "hybrid"}]}},
               "personal": {"at": NOW, "memory": {"choices": 9, "avoided": 2}},
               "swarm": {"total_cycles": 500, "focus": {"windfall": 2, "health": 1}}}
        r = M.build(self.state, NOW, api)
        self.assertEqual(r["recent"], [{"at": NOW, "text": "Я фраза из api", "theme": "Запас", "source": "local", "read": False}])
        self.assertEqual((r["choices"], r["avoided"], r["cycles"]), (9, 2, 500))
        self.assertEqual(r["themes"], [{"name": "Везение", "count": 2}, {"name": "Здоровье", "count": 1}])
        with self.assertRaises(M.Unavailable):
            M.build(self.state, NOW, {"state": {}, "swarm": None, "p4": [], "p5": "x", "personal": 5})
        with self.assertRaises(M.Unavailable):
            M.build(self.state / "missing", NOW, {})

    def test_personal_memory_boundary_is_minsk_midnight(self):
        # minute column is UTC milliseconds divisible by 60000: the window edge itself counts

        self.temple()
        edge = int(__import__("datetime").datetime(2026, 12, 13, 0, 0, tzinfo=M.MINSK).timestamp() * 1000) - 13 * 86_400_000
        self.personal_memory([(edge, 1, 0), (edge - 60_000, 5, 0), (edge + 60_000, 2, 1)])
        r = M.build(self.state, NOW, self.api)
        self.assertEqual((r["since"], r["choices"], r["avoided"], r["variants"]), (edge, 2, 1, 2))

    def test_minsk_day_boundaries(self):
        self.assertEqual(M.minsk_day(NOW), "2026-12-13")
        import datetime as dt
        midnight = int(dt.datetime(2026, 12, 13, 0, 0, tzinfo=M.MINSK).timestamp() * 1000)
        self.assertEqual(M.minsk_day(midnight), "2026-12-13")
        self.assertEqual(M.minsk_day(midnight - 1), "2026-12-12")
        self.assertEqual(M._ms(1_700_000_000), 1_700_000_000_000)
        self.assertEqual(M._ms(1_700_000_000_000), 1_700_000_000_000)
        self.assertIsNone(M._ms("x"))

    def test_databases_are_not_modified(self):
        lab(self.state / "p4-lab.db", [("p4-a", NOW, "windfall", "Я фраза", "local")])
        self.temple()
        self.personal_memory([(NOW, 1, 0)])
        before = {p.name: p.read_bytes() for p in self.state.iterdir()}
        M.build(self.state, NOW, self.api)
        after = {p.name: p.read_bytes() for p in self.state.iterdir()}
        self.assertEqual(sorted(before), sorted(after))
        for name in before:
            if not name.endswith("-wal"):
                self.assertEqual(before[name], after[name], name)

    def test_events_are_real_only(self):
        lab(self.state / "p4-lab.db", [("p4-a", NOW - 1000, "windfall", "Я первая фраза", "local"),
                                       ("p4-b", NOW - 2000, "windfall", "Я вторая фраза", "local")], archive=0)
        self.temple()
        # api claims reads and events: they must not be counted, only journal verdicts of known picks
        api = dict(self.api, p4={"at": NOW, "lab": {"used": 99, "picks": []}}, swarm={"total_events": 5000})
        self.events("p4-events.jsonl", [{"key": "a", "id": "p4-foreign", "ok": True}, {"key": "b", "id": "p4-a", "ok": True}])
        r = M.build(self.state, NOW, api)
        self.assertEqual(r["events"], 1)
        self.assertEqual(r["days"][-1]["read"], 1)


if __name__ == "__main__":
    unittest.main()
