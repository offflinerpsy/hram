"""Локальный рой с общим расписанием и пакетной записью завершённых событий."""
import asyncio
import fcntl
import json
import logging
import math
import os
import random
import re
import shutil
import signal
import sqlite3
import tempfile
import time
import traceback
import uuid
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path

from . import adaptive, feedback, gratitude, ledger, wire
from .ledger import SCHEMA, total_events
from .resonance import golden_delay, pick_count

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / "state"
DB_PATH = STATE / "molba.db"
PIDFILE = STATE / "engine.pid"

MIN_WORKERS = 1
MAX_WORKERS = 10_000
DEFAULT_WORKERS = 108
TICK_SECONDS = 0.25
TELEMETRY_SECONDS = 2
MIN_FREE_BYTES = 64 * 1024 * 1024
MONEY_INTENTS = frozenset(adaptive.FINANCE)
LOGGER = logging.getLogger(__name__)


class EngineError(RuntimeError):
    pass


class Corpus:
    def __init__(self, folder: Path):
        self.spells = []
        self.by_intention = {}
        for path in sorted(folder.glob("*.json")):
            data = json.loads(path.read_text(encoding="utf-8"))
            for spell in data.get("spells", []):
                if not isinstance(spell.get("text"), str) or not spell["text"].strip():
                    raise EngineError(f"Пустой текст формулы в {path.name}")
                spell["tradition"] = data["tradition"]
                self.spells.append(spell)
                for intention in dict.fromkeys(spell["intentions"]):
                    self.by_intention.setdefault(intention, []).append(spell)

    def for_intention(self, intention: str) -> list:
        return self.by_intention.get(intention, [])


class Profile:
    """Локальный профиль: частоты и веса намерений."""

    def __init__(self, path: Path):
        self.raw = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        alex = self.raw.get("people", {}).get("alex", {})
        self.personal_hz = alex.get("personal_hz", 126.22)
        self.family_number = self.raw.get("family_number", 8)

    def intention_weights(self) -> dict:
        return dict(adaptive.INTENT_WEIGHTS)



def db(path: Path = None, *, timeout=30) -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH if path is None else path, timeout=timeout)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        if not ledger.has_ledger(conn) or conn.execute(
                "SELECT COUNT(*) FROM sqlite_master WHERE name IN ('swarm_focus','swarm_learning','swarm_gratitude') "
                "AND type='table'").fetchone()[0] != 3:
            conn.executescript("BEGIN IMMEDIATE;\n" + SCHEMA + "\nCOMMIT;")
    except BaseException:
        conn.close()
        raise
    return conn


def hour_ctx(profile: Profile):
    """Планетарный час и фаза Луны; расчёт зависит от optional swisseph."""
    birth = profile.raw.get("people", {}).get("alex", {}).get("birth", {})
    if "lat" not in birth or "lon" not in birth:
        return {"current": "—", "money_now": False}, "—"
    try:
        from . import natal
    except ModuleNotFoundError as exc:
        if exc.name != "swisseph":
            raise
        return {"current": "—", "money_now": False}, "—"

    now = datetime.now(timezone.utc)
    return (natal.planetary_hours(now, birth["lat"], birth["lon"]),
            natal.moon_phase(now)["name"])


