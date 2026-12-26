"""Scale and compatibility checks using a synthetic corpus and temporary state."""
import asyncio
import json
import os
import stat
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from molba import adaptive, engine, ledger


def old_event(second, worker="legacy-worker", cycles=9):
    return (ledger.utc_timestamp(second), worker, "test", "test",
            "synthetic", "Synthetic", "mood", 126.22, cycles, "—", "—")


class Fixture:
    def __enter__(self):
        self.temp = tempfile.TemporaryDirectory(prefix="test-molba-")
        self.root = Path(self.temp.name)
        self.state = self.root / "state"
        self.state.mkdir()
        self.spells = self.root / "data" / "spells"
        self.spells.mkdir(parents=True)
        self.set_cycles(3)
        self.path = self.state / "molba.db"
        return self

    def __exit__(self, *exc):
        self.temp.cleanup()

    def set_cycles(self, cycles):
        (self.spells / "synthetic.json").write_text(json.dumps({
            "tradition": "synthetic",
            "spells": [{"id": "synthetic", "title": "Synthetic", "cycles": cycles,
                        "text": "Synthetic text", "intentions": ["protection"]}],
        }), encoding="utf-8")

    def seed_legacy(self):
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.executescript(ledger.SCHEMA.split("CREATE TABLE IF NOT EXISTS swarm_ledger")[0])
            conn.execute(ledger.INSERT_EVENT, old_event(time.time() - 4))
            conn.execute(ledger.INSERT_EVENT, old_event(time.time() - 65, "servitor-0000", 21))
            conn.execute(
                "INSERT INTO miracles(ts,category,description,resonance_events_before) "
                "VALUES(?,?,?,?)", (ledger.utc_timestamp(time.time()), "test", "Synthetic", 2)
            )
            return conn.execute("SELECT * FROM events ORDER BY id").fetchall()

    def telemetry(self):
        return json.loads((self.state / "swarm.json").read_text(encoding="utf-8"))

    async def swarm(self, count=None, **kwargs):
        await engine.run_swarm(count, state_dir=self.state, corpus_dir=self.spells, **kwargs)


class LedgerTests(unittest.TestCase):
    def test_keeps_history_and_counts_legacy_tail_once(self):
        with Fixture() as fixture:
            originals = fixture.seed_legacy()
            now = int(time.time())
            with closing(sqlite3.connect(fixture.path)) as old_conn:
                self.assertEqual(engine.total_events(old_conn), 2)
            with closing(engine.db(fixture.path)) as conn:
                self.assertEqual(engine.total_events(conn), 2)
                ledger.reconcile_legacy(conn, now)
                self.assertEqual(ledger.metrics(conn, now), (2, 30, 1))

                counts = {"protection": (8, 72)}
                sample = ledger.Event(*old_event(now)[1:])._replace(intention="protection")
                for second in (now + 0.9, now + 1, now + 10, now + 11):
                    ledger.record_batch(conn, counts, {"servitor-0001"}, sample, second)
                self.assertEqual(engine.total_events(conn), 34)
                self.assertEqual(conn.execute(
                    "SELECT detail_events,detail_cycles,omitted_events,omitted_cycles "
                    "FROM swarm_intentions WHERE intention='protection'"
                ).fetchone(), (2, 18, 30, 270))
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM events").fetchone()[0], 4)
                self.assertEqual(conn.execute("SELECT * FROM events ORDER BY id LIMIT 2").fetchall(),
                                 originals)

                with conn:
                    conn.execute(ledger.INSERT_EVENT, old_event(now + 11, "legacy-second"))
                self.assertEqual(engine.total_events(conn), 35)
                self.assertEqual(ledger.metrics(conn, now + 11), (35, 327, 34))
                self.assertEqual(ledger.intention_counts(conn),
                                 [("protection", 32, 288), ("mood", 3, 39)])
                self.assertEqual(ledger.workers_seen(conn), 4)
                ledger.reconcile_legacy(conn, now + 11)
                ledger.reconcile_legacy(conn, now + 11)
                self.assertEqual(ledger.metrics(conn, now + 11), (35, 327, 34))

    def test_invalid_detail_rolls_back_whole_transaction(self):
        with Fixture() as fixture, closing(engine.db(fixture.path)) as conn:
            second = int(time.time())
            sample = ledger.Event(*old_event(second)[1:])._replace(worker=None)
            with self.assertRaises(sqlite3.IntegrityError):
                ledger.record_batch(conn, {"mood": (1, 9)}, {"synthetic"}, sample, second)
            self.assertEqual(ledger.metrics(conn, second), (0, 0, 0))
            self.assertEqual(ledger.workers_seen(conn), 0)
            self.assertEqual(engine.total_events(conn), 0)

    def test_rejects_invalid_scale_and_never_signals_legacy_pid(self):
        with Fixture() as fixture:
            for invalid in (0, -1, 10_001, 9.5, True, "108"):
                with self.assertRaises(ValueError):
                    engine.scale(invalid, state_dir=fixture.state)
            pidfile = fixture.state / "engine.pid"
            for unsafe in ("0", "-1", "1", "not a PID", "999999999999"):
                pidfile.write_text(unsafe, encoding="utf-8")
                with patch.object(os, "kill") as kill:
                    engine.stop_daemon(state_dir=fixture.state)
                    kill.assert_not_called()
            pidfile.write_text(str(os.getpid()), encoding="utf-8")
            with patch.object(os, "kill") as kill:
                with self.assertRaises(engine.EngineError):
                    engine.stop_daemon(state_dir=fixture.state)
                kill.assert_called_once_with(os.getpid(), 0)


