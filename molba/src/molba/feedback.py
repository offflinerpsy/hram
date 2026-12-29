"""Bounded feedback on completed readings. No life outcomes enter the objective."""
import bisect
import hashlib
import itertools
import math
import os
import subprocess
import sys
import time
from collections import deque
from pathlib import Path

from . import adaptive, wire

BASE = tuple(adaptive.INTENT_WEIGHTS[k] for k in adaptive.FINANCE)
MASS = sum(BASE)
TARGET = tuple(w / MASS for w in BASE)
TAU = math.tau
PERIOD = 4.0
MAX_GAIN = .86
ROLL_MS = 60000
HOP_MS = 20000
MODES = ("fixed", "growing", "limit", "hold", "cooldown")


def bounds(x, lo, hi):
    return min(hi, max(lo, x))


def deficit(focus):
    n = sum(focus)
    return [p - c / n for c, p in zip(focus, TARGET)] if n >= 40 else [0.] * 5


def balanced(signal, gain, limit):
    """Clip per topic, then reduce only the larger side of the transfer."""
    shifts = [bounds(gain * x, -p * limit, p * limit)
              for x, p in zip(signal, TARGET)]
    plus = math.fsum(x for x in shifts if x > 0)
    minus = -math.fsum(x for x in shifts if x < 0)
    if not plus or not minus:
        return [0.] * len(TARGET)
    transfer = min(plus, minus)
    return [x * (transfer / (plus if x > 0 else minus)) for x in shifts]


def distribution(bias, peer=None, topic=-1):
    # Each channel preserves mass independently. A saturated topic must
    # never reverse a smaller correction through global renormalization.
    local = balanced(bias, .52, .17)
    remote = balanced(deficit(peer), .38, .10) if peer else [0.] * len(TARGET)
    impulse = .032 if 0 <= topic < len(TARGET) else 0.
    return [BASE[i] + MASS * (local[i] + remote[i] + impulse * ((i == topic) - p))
            for i, p in enumerate(TARGET)]


def cutoff(weights):
    return tuple(itertools.accumulate(weights))[:-1] + (MASS,)


def centiweights(weights):
    # Largest remainders avoid assigning all rounding error to topic zero.
    exact = [w * 100 for w in weights]
    whole = [math.floor(x) for x in exact]
    order = sorted(range(len(whole)), key=lambda i: whole[i] - exact[i])
    for i in order[:MASS * 100 - sum(whole)]:
        whole[i] += 1
    return whole


def shifted(seconds, wall, gain):
    """Smoothly bias a completion towards a 4 s beat. No spin or catch-up burst."""
    center = seconds + .58
    phase = TAU * ((wall + center + .125) % PERIOD) / PERIOD
    return center - gain * PERIOD / TAU * math.sin(phase)


def reading(text, cycles, previous):
    # The local bytes of every cycle participate in an ordered rolling digest.
    # Neither the text nor the digest is transmitted, used for money, or logged.
    out = hashlib.blake2s(previous, digest_size=16)
    line = text.encode('utf8') + b'\n'
    for _ in range(cycles):
        out.update(line)
    return out.digest()


def resident():
    try:
        if sys.platform == 'linux':
            pages = int(Path('/proc/self/statm').read_text().split()[1])
            return round(pages * os.sysconf('SC_PAGE_SIZE') / (1024 * 1024), 1)
        rss = subprocess.check_output(['/bin/ps', '-o', 'rss=', '-p', str(os.getpid())],
                                      timeout=.45, stderr=subprocess.DEVNULL)
        return round(int(rss) / 1024, 1)
    except (ValueError, OSError, IndexError, subprocess.SubprocessError):
        return None


