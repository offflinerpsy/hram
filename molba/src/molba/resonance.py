"""Частоты и ритмы резонанса.

Реальные привязки:
- Schumann 7.83 Гц — глобальный ЭМ-резонанс полости Земля-ионосфера
  (research/raw/Schumann_resonances.json);
- тоны планет по Hans Cousto (The Cosmic Octave);
- солфеджио 174–963 Гц и 432/528 Гц — современная эзотерическая традиция;
- бинауральные ритмы: разностная частота двух тонов (research/raw/Binaural_beats.json);
- золотое сечение φ=1.618 и сакральные счётные ряды как расписание циклов.
"""
import math
import random

PHI = (1 + math.sqrt(5)) / 2

FREQUENCIES = {
    "schumann": 7.83,
    "om_earth_year": 136.10,
    "solfege_ut_174": 174.0,
    "solfege_mi_396": 396.0,
    "solfege_fa_639": 639.0,
    "solfege_sol_741": 741.0,
    "solfege_la_852": 852.0,
    "solfege_963": 963.0,
    "miracle_528": 528.0,
    "tuned_432": 432.0,
}

CHAKRA_HZ = {"корень": 194.18, "сакральный": 210.42, "солнечное сплетение": 126.22,
             "сердце": 341.30, "горло": 396.0, "третий глаз": 432.0, "корона": 963.0}

SACRED_COUNTS = [3, 7, 9, 21, 27, 108, 144]

# Бинауральные разностные частоты под намерение
BINAURAL_BEAT_HZ = {
    "money_surprise": 9.0,   # альфа: открытое спокойное внимание
    "windfall": 7.83,        # совпадение со Шуманом
    "business_offer": 40.0,  # гамма: детекция возможностей
    "lucky_match": 10.0,
    "health": 6.3,           # тета
    "mood": 12.0,
    "synchronicity": 7.83,
}

# Планировщик интервалов: фибоначчиевы паузы между циклами воркера
FIB = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89]


def golden_delay(worker_index: int, base: float = 25.0) -> float:
    """Персональный интервал воркера: φ^((i mod 7)-3) × base, 7–170 с."""
    k = (worker_index % 7) - 3
    delay = base * (PHI ** k)
    jittered = delay * (1.0 + random.uniform(-0.1, 0.1))
    return round(min(170.0, max(7.0, jittered)), 2)


def binaural_pair(carrier_hz: float, beat_hz: float) -> tuple:
    return round(carrier_hz - beat_hz / 2, 2), round(carrier_hz + beat_hz / 2, 2)


def pick_count(spell_cycles: int, worker_index: int) -> int:
    """Цикл «зарядки» — сакральное число, согласованное с заклинанием."""
    if spell_cycles in SACRED_COUNTS:
        return int(spell_cycles)
    return SACRED_COUNTS[worker_index % len(SACRED_COUNTS)]