class EngineTests(unittest.IsolatedAsyncioTestCase):
    async def test_actual_load_and_old_status_contract(self):
        for count in (108, 1080):
            with self.subTest(count=count), Fixture() as fixture:
                originals = fixture.seed_legacy()
                wall_start, cpu_start = time.monotonic(), time.process_time()
                started = []
                with patch.object(sqlite3, "connect", wraps=sqlite3.connect) as connect:
                    await fixture.swarm(count, max_seconds=1.5, on_ready=started.append)
                    self.assertEqual(connect.call_count, 1)
                wall, cpu = time.monotonic() - wall_start, time.process_time() - cpu_start
                self.assertEqual(started, [count])
                report = engine.status(state_dir=fixture.state)
                self.assertEqual(report["total_events"], count + 2)
                self.assertEqual(report["active_workers_seen"], count + 1)
                self.assertEqual(report["miracles_logged"], 1)
                self.assertEqual(sum(events for _, events, _ in report["by_intention"]), count + 2)
                self.assertEqual(sum(cycles for _, _, cycles in report["by_intention"]), count * 3 + 30)
                self.assertIn("protection", {intent for intent, _, _ in report["by_intention"]})
                with closing(sqlite3.connect(fixture.path)) as conn:
                    raw = conn.execute("SELECT * FROM events ORDER BY id").fetchall()
                self.assertEqual(len(raw), 3)
                self.assertEqual(raw[:2], originals)
                telemetry = fixture.telemetry()
                self.assertEqual(set(telemetry), {"updated_at", "workers", "total_events",
                                                 "total_cycles", "events_60s", "corpus_size", "running",
                                                 "money_weight", "money_60s", "focus", "learned",
                                                 "learned_uses", "gratitude", "ceiling", "growth", "growth_steps", "interval",
                                                 "running_now", "resting_now", "lag_ms", "load_pct", "free_mib"})
                self.assertEqual(telemetry["gratitude"], {"pairs":count,"cycles":count*3})
                self.assertEqual(report["gratitude"], telemetry["gratitude"])
                self.assertEqual(sum(telemetry["focus"].values()),telemetry["money_60s"])
                # The fixture has no financial texts. Keep reporting the
                # configured 75% only for complete corpora (test_audit_engine).
                self.assertEqual(telemetry["money_weight"], 0)
                self.assertEqual(telemetry["money_60s"], 0)
                self.assertLessEqual(telemetry["money_60s"], telemetry["events_60s"])
                self.assertFalse(telemetry["running"])
                self.assertEqual(telemetry["workers"], 0)
                self.assertEqual((telemetry["running_now"], telemetry["resting_now"]), (0, 0))
                self.assertEqual(telemetry["events_60s"], count + 1)
                self.assertEqual(telemetry["total_events"], count + 2)
                self.assertEqual(telemetry["total_cycles"], 3 * count + 30)
                self.assertEqual(telemetry["corpus_size"], 1)
                self.assertIsInstance(telemetry["updated_at"], (float, int))
                with closing(sqlite3.connect(fixture.path)) as conn:
                    pages = conn.execute("PRAGMA page_count").fetchone()[0]
                    page_bytes = conn.execute("PRAGMA page_size").fetchone()[0]
                print(f"workers={count} wall_s={wall:.3f} cpu_s={cpu:.3f} "
                      f"validated_events={count} rate={count / wall:.1f}/s "
                      f"sample_rows={len(raw) - len(originals)} database_bytes={pages * page_bytes}")

    async def test_live_scale_lease_and_clean_stop(self):
        with Fixture() as fixture, patch.object(engine, "TELEMETRY_SECONDS", 0.1):
            ready = asyncio.Event()
            run = asyncio.create_task(fixture.swarm(108, on_ready=lambda _: ready.set()))
            try:
                await asyncio.wait_for(ready.wait(), 2)
                initial = fixture.telemetry()
                self.assertEqual(initial["workers"], 108)
                self.assertTrue(initial["running"])
                self.assertEqual((initial["running_now"], initial["resting_now"]), (27, 81))
                pidfile = fixture.state / "engine.pid"
                self.assertEqual(int(pidfile.read_text(encoding="utf-8")), os.getpid())

                with self.assertRaisesRegex(engine.EngineError, "уже запущен"):
                    await fixture.swarm(1, max_seconds=1)

                engine.scale(1080, state_dir=fixture.state)
                await self.wait_for_workers(fixture, 1080)
                resized = fixture.telemetry()
                self.assertEqual(resized["running_now"] + resized["resting_now"], 1080)
                self.assertGreater(fixture.telemetry()["updated_at"], initial["updated_at"])
                engine.scale(7, state_dir=fixture.state)
                await self.wait_for_workers(fixture, 7)
                self.assertEqual(int(pidfile.read_text(encoding="utf-8")), os.getpid())
                await asyncio.to_thread(engine.stop_daemon, state_dir=fixture.state)
                await asyncio.wait_for(run, 2)
                self.assertFalse(fixture.telemetry()["running"])
                self.assertFalse(pidfile.exists())
                restarted = []
                await fixture.swarm(max_seconds=0.05, on_ready=restarted.append)
                self.assertEqual(restarted, [7])
            finally:
                if not run.done():
                    run.cancel()
                    with self.assertRaises(asyncio.CancelledError):
                        await run

    async def test_telemetry_current_resources_and_fixed_plan_override(self):
        free_bytes = 8 * 1024 ** 3 + 3 * 1024 ** 2 + 123
        with Fixture() as fixture, patch.object(engine, "TELEMETRY_SECONDS", 0.1), \
                patch.object(adaptive.os, "getloadavg", return_value=(2.4, 0, 0)), \
                patch.object(adaptive.os, "cpu_count", return_value=8), \
                patch.object(engine.shutil, "disk_usage") as disk:
            disk.return_value.free = free_bytes
            engine.scale(108, state_dir=fixture.state)
            engine.grow(600, 30, state_dir=fixture.state)
            growth_file = fixture.state / "growth.json"
            growth_file.write_text(json.dumps({"plan": [108, 600, 30], "number": 240}))
            run = asyncio.create_task(fixture.swarm(max_seconds=1.4))
            try:
                await self.wait_for_workers(fixture, 240)
                snapshot = fixture.telemetry()
                self.assertEqual(snapshot["load_pct"], 30.0)
                self.assertEqual(snapshot["free_mib"], 8195)
                self.assertEqual(snapshot["lag_ms"], 0)
                self.assertEqual(snapshot["running_now"] + snapshot["resting_now"], 240)
                path = fixture.state / "swarm.json"
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
                self.assertLess(path.stat().st_size, 2048)
                self.assertEqual(json.loads(growth_file.read_text())["number"], 240)

                engine.scale(12, state_dir=fixture.state)
                await self.wait_for_workers(fixture, 12)
                fixed = fixture.telemetry()
                self.assertEqual(fixed["growth"], "fixed")
                self.assertEqual(fixed["ceiling"], 12)
                self.assertEqual(fixed["running_now"] + fixed["resting_now"], 12)
                self.assertFalse(growth_file.exists())
                self.assertEqual(json.loads((fixture.state / "swarm-workers.json").read_text()), 12)
            finally:
                await asyncio.wait_for(run, 2)

    async def test_stopping_before_completion_never_counts_pending_events(self):
        with Fixture() as fixture:
            fixture.set_cycles(144)
            await fixture.swarm(1080, max_seconds=0.15)
            self.assertEqual(fixture.telemetry()["total_events"], 0)
            self.assertEqual(fixture.telemetry()["total_cycles"], 0)
            self.assertEqual(engine.status(state_dir=fixture.state)["last"], [])

    async def test_downsizing_cancels_only_removed_workers(self):
        with Fixture() as fixture:
            fixture.set_cycles(144)
            run = asyncio.create_task(fixture.swarm(108, max_seconds=2.5))
            try:
                await self.wait_for_workers(fixture, 108)
                engine.scale(1, state_dir=fixture.state)
                await asyncio.wait_for(run, 3)
                self.assertEqual(fixture.telemetry()["total_events"], 1)
                self.assertEqual(fixture.telemetry()["total_cycles"], 144)
            finally:
                if not run.done():
                    run.cancel()
                    with self.assertRaises(asyncio.CancelledError):
                        await run

    async def test_disk_reserve_prevents_start_and_releases_lease(self):
        with Fixture() as fixture, patch.object(engine.shutil, "disk_usage") as usage:
            usage.return_value.free = 1024
            with self.assertRaisesRegex(engine.EngineError, "64 МиБ"):
                await fixture.swarm(108, max_seconds=0.15)
            self.assertFalse(fixture.telemetry()["running"])
            self.assertEqual(fixture.telemetry()["total_events"], 0)
            self.assertFalse((fixture.state / "engine.pid").exists())

    async def wait_for_workers(self, fixture, desired):
        end = time.monotonic() + 2
        while time.monotonic() < end:
            try:
                if fixture.telemetry()["workers"] == desired:
                    return
            except FileNotFoundError:
                pass
            await asyncio.sleep(0.03)
        self.fail(f"Telemetry never reported {desired} workers")