class Phase:
    """One contribution per committed event. Retain two overlapping closed windows."""
    def __init__(self, started):
        self.started = self.last = started
        self.samples = deque()
        self.items = []
        self.last_end = -1

    def add(self, at, aligned, control):
        if at < self.last or at - self.last > 12000:
            self.__init__(at)
        self.last = at
        angle = TAU * ((at / 1000) % PERIOD) / PERIOD
        self.samples.append((at, aligned, control, math.cos(angle), math.sin(angle)))
        while self.samples and self.samples[0][0] < at - ROLL_MS - 2 * HOP_MS:
            self.samples.popleft()

    def windows(self, at):
        end = int(at // HOP_MS) * HOP_MS
        if self.last_end == end:
            return self.items
        self.last_end = end
        self.items = []
        for stop in [end, end - HOP_MS]:
            if stop - ROLL_MS < self.started:
                continue
            row = [stop, 0, 0., 0., 0, 0., 0.]
            for t, a, b, x, y in self.samples:
                if stop - ROLL_MS <= t < stop:
                    row[1] += a
                    row[2] += a * x
                    row[3] += a * y
                    row[4] += b
                    row[5] += b * x
                    row[6] += b * y
            if row[1] and row[4]:
                self.items.append([round(v, 6) for v in row])
        return self.items


def configured(state):
    site = wire.read(state / 'link.json').get('site')
    return Chorus(state, site) if type(site) is int and site in (1, 2) else None


class Chorus:
    def __init__(self, state, site):
        self.state, self.site = state, site
        self.started = wire.utc_ms()
        self.phase = Phase(self.started)
        self.cpu_start = time.process_time()
        self.cpu_at = time.monotonic()
        self.cpu = self.rss = None
        self.rss_at = self.train_at = 0
        self.prev_window = 0
        self.steps, self.gain = 0, .64
        self.bias = [0.] * 5
        self.local = self.mixed = self.final = self.base = cutoff(BASE)
        self.display = centiweights(BASE)
        self.changes = [0, 0, 0]
        self.readings = self.cycles = self.peer_at = 0
        self.hint, self.hint_at = -1, 0
        self.learned_uses = 0
        old = wire.read(state / 'policy.json')
        if (old.get('v') == 1 and old.get('site') == site and wire.count(old.get('steps'))
                and wire.number(old.get('gain'), .15, MAX_GAIN)
                and type(old.get('bias')) is list and len(old['bias']) == 5
                and all(wire.number(x, -.12, .12) for x in old['bias'])):
            self.steps, self.gain, self.bias = old['steps'], old['gain'], old['bias']
            if wire.count(old.get('uses')):
                self.learned_uses = old['uses']
        else:
            # Carry the legacy re-use count over the first upgrade.
            previous = wire.read(state / 'swarm.json').get('learned_uses')
            if wire.count(previous):
                self.learned_uses = previous

    def decide(self, u):
        """Use one draw for three counterfactual choices; report changes on commit only."""
        i = bisect.bisect_right(self.base, u)
        j = bisect.bisect_right(self.local, u)
        k = bisect.bisect_right(self.mixed, u)
        h = bisect.bisect_right(self.final, u)
        return adaptive.FINANCE[h], (j != i, k != j, h != k)

    def update(self, at, local, lag):
        peer = wire.read(self.state / 'incoming.json').get('packet')
        partnered = wire.compatible(peer, 3 - self.site, at)
        self.peer_at = peer[2] if partnered else 0
        if self.site == 1:
            hint = wire.read(self.state / 'hint.json')
            code, ts = hint.get('topic'), hint.get('at')
        else:
            code, ts = (peer[4], peer[5]) if partnered else (-1, 0)
        if not wire.valid_hint(code, ts) or not 0 <= at - ts <= 65000:
            code, ts = -1, 0
        self.hint, self.hint_at = code, ts
        windows = self.phase.windows(at)
        if at >= self.train_at and sum(local) >= 40:
            self.train_at = at + 10000
            self.bias = [bounds(.76 * old + .24 * signal, -.12, .12)
                         for old, signal in zip(self.bias, deficit(local))]
            self.steps += 1
            if lag >= 150 or (self.cpu or 0) >= 8:
                self.gain = max(.15, self.gain * .82)
            elif windows and windows[0][0] > self.prev_window:
                end, n, x, y, *_ = windows[0]
                self.prev_window = end
                self.gain = bounds(self.gain + .25 * (.36 - math.hypot(x, y) / n), .15, MAX_GAIN)
            self.persist()
        remote = peer[3] if partnered else None
        self.local = cutoff(distribution(self.bias))
        self.mixed = cutoff(distribution(self.bias, remote))
        corrected = distribution(self.bias, remote, code)
        self.final = cutoff(corrected)
        self.display = centiweights(corrected)
        return windows

    def persist(self):
        wire.write(self.state / 'policy.json', dict(v=1, site=self.site, steps=self.steps,
                   gain=self.gain, bias=self.bias, uses=self.learned_uses))

    def publish(self, s):
        at = int(s['updated_at'] * 1000)
        mono = time.monotonic()
        if mono - self.cpu_at >= 8:
            cpu = time.process_time()
            self.cpu = round(100 * (cpu - self.cpu_start) / (mono - self.cpu_at), 2)
            self.cpu_start, self.cpu_at = cpu, mono
        if mono >= self.rss_at:
            self.rss, self.rss_at = resident(), mono + 20
        focus = [s['focus'][k] for k in adaptive.FINANCE]
        self.learned_uses = s['learned_uses']
        windows = self.update(at, focus, s['lag_ms'])
        if not s['running']:
            self.persist()
        wire.write(self.state / 'pulse.json', dict(v=1, site=self.site, at=at,
                   online=int(s['running']), workers=s['workers'], busy=s['running_now'],
                   mode=MODES.index(s['growth']), ceiling=s['ceiling'], lifetime=s['total_events'],
                   rate=s['events_60s'], money=s['money_60s'], focus=focus,
                   cpu=self.cpu, mib=self.rss, lag=s['lag_ms'], steps=self.steps,
                   peerAt=self.peer_at, weights=self.display, gain=round(self.gain, 4),
                   windows=windows, localChanges=self.changes[0], peerChanges=self.changes[1],
                   cloudChanges=self.changes[2], hint=self.hint, hintAt=self.hint_at,
                   started=self.started, readings=self.readings, cycles=self.cycles))
