"""Автоматический рост и мост к проверенным мольбам местного хора."""
import hashlib
import json
import math
import re
import os
import shutil
import subprocess
import sys
from collections import deque
from pathlib import Path

FINANCE = ("windfall", "money_surprise", "business_offer", "reserve", "debt_relief")
INTENT_WEIGHTS = {
    "windfall": 22, "money_surprise": 13, "business_offer": 17, "reserve": 13,
    "debt_relief": 10, "protection": 10, "mood": 4, "health": 4,
    "synchronicity": 3, "lucky_match": 4
}
FINANCIAL_WEIGHT = sum(INTENT_WEIGHTS[key] for key in FINANCE)
assert sum(INTENT_WEIGHTS.values()) == 100

LAG_WINDOW = 32
MIN_LAG_SAMPLES = 8
EMERGENCY_LAG = 1.5


def host_load():
    return max(0.0, os.getloadavg()[0] / max(1, os.cpu_count() or 1))


def load_pressure():
    pressure = host_load()
    if sys.platform == 'darwin':
        # Only at growth decisions. A missing reading must not allow an increase.
        try:
            level = subprocess.check_output(
                ['/usr/sbin/sysctl', '-n', 'kern.memorystatus_vm_pressure_level'],
                stderr=subprocess.DEVNULL, timeout=.35).strip()
        except (OSError, subprocess.SubprocessError):
            level = None
        pressure = max(pressure, {b'1': 0., b'2': .9, b'4': 1.2}.get(level, .9))
    return pressure


def capacity_decision(current, floor, ceiling, free, pressure, lag):
    """Один шаг обратимого роста на интервал. Нет внешних запросов."""
    if free < 2 * 1024 ** 3 or pressure > 1.10 or lag > .65:
        return max(floor, int(current * .8)), "cooldown"
    if free < 3 * 1024 ** 3 or pressure > .85 or lag > .25:
        return current, "hold"
    count = min(ceiling, current + max(1, math.ceil(current / 4)))
    return count, "limit" if count == ceiling else "growing"


def load_plan(path, validate, default):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        value = default
    if isinstance(value, dict):
        floor = validate(value.get('floor'))
        ceiling = validate(value.get('ceiling'))
        interval = value.get('interval')
        if type(interval) is not int or not 30 <= interval <= 86400 or ceiling < floor:
            raise ValueError('Неверные границы роста')
        return (floor, ceiling, interval)
    count = validate(value)
    return (count, count, 0)


