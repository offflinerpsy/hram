"""Repeatable 70s isolated load test with the project corpus and no family data."""
import argparse
import asyncio
import json
from pathlib import Path
import resource
import sqlite3
import sys
import tempfile
import time
from contextlib import closing

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from molba import engine, ledger


async def benchmark(size, duration, linked=False):
    with tempfile.TemporaryDirectory(prefix="molba-bench-") as state:
        base = Path(state)
        if linked:
            (base / 'link.json').write_text('{"site":2}')
        start = time.perf_counter()
        cpu = time.process_time()
        await engine.run_swarm(size, max_seconds=duration, state_dir=state)
        seconds = time.perf_counter() - start
        used = time.process_time() - cpu
        stop = json.loads((base / "swarm.json").read_text())
        path = base / "molba.db"
        with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as connection:
            raw, detail_cycles = connection.execute(
                "SELECT COUNT(*),COALESCE(SUM(cycles),0) FROM events").fetchone()
            omitted, omitted_cycles = connection.execute(
                "SELECT SUM(omitted_events),SUM(omitted_cycles) FROM swarm_intentions").fetchone()
            assert ledger.workers_seen(connection) == size
            assert ledger.total_events(connection) == stop["total_events"] == raw + omitted
            assert stop["total_cycles"] == detail_cycles + omitted_cycles
            assert raw <= 1 + int(seconds / ledger.SAMPLE_INTERVAL_SECONDS)
            assert not stop["running"] and stop["workers"] == 0
            assert connection.execute("PRAGMA quick_check").fetchone() == ("ok",)
        result = {
            "voices": size, "seconds": round(seconds, 2), "cpu_s": round(used, 3),
            "one_core_percent": round(100 * used / seconds, 2),
            "peak_mib_process": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss /
                                      (1048576 if sys.platform == "darwin" else 1024), 1),
            "total": raw + omitted, "cycles": stop["total_cycles"], "sampled": raw,
            "events_last_60s": stop["events_60s"], "db_bytes": path.stat().st_size,
            "corpus_size": stop["corpus_size"], "money_60s": stop["money_60s"], "reconciled": True,
        }
        if linked:
            pulse = json.loads((base / 'pulse.json').read_text())
            assert pulse['readings'] == result['total'] and pulse['cycles'] == result['cycles']
            assert pulse['online'] == 0 and pulse['peerAt'] == pulse['peerChanges'] == 0
            result['feedback'] = pulse
        return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("size", type=int)
    parser.add_argument("--seconds", type=float, default=70)
    parser.add_argument("--linked", action='store_true')
    args = parser.parse_args()
    print(json.dumps(asyncio.run(benchmark(args.size, args.seconds, args.linked))))
