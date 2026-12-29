"""Deterministic adjustment tests with a synthetic scheduler clock."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from molba import adaptive


class HostPressure(unittest.TestCase):
    def test_macos_health_blocks_growth_at_warning_then_reduces_at_critical(self):
        with patch('sys.platform','darwin'), patch('os.getloadavg',return_value=(0,0,0)):
            for sample, expected in [(b'1\n','growing'),(b'2\n','hold'),(b'4\n','cooldown'),(b'?','hold')]:
                with patch('subprocess.check_output',return_value=sample):
                    self.assertEqual(adaptive.capacity_decision(400,108,1080,8*1024**3,
                                      adaptive.load_pressure(),0)[1],expected)
            with patch('subprocess.check_output',side_effect=OSError):
                self.assertEqual(adaptive.capacity_decision(400,108,1080,8*1024**3,
                                 adaptive.load_pressure(),0)[1],'hold')
    def test_linux_never_calls_macos(self):
        with patch('sys.platform','linux'), patch('os.getloadavg',return_value=(0,0,0)), \
             patch('subprocess.check_output',side_effect=AssertionError):
            self.assertEqual(adaptive.load_pressure(),0)


class GrowthTests(unittest.TestCase):
    plan = (108, 1080, 60)
    tick = 0.25

    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="molba-growth-")
        self.addCleanup(folder.cleanup)
        state = Path(folder.name)
        (state / "growth.json").write_text(json.dumps({"plan": self.plan, "number": 400}))
        host_load = patch.object(adaptive, "load_pressure", return_value=0.4)
        self.addCleanup(host_load.stop)
        host_load.start()
        disk = patch.object(adaptive.shutil, "disk_usage")
        self.addCleanup(disk.stop)
        disk.start().return_value.free = 13 * 1024 ** 3
        self.growth = adaptive.Growth(state)
        self.now = 0
        self.assertEqual(self.growth.next(self.plan, self.now, self.tick), 400)

    def tick_once(self, overrun=0):
        self.now += self.tick + overrun
        return self.growth.next(self.plan, self.now, self.tick)

    def until(self, elapsed):
        while self.now < elapsed:
            self.tick_once()
            self.assertLessEqual(len(self.growth.lag_samples), adaptive.LAG_WINDOW)

    def test_cpu_budget_holds_then_cools_and_can_grow_again(self):
        self.growth.cpu = 7.0
        self.until(60)
        self.assertEqual((self.growth.number, self.growth.mode), (400, "hold"))
        self.growth.cpu = 10.0
        self.until(120)
        self.assertEqual((self.growth.number, self.growth.mode), (320, "cooldown"))
        self.growth.cpu = 2.0
        self.until(180)
        self.assertEqual((self.growth.number, self.growth.mode), (400, "growing"))

    def test_isolated_short_spike_allows_growth(self):
        self.until(15)
        self.assertEqual(self.tick_once(0.9), 400)
        self.until(60)
        self.assertEqual(self.growth.number, 500)
        self.assertEqual(self.growth.telemetry()["growth"], "growing")
        self.assertEqual(self.growth.telemetry()["lag_ms"], 0)

    def test_middle_of_interval_pressure_holds_then_recovers(self):
        self.until(15)
        for _ in range(24):
            self.assertEqual(self.tick_once(0.4), 400)
        self.until(60)
        self.assertEqual(self.growth.number, 400)
        self.assertEqual(self.growth.telemetry()["growth"], "hold")
        self.assertEqual(self.growth.telemetry()["lag_ms"], 400)
        self.until(self.growth.next_at)
        self.assertEqual(self.growth.number, 500)
        self.assertEqual(self.growth.telemetry()["lag_ms"], 0)

    def test_middle_of_interval_severe_pressure_reduces_count(self):
        self.until(10)
        for _ in range(24):
            self.assertEqual(self.tick_once(0.8), 400)
        self.until(60)
        self.assertEqual(self.growth.number, 320)
        self.assertEqual(self.growth.telemetry()["growth"], "cooldown")
        self.assertEqual(self.growth.telemetry()["lag_ms"], 800)

    def test_long_stall_triggers_immediate_cooldown_in_auto_mode(self):
        self.until(5)
        self.assertEqual(self.tick_once(1.6), 320)
        self.assertEqual(self.growth.telemetry()["growth"], "cooldown")
        self.assertEqual(self.growth.telemetry()["lag_ms"], 1600)
        self.assertEqual(self.growth.next_at, self.now + self.plan[2])
        self.assertEqual(self.tick_once(), 320)
        self.assertEqual(self.growth.next((12, 12, 0), self.now, self.tick), 12)
        self.assertEqual(self.growth.next((12, 12, 0), self.now + 2, self.tick), 12)
        self.assertEqual(self.growth.telemetry()["growth"], "fixed")

        self.assertEqual(self.growth.lag_ms, 1750)
        for i in range(1, 34):
            self.assertEqual(self.growth.next((12, 12, 0), self.now + 2 + i * .45, self.tick), 12)
        self.assertEqual(self.growth.lag_ms, 200)
        for i in range(1, 34):
            self.growth.next((12, 12, 0), self.now + 2 + 33 * .45 + i * self.tick, self.tick)
        self.assertEqual(self.growth.lag_ms, 0)

    def test_existing_disk_and_load_boundaries(self):
        self.assertEqual(adaptive.capacity_decision(400, 108, 1080, 3 * 1024 ** 3, .85, 0),
                         (500, "growing"))
        self.assertEqual(adaptive.capacity_decision(400, 108, 1080, 3 * 1024 ** 3 - 1, .85, 0),
                         (400, "hold"))
        self.assertEqual(adaptive.capacity_decision(400, 108, 1080, 2 * 1024 ** 3 - 1, .85, 0),
                         (320, "cooldown"))
        self.assertEqual(adaptive.capacity_decision(400, 108, 1080, 8 * 1024 ** 3, 1.10, 0),
                         (400, "hold"))
        self.assertEqual(adaptive.capacity_decision(400, 108, 1080, 8 * 1024 ** 3, 1.11, 0),
                         (320, "cooldown"))


if __name__ == "__main__":
    unittest.main()