class Growth:
    """Manual scale writes a number. Automatic growth never overwrites an operator edit."""
    def __init__(self, state):
        self.state = state
        self.plan = None
        self.number = 0
        self.mode = "fixed"
        self.next_at = 0
        self.prev = None
        self.lag_samples = deque(maxlen=LAG_WINDOW)
        self.sustained_lag = 0.0
        self.lag_ms = 0
        self.steps = 0
        self.cpu = 0.

    def next(self, plan, now, tick):
        floor, ceiling, interval = plan
        if self.plan != plan:
            self.plan = plan
            self.lag_samples.clear()
            self.sustained_lag = 0.0
            self.lag_ms = self.steps = 0
            self.prev = None
            self.number = floor
            self.mode = 'growing' if ceiling > floor else 'fixed'
            self.next_at = now + interval
            if interval:
                # On restart, only resume progress for the same plan.
                try:
                    previous = json.loads((self.state / 'growth.json').read_text())
                    if previous['plan'] == list(plan):
                        n = previous['number']
                        if type(n) is int and floor <= n <= ceiling:
                            self.number = n
                            self.mode = 'limit' if n >= ceiling else 'growing'
                except (KeyError, ValueError, OSError, TypeError):
                    pass
        delay = 0.0
        if self.prev is not None:
            delay = max(0.0, now - self.prev - tick)
            self.lag_samples.append(delay)
            samples = len(self.lag_samples)
            if samples >= MIN_LAG_SAMPLES:
                # Keep the highest rolling p75 observed during this interval.
                p75 = sorted(self.lag_samples)[(3 * samples - 1) // 4]
                self.sustained_lag = max(self.sustained_lag, p75) if interval else p75
        self.prev = now
        emergency = delay >= EMERGENCY_LAG
        decision_lag = max(self.sustained_lag, delay) if emergency else self.sustained_lag
        if not interval or emergency or now >= self.next_at:
            self.lag_ms = round(1000 * decision_lag)
        if interval and (emergency or now >= self.next_at):
            # Rolling CPU usage of this interpreter is expressed per single core.
            demand = 1.2 if self.cpu >= 10 else .9 if self.cpu >= 7 else 0
            new, self.mode = capacity_decision(self.number, floor, ceiling,
                                               shutil.disk_usage(self.state).free,
                                               max(load_pressure(), demand), decision_lag)
            self.steps += int(new != self.number)
            self.number = new
            self.next_at = now + interval
            self.lag_samples.clear()
            self.sustained_lag = 0.0
        return self.number

    def telemetry(self):
        return {"ceiling": self.plan[1] if self.plan else 0, "growth": self.mode,
                "growth_steps": self.steps, "interval": self.plan[2] if self.plan else 0,
                "lag_ms": self.lag_ms}


# Standalone entry points share these rules. test_audit_direction checks parity.
_INVERTED = re.compile(
    r"(?:^| )не (?:(?:хочу|желаю|буду|планирую|собираюсь) (?:[а-я]+ ){0,2})?(?:накоп(?:ить|лю)|коп(?:ить|лю|им)|откл(?:адыва(?:ть|ю|ем)|ожу)|сбер(?:егать|егаю|егаем|ечь|егу)|пополн(?:ять|яю|яем|ить|ю)|погаш(?:ать|аю|аем|у)|погасить|выплачива(?:ть|ю|ем)|зарабатыва(?:ть|ю|ем)|получа(?:ть|ю|ем))(?: |$)"
    r"|(?:^| )(?:мой |мои |наши? )?(?:долг|долги|долговая нагрузка) (?:снова |только |все )?(?:растет|растут|росли|рос|росла|увеличива(?:ется|ются|лись|лся)|удваива(?:ется|ются))(?: |$)"
    r"|(?:^| )(?:я )?(?:наращиваю|увеличиваю|умножаю|коплю) (?:свои |новые )?долги(?: |$)"
)


def reversed_goal(text):
    plain = re.sub("[^а-я]+", " ", text.lower().replace("ё", "е")).strip()
    return bool(_INVERTED.search(plain))


def load_candidates(state: Path):
    """Ограниченный перенос из Gemma. При сбое исходный корпус остаётся в работе."""
    file = state / "choir-accepted.json"
    result = {}
    try:
        if file.stat().st_size > 65536:
            return {}
        raw = json.loads(file.read_text(encoding="utf-8"))
        if not isinstance(raw, list):
            return {}
    except (ValueError, OSError):
        return {}
    seen = set()
    for row in raw[:50]:
        if not isinstance(row, dict) or row.get("topic") not in FINANCE:
            continue
        topic, text = row["topic"], row.get("text")
        if not isinstance(text, str) or not 16 <= len(text) <= 400 or not text.isprintable():
            continue
        if not all('а' <= ch.lower() <= 'я' or ch in 'ёЁ ,.!?…«»–—-:;' for ch in text):
            continue
        if reversed_goal(text) or text.casefold() in seen or len(result.get(topic, ())) >= 8:
            continue
        seen.add(text.casefold())
        code = hashlib.sha256(text.encode()).hexdigest()[:14]
        result.setdefault(topic, []).append({
            "id": "choir-" + code, "tradition": "Мольба · отбор Gemma",
            "title": "Голос хора · " + code, "text": text, "cycles": 7,
        })
    return result
