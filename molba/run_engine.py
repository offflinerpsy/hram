#!/usr/bin/env python3
"""МОЛЬБА — CLI. Примеры:
  python3 run_engine.py profile                     # пересобрать натальный профиль
  python3 run_engine.py start --workers 108 --daemon
  python3 run_engine.py scale --workers 1080        # локальная смена масштаба
  python3 run_engine.py stop
  python3 run_engine.py status
  python3 run_engine.py demo --seconds 30           # пробный прогон
  python3 run_engine.py miracle add --cat money --amount 50000 --note "вернули долг"
  python3 run_engine.py luck                        # мольба и один шаг на сегодня
  python3 run_engine.py report
  python3 run_engine.py export-gemma                # данные для RSI-лаборатории
  python3 run_engine.py import-gemma --path gemma_out/new.jsonl
"""
import argparse
import asyncio
import sys
from tempfile import TemporaryDirectory
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from molba import engine, matrix  # noqa: E402 — natal (swisseph) импортируется лениво


def worker_count(value):
    try:
        return engine.validate_workers(int(value))
    except ValueError as exc:
        raise argparse.ArgumentTypeError(
            f"введите целое число от {engine.MIN_WORKERS} до {engine.MAX_WORKERS}"
        ) from exc


def run_demo(seconds):
    with TemporaryDirectory(prefix="molba-demo-") as temp:
        asyncio.run(engine.run_swarm(24, max_seconds=seconds, state_dir=Path(temp)))
        status = engine.status(state_dir=Path(temp))
        print(f"Событий в пробном прогоне: {status['total_events']}")
        print(f"Благодарность · пар {status['gratitude']['pairs']} · повторов {status['gratitude']['cycles']}")


def main():
    ap = argparse.ArgumentParser(description="МОЛЬБА — движок резонанса удачи")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("profile"); p.set_defaults(
        fn=lambda a: __import__("molba.natal", fromlist=["x"]).main())

    p = sub.add_parser("start"); p.add_argument("--workers", type=worker_count)
    p.add_argument("--daemon", action="store_true")
    p.set_defaults(fn=lambda a: engine.start_daemon(a.workers) if a.daemon else
                   asyncio.run(engine.run_until_stopped(a.workers)))

    p = sub.add_parser("scale")
    p.add_argument("--workers", type=worker_count, required=True)
    p.set_defaults(fn=lambda a: print(f"Сохранён масштаб роя: {engine.scale(a.workers)}"))

    p = sub.add_parser("grow", help="Рост с ограничением нагрузки")
    p.add_argument("--ceiling", type=worker_count, required=True)
    p.add_argument("--interval", type=int, default=120)
    p.set_defaults(fn=lambda a: print(engine.grow(a.ceiling, a.interval)))

    sub.add_parser("stop").set_defaults(fn=lambda a: engine.stop_daemon())
    sub.add_parser("status").set_defaults(fn=lambda a: print(matrix.report()))

    p = sub.add_parser("demo"); p.add_argument("--seconds", type=float, default=30)
    p.set_defaults(fn=lambda a: run_demo(a.seconds))

    p = sub.add_parser("miracle")
    m = p.add_subparsers(dest="mcmd", required=True)
    pm = m.add_parser("add")
    pm.add_argument("--cat", required=True, choices=["money", "windfall", "business", "match", "health", "mood", "protection", "neutral", "setback"])
    pm.add_argument("--amount", type=float, default=None)
    pm.add_argument("--note", required=True)
    p.set_defaults(fn=lambda a: matrix.add_miracle(a.cat, a.amount, a.note))

    p = sub.add_parser("luck")
    p.add_argument("--theme", choices=["Деньги", "Защита", "Удача", "Дело", "Покой"])
    p.set_defaults(fn=lambda a: print(matrix.today_practices(a.theme)))
    sub.add_parser("choir").set_defaults(fn=lambda a: print(matrix.local_choir()))
    sub.add_parser("report").set_defaults(fn=lambda a: print(matrix.report()))
    sub.add_parser("export-gemma").set_defaults(fn=lambda a: __import__("molba.gemma_bridge", fromlist=["x"]).export_training_data())

    p = sub.add_parser("import-gemma"); p.add_argument("--path", required=True)
    p.set_defaults(fn=lambda a: __import__("molba.gemma_bridge", fromlist=["x"]).import_incantations(a.path))

    args = ap.parse_args()
    try:
        args.fn(args)
    except (engine.EngineError, ValueError) as exc:
        ap.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
