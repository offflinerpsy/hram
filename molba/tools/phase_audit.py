"""Offline comparison against preassigned targets. No network or live control."""
import math
from statistics import median


def timing(pairs, period_ms=4000):
    """Each pair = (target UTC ms, observed UTC ms or None), one per planned event.

    Unwrapped delays retain whole-cycle misses. R alone cannot measure punctuality.
    """
    if type(period_ms) is not int or period_ms <= 0:
        raise ValueError('positive integer period required')
    delays = []
    missing = 0
    for target, observed in pairs:
        if type(target) is not int or (observed is not None and type(observed) is not int):
            raise ValueError('integer millisecond stamps required')
        if observed is None:
            missing += 1
        else:
            delays.append(observed - target)
    n = len(delays)
    report = dict(observed=n, missing=missing, R=None, phaseMs=None, medianDelayMs=None,
                  p95AbsoluteMs=None, fullPeriodMisses=None)
    if not n:
        return report
    angles = [math.tau * (d % period_ms) / period_ms for d in delays]
    x = math.fsum(map(math.cos, angles)) / n
    y = math.fsum(map(math.sin, angles)) / n
    r = min(1., math.hypot(x, y))
    phase = math.atan2(y, x) * period_ms / math.tau if r > 1e-12 else None
    report.update(R=r, phaseMs=phase, medianDelayMs=median(delays),
                  p95AbsoluteMs=sorted(map(abs, delays))[math.ceil(.95 * n) - 1],
                  fullPeriodMisses=sum(abs(d) >= period_ms for d in delays))
    return report