class Worker:
    def __init__(self, idx, profile, now):
        self.idx = idx
        self.name = f"servitor-{idx:04d}"
        self.freq = round(profile.personal_hz * (1 + (idx % 7) / 49.0), 2)
        self.rng = random.Random(os.urandom(16) + str((idx, profile.family_number)).encode())
        self.ready_at = now + (idx % 4) * TICK_SECONDS
        self.pending = None
        self.pending_text = None
        self.from_choir = False
        self.last_id = None
        # Version 2: one control per complete octet. Rotate its position so
        # each block of 32 covers all four start offsets in both arms.
        # Deterministic stratification, not independent random assignment.
        self.control = idx % 8 == (idx // 8) % 8
        self.changes = (False, False, False)

    def start(self, now, pools, intentions, weights, ctx, moon, learned=None, chorus=None, wall=0):
        self.changes = (False, False, False)
        # The fixed-mass policy requires complete coverage. For sparse corpora
        # sample only the available base weights, never an unrelated text.
        if chorus and len(intentions) == len(adaptive.INTENT_WEIGHTS):
            draw = self.rng.random() * 100
            if draw < feedback.MASS:
                intention, self.changes = chorus.decide(draw)
            else:
                other = [(key, w) for key, w in zip(intentions, weights) if key not in MONEY_INTENTS]
                topics, relative = zip(*other)
                intention = self.rng.choices(topics, weights=relative, k=1)[0]
        else:
            intention = self.rng.choices(intentions, weights=weights, k=1)[0]
        # Keep at least 7/8 of the selection probability on the original pool.
        variants = learned and learned.get(intention)
        self.from_choir = bool(variants) and self.rng.randrange(8) == 0
        pool = variants if self.from_choir else pools[intention]
        spell = self.rng.choice(pool)
        if chorus and len(pool) > 1 and spell["id"] == self.last_id:
            spell = pool[(pool.index(spell) + self.rng.randrange(1, len(pool))) % len(pool)]
        self.last_id = spell["id"]
        self.pending_text = spell["text"]
        cycles = pick_count(spell.get("cycles", 9), self.idx)
        if ctx.get("money_now") and intention in MONEY_INTENTS:
            cycles *= 2
        self.pending = ledger.Event(self.name, "alex", spell["tradition"], spell["id"],
                                    spell["title"], intention, self.freq, cycles, moon,
                                    ctx.get("current"))
        duration = min(0.03 * cycles, 2.0)
        if chorus:
            # Identical mean extra duration for the control and treatment arms.
            duration = feedback.shifted(duration, wall, 0. if self.control else chorus.gain)
        self.ready_at = now + duration


def validate_workers(workers):
    if type(workers) is not int or not MIN_WORKERS <= workers <= MAX_WORKERS:
        raise ValueError(f"Количество воркеров должно быть от {MIN_WORKERS} до {MAX_WORKERS}")
    return workers


def atomic_write(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, encoding="utf-8", mode="w",
                                     prefix=f".{path.name}.", delete=False) as handle:
        temporary = Path(handle.name)
        try:
            handle.write(value)
            handle.close()
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


def read_workers(state, default=DEFAULT_WORKERS):
    return adaptive.load_plan(state / "swarm-workers.json", validate_workers, default)[0]


def grow(ceiling, interval=120, *, state_dir=None):
    state = STATE if state_dir is None else Path(state_dir)
    state.mkdir(parents=True, exist_ok=True)
    floor = read_workers(state)
    if validate_workers(ceiling) <= floor or type(interval) is not int or not 30 <= interval <= 86400:
        raise ValueError("Предел должен быть выше начального размера, интервал от 30 до 86400 с")
    target = state / "swarm-workers.json"
    atomic_write(target, json.dumps(dict(floor=floor, ceiling=ceiling, interval=interval)))
    return f"Рост от {floor} до {ceiling} голосов. Проверка нагрузки каждые {interval} с."


def scale(workers, *, state_dir=None):
    workers = validate_workers(workers)
    state = STATE if state_dir is None else Path(state_dir)
    state.mkdir(parents=True, exist_ok=True)
    atomic_write(state / "swarm-workers.json", f"{workers}\n")
    return workers


def _read_pid(state):
    try:
        pid = int((state / PIDFILE.name).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return None
    return pid if 1 < pid <= 2**31 - 1 else None


def _read_owner(state):
    try:
        owner = (state / "engine.owner").read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return None
    return owner if re.fullmatch(r"[0-9a-f]{32}", owner) else None


def _alive_legacy_pid(state):
    pid = _read_pid(state)
    if pid is not None:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return None
        except PermissionError:
            return pid
    return pid


def _stop_path(state, owner):
    return state / f"engine.stop.{owner}"


@contextmanager
def writer_lease(state):
    state.mkdir(parents=True, exist_ok=True)
    with (state / "engine.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as exc:
            raise EngineError("Движок уже запущен для этой базы") from exc
        previous_owner = _read_owner(state)
        legacy_pid = _alive_legacy_pid(state) if previous_owner is None else None
        if legacy_pid is not None:
            raise EngineError(f"Проверьте и остановите старый движок (pid {legacy_pid})")
        if previous_owner is not None:
            _stop_path(state, previous_owner).unlink(missing_ok=True)

        owner = uuid.uuid4().hex
        stop_path = _stop_path(state, owner)
        atomic_write(state / "engine.owner", owner + "\n")
        try:
            atomic_write(state / PIDFILE.name, f"{os.getpid()}\n")
            yield stop_path
        finally:
            (state / PIDFILE.name).unlink(missing_ok=True)
            (state / "engine.owner").unlink(missing_ok=True)
            stop_path.unlink(missing_ok=True)


def _publish(state, conn, workers, running_now, corpus_size, running, growth, learned,
             learned_uses, chorus=None, money_weight=adaptive.FINANCIAL_WEIGHT):
    now = time.time()
    events, cycles, recent = ledger.metrics(conn, int(now))
    focus = ledger.focus_last_minute(conn, int(now))
    telemetry = {
        "focus": focus, "money_60s": sum(focus.values()), "money_weight": money_weight,
        "learned": sum(map(len, learned.values())), "learned_uses": learned_uses, **growth.telemetry(),
        "updated_at": now, "workers": workers, "total_events": events,
        "gratitude": ledger.gratitude_counts(conn),
        "total_cycles": cycles, "events_60s": recent, "corpus_size": corpus_size,
        "running": running, "running_now": running_now, "resting_now": workers - running_now,
        "load_pct": round(100 * adaptive.host_load(), 1),
        "free_mib": shutil.disk_usage(state).free // (1024 ** 2),
    }
    atomic_write(state / "swarm.json", json.dumps(telemetry) + "\n")
    if chorus:
        chorus.publish(telemetry)
        growth.cpu = chorus.cpu or 0.


async def run_swarm(n_workers=None, stop: asyncio.Event = None, max_seconds: float = None,
                    *, state_dir=None, corpus_dir=None, on_ready=None):
    """Run one scheduler and one SQLite writer for this state directory."""
    if n_workers is not None:
        validate_workers(n_workers)
    if max_seconds is not None and (not math.isfinite(max_seconds) or max_seconds <= 0):
        raise ValueError("Продолжительность должна быть положительным конечным числом")
    if stop is None:
        stop = asyncio.Event()
    state = STATE if state_dir is None else Path(state_dir)
    corpus = Corpus(ROOT / "data" / "spells" if corpus_dir is None else Path(corpus_dir))
    if not corpus.spells:
        raise EngineError("Корпус мольб пуст")

    with writer_lease(state) as stop_path, closing(db(state / DB_PATH.name, timeout=3)) as conn:
        ledger.reconcile_legacy(conn, int(time.time()))
        if n_workers is not None:
            scale(n_workers, state_dir=state)
        profile = Profile(state / "profile.json")
        await _schedule(state, conn, corpus, profile, stop, stop_path, max_seconds, on_ready)


async def _schedule(state, conn, corpus, profile, stop, stop_path, max_seconds, on_ready):
    loop = asyncio.get_running_loop()
    deadline = loop.time() + max_seconds if max_seconds is not None else math.inf
    weights = {key: weight for key, weight in profile.intention_weights().items()
               if corpus.for_intention(key)}
    if not weights:
        raise EngineError("В корпусе нет формул с поддерживаемыми намерениями")
    pools = {intention: corpus.for_intention(intention) for intention in weights}
    intentions, probabilities = list(weights), list(weights.values())
    money_weight = round(100 * sum(weights.get(k, 0) for k in MONEY_INTENTS) / sum(probabilities))
    workers = []
    seen = {name for (name,) in conn.execute("SELECT worker FROM swarm_workers")}
    context = None
    telemetry_at = context_at = 0
    first = True
    config_error = None
    growth = adaptive.Growth(state)
    chorus = feedback.configured(state)
    previous = wire.read(state / 'swarm.json').get('learned_uses')
    if not wire.count(previous):
        previous = chorus.learned_uses if chorus else 0
    learned, learned_uses = {}, ledger.resume_learned_uses(conn, previous)
    digest = gratitude_digest = b""
    paired = ledger.gratitude_counts(conn)["pairs"]
    persisted = object()
    link = None

    try:
        while True:
            now = loop.time()
            stopping = stop.is_set() or now >= deadline or stop_path.exists()
            if not stopping:
                if now >= telemetry_at and shutil.disk_usage(state).free < MIN_FREE_BYTES:
                    raise EngineError("Свободно менее 64 МиБ. Рой остановлен для сохранения журнала")
                try:
                    plan = adaptive.load_plan(state / "swarm-workers.json", validate_workers, DEFAULT_WORKERS)
                    count = growth.next(plan, now, TICK_SECONDS)
                    if plan[2] and persisted != (plan, count):
                        atomic_write(state / "growth.json", json.dumps(dict(plan=plan, number=count)))
                        persisted = (plan, count)
                    elif not plan[2] and persisted is not None:
                        (state / "growth.json").unlink(missing_ok=True)
                        persisted = None
                except (ValueError, OSError) as exc:
                    if first:
                        raise
                    if str(exc) != config_error:
                        LOGGER.warning("Масштаб не изменён: %s", exc)
                        config_error = str(exc)
                    count = len(workers)
                else:
                    config_error = None
                del workers[count:]
                for idx in range(len(workers), count):
                    worker = Worker(idx, profile, now)
                    if chorus:
                        worker.ready_at = now + worker.rng.random() * 10
                    workers.append(worker)
                if now >= context_at:
                    learned = adaptive.load_candidates(state)
                    context = hour_ctx(profile)
                    context_at = now + TELEMETRY_SECONDS

            counts = {}
            finished = 0
            batch_digest = digest
            thanks_digest = gratitude_digest
            thanks = {}
            batch_uses = 0
            sample = None
            new_workers = set()
            wall = time.time()
            control = 0
            changes = [0, 0, 0]
            for worker in workers:
                if worker.ready_at > min(now, deadline):
                    continue
                if worker.pending is None:
                    if not stopping:
                        worker.start(now, pools, intentions, probabilities, *context,
                                     learned=learned, chorus=chorus, wall=wall)
                    continue
                record = worker.pending
                intention, cycles = record.intention, record.cycles
                events, prior_cycles = counts.get(intention, (0, 0))
                counts[intention] = events + 1, prior_cycles + cycles
                finished += 1
                if chorus:
                    control += int(worker.control)
                    for index, changed in enumerate(worker.changes):
                        changes[index] += int(changed)
                # Process every cycle locally, including events omitted from
                # the sampled log. Neither text nor digest leaves this process.
                batch_digest = feedback.reading(worker.pending_text, cycles, batch_digest)
                thanks_digest = gratitude.process(paired + finished - 1, cycles, thanks_digest, thanks)
                batch_uses += int(worker.from_choir)
                if random.randrange(finished) == 0:
                    sample = record
                if worker.name not in seen:
                    new_workers.add(worker.name)
                worker.pending = None
                worker.pending_text = None
                worker.ready_at = now + golden_delay(worker.idx)

            if finished:
                completed = time.time()
                ledger.record_batch(conn, counts, new_workers, sample, completed,
                                    learned_uses=batch_uses, gratitude=thanks)
                # Advance both chains and the rotation only after a successful commit.
                digest, gratitude_digest = batch_digest, thanks_digest
                paired += finished
                learned_uses += batch_uses
                if chorus:
                    chorus.phase.add(int(completed * 1000), finished - control, control)
                    chorus.readings += finished
                    chorus.cycles += sum(c[1] for c in counts.values())
                    for i, delta in enumerate(changes):
                        chorus.changes[i] += delta
                seen.update(new_workers)

            if stopping:
                break
            if now >= telemetry_at:
                running_now = sum(worker.pending is not None for worker in workers)
                _publish(state, conn, len(workers), running_now, len(corpus.spells), True,
                         growth, learned, learned_uses, chorus, money_weight)
                if chorus and chorus.site == 1 and link is None:
                    link = asyncio.create_task(wire.bridge(state))
                telemetry_at = now + TELEMETRY_SECONDS
            if first:
                first = False
                if on_ready is not None:
                    on_ready(len(workers))
            try:
                await asyncio.wait_for(stop.wait(), max(0, min(TICK_SECONDS, deadline - loop.time())))
            except asyncio.TimeoutError:
                pass
    finally:
        stop.set()
        if link:
            link.cancel()
            await asyncio.gather(link, return_exceptions=True)
        _publish(state, conn, 0, 0, len(corpus.spells), False, growth, learned, learned_uses, chorus, money_weight)


async def run_until_stopped(n_workers=None, *, state_dir=None, corpus_dir=None, on_ready=None):
    loop = asyncio.get_running_loop()
    stop = asyncio.Event()
    signals = (signal.SIGINT, signal.SIGTERM)
    for sig in signals:
        loop.add_signal_handler(sig, stop.set)
    try:
        await run_swarm(n_workers, stop, state_dir=state_dir, corpus_dir=corpus_dir,
                        on_ready=on_ready)
    finally:
        for sig in signals:
            loop.remove_signal_handler(sig)


def start_daemon(n_workers=None, *, state_dir=None, corpus_dir=None):
    if n_workers is not None:
        validate_workers(n_workers)
    state = STATE if state_dir is None else Path(state_dir)
    state.mkdir(parents=True, exist_ok=True)
    log_path = state / "engine.log"
    with log_path.open("ab") as log:
        read_fd, write_fd = os.pipe()
        try:
            pid = os.fork()
        except OSError:
            os.close(read_fd)
            os.close(write_fd)
            raise
        if pid == 0:
            os.close(read_fd)
            try:
                os.setsid()
                os.dup2(log.fileno(), 1)
                os.dup2(log.fileno(), 2)
                with open(os.devnull, "rb") as null:
                    os.dup2(null.fileno(), 0)

                def ready(count):
                    os.write(write_fd, f"{count}\n".encode("ascii"))
                    os.close(write_fd)

                asyncio.run(run_until_stopped(n_workers, state_dir=state, corpus_dir=corpus_dir,
                                              on_ready=ready))
            except BaseException:
                traceback.print_exc()
                os._exit(1)
            os._exit(0)

        os.close(write_fd)
        with os.fdopen(read_fd, encoding="ascii") as pipe:
            count = pipe.readline().strip()
        if not count:
            os.waitpid(pid, 0)
            raise EngineError(f"Движок не запустился. Подробности в {log_path}")
        print(f"Рой запущен: {count} воркеров, pid {pid}, лог: {log_path}")


def stop_daemon(*, state_dir=None):
    state = STATE if state_dir is None else Path(state_dir)
    owner = _read_owner(state)
    lock_path = state / "engine.lock"
    if lock_path.exists():
        with lock_path.open("r") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError:
                if owner is None or _read_owner(state) != owner:
                    raise EngineError("Движок меняет состояние. Повторите команду после запуска")
                marker = _stop_path(state, owner)
                atomic_write(marker, "stop\n")
                deadline = time.monotonic() + 35
                while _read_owner(state) == owner:
                    if time.monotonic() >= deadline:
                        raise EngineError("Движок ещё завершает работу")
                    time.sleep(0.05)
                marker.unlink(missing_ok=True)
                print("Движок остановлен.")
                return
    legacy_pid = _alive_legacy_pid(state) if owner is None else None
    if legacy_pid is not None:
        raise EngineError(f"Для старой версии подтвердите процесс перед остановкой (pid {legacy_pid})")
    print("Движок не запущен.")


def status(*, state_dir=None) -> dict:
    path = None if state_dir is None else Path(state_dir) / DB_PATH.name
    with closing(db(path)) as conn, conn:
        conn.execute("BEGIN")
        total = total_events(conn)
        by_intent = ledger.intention_counts(conn)
        thanks = ledger.gratitude_counts(conn)
        by_worker = ledger.workers_seen(conn)
        last = conn.execute(
            "SELECT ts, worker, spell_title, intention, cycles FROM events ORDER BY id DESC LIMIT 5"
        ).fetchall()
        miracles = conn.execute("SELECT COUNT(*) FROM miracles").fetchone()[0]
    return {"total_events": total, "active_workers_seen": by_worker, "gratitude": thanks,
            "by_intention": by_intent, "last": last, "miracles_logged": miracles}