class CliTests(unittest.TestCase):
    def test_daemon_scale_stop_and_demo_through_cli(self):
        with Fixture() as fixture:
            launcher = """
import sys
from pathlib import Path
import run_engine
from molba import engine, gemma_bridge
engine.ROOT = Path(sys.argv.pop(1))
engine.STATE = engine.ROOT / "state"
engine.DB_PATH = engine.STATE / "molba.db"
engine.PIDFILE = engine.STATE / "engine.pid"
gemma_bridge.ROOT = engine.ROOT
gemma_bridge.OUT = engine.ROOT / "gemma_out"
run_engine.main()
"""

            def cli(*args, expected_exit=0):
                result = subprocess.run(
                    [sys.executable, "-B", "-c", launcher, str(fixture.root), *args],
                    cwd=Path(__file__).resolve().parents[1],
                    capture_output=True, text=True, timeout=5,
                )
                self.assertEqual(result.returncode, expected_exit, result.stderr)
                return result.stdout

            try:
                cli("scale", "--workers", "0", expected_exit=2)
                cli("scale", "--workers", "108")
                self.assertIn("108 воркеров", cli("start", "--daemon"))
                self.assertEqual(fixture.telemetry()["workers"], 108)
                self.assertTrue(fixture.telemetry()["running"])
                cli("start", "--daemon", expected_exit=1)
                pid = (fixture.state / "engine.pid").read_text(encoding="utf-8")
                cli("scale", "--workers", "1080")
                deadline = time.monotonic() + 4
                while time.monotonic() < deadline and fixture.telemetry()["workers"] != 1080:
                    time.sleep(0.05)
                self.assertEqual(fixture.telemetry()["workers"], 1080)
                self.assertEqual((fixture.state / "engine.pid").read_text(encoding="utf-8"), pid)
                self.assertIn("Движок остановлен", cli("stop"))
                self.assertFalse(fixture.telemetry()["running"])
                self.assertFalse((fixture.state / "engine.pid").exists())
                self.assertIn("ОТЧЁТ МАТРИЦЫ", cli("status"))
                self.assertIn("Экспортировано 1", cli("export-gemma"))
                export_file = next((fixture.root / "gemma_out").glob("*.jsonl"))
                exported = json.loads(export_file.read_text(encoding="utf-8"))
                self.assertEqual(exported["completion"], "[Synthetic] Synthetic text")
                state_before = {path.name: path.read_bytes() for path in fixture.state.iterdir()}
                self.assertIn("Событий в пробном прогоне", cli("demo", "--seconds", "0.5"))
                self.assertEqual(
                    {path.name: path.read_bytes() for path in fixture.state.iterdir()}, state_before
                )
                self.assertIn("1080 воркеров", cli("start", "--daemon"))
            finally:
                if (fixture.state / "engine.owner").exists():
                    cli("stop")


if __name__ == "__main__":
    unittest.main()
