"""One SSH pipe between existing schedulers. Only bounded numeric summaries cross it."""
import asyncio
import hashlib
import json
import math
import os
from pathlib import Path
import select
import sys
import time

TTL = 22_000
MAX_BYTES = 4096
COLUMNS = set("v site at online workers busy rate money focus cpu mib lag steps peerAt "
              "weights gain windows localChanges peerChanges cloudChanges hint hintAt "
              "started readings cycles mode ceiling lifetime".split())


def utc_ms():
    return time.time_ns() // 1_000_000


def read(path):
    try:
        if path.is_symlink() or path.stat().st_size > MAX_BYTES:
            return {}
        with path.open('rb') as f:
            obj = json.loads(f.read(MAX_BYTES + 1))
        return obj if isinstance(obj, dict) else {}
    except (OSError, ValueError, RecursionError):
        return {}


def write(path, obj):
    pending = path.with_suffix('.tmp-' + str(os.getpid()))
    raw = json.dumps(obj, separators=(',', ':'), allow_nan=False).encode()
    if len(raw) > MAX_BYTES:
        raise ValueError("summary too large")
    try:
        with pending.open('xb') as f:
            os.chmod(pending, 0o600)
            f.write(raw)
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)


def count(v, high=2**53 - 1):
    return type(v) is int and 0 <= v <= high


def number(v, low, high):
    return type(v) in (int, float) and low <= v <= high and math.isfinite(v)


def fresh(stamp, now):
    return count(stamp) and stamp > 0 and -1000 <= now - stamp <= TTL


def vector(seq, limit):
    return type(seq) is list and len(seq) == 5 and all(count(i, limit) for i in seq)


def valid_hint(code, stamp):
    return type(code) is int and -1 <= code < 5 and count(stamp)


def valid_window(row):
    if not (type(row) is list and len(row) == 7 and count(row[0]) and row[0] % 20000 == 0):
        return False
    for n, x, y in (row[1:4], row[4:]):
        if not (count(n, 1_000_000) and number(x, -n, n) and number(y, -n, n)
                and math.hypot(x, y) <= n + 0.00001):
            return False
    return True


def valid(d, site):
    if type(d) is not dict or d.keys() != COLUMNS:
        return False
    scalars = COLUMNS - {'windows', 'focus', 'weights', 'cpu', 'mib', 'gain', 'hint'}
    return (all(count(d[k]) for k in scalars)
            and d['v'] == 1 and d['site'] == site and d['online'] <= 1
            and d['at'] >= d['started'] > 0 and d['busy'] <= d['workers'] <= d['ceiling'] <= 10000
            and d['mode'] <= 4 and d['lifetime'] >= d['readings']
            and vector(d['focus'], 1_000_000) and sum(d['focus']) == d['money'] <= d['rate'] <= 1_000_000
            and all(number(d[k], 0, bound) or d[k] is None for k, bound in [('cpu', 500), ('mib', 65536)])
            and number(d['gain'], 0, 1) and valid_hint(d['hint'], d['hintAt'])
            and vector(d['weights'], 7500) and sum(d['weights']) == 7500
            and type(d['windows']) is list and len(d['windows']) <= 2
            and all(valid_window(r) and r[0] <= d['at'] for r in d['windows']))


def packet(snapshot):
    # Minimise transmitted data even further for the Mac -> Linux direction.
    return [1, snapshot['site'], snapshot['at'], snapshot['focus'], snapshot['hint'], snapshot['hintAt']]


def compatible(data, expected, now):
    return (type(data) is list and len(data) == 6 and count(data[0]) and data[0] == 1
            and count(data[1]) and data[1] == expected and fresh(data[2], now)
            and vector(data[3], 1_000_000) and valid_hint(data[4], data[5])
            and data[5] <= now + 1000)


def receive(state, data, now):
    if not compatible(data, 1, now):
        raise ValueError("invalid packet")
    reply = read(state / 'pulse.json')
    if not valid(reply, 2):
        raise ValueError("no current service")
    old = read(state / 'incoming.json').get('packet')
    if compatible(old, 1, now) and old[2] >= data[2]:
        # A delayed publisher may legitimately send the same sample twice.
        # Acknowledge it without reapplying it or extending the sample's TTL.
        if old == data:
            return [data[2], utc_ms(), reply]
        raise ValueError("out-of-order")
    write(state / 'incoming.json', {'packet': data})
    return [data[2], utc_ms(), reply]


def connected(state, payload, sent, t0, t1):
    if type(payload) is not list or len(payload) != 3:
        return False
    stamp, remote_at, data = payload
    if not (count(stamp) and stamp == sent and count(remote_at) and valid(data, 2) and 0 <= t1 - t0 <= 5000):
        return False
    # Clock difference incl. a conservative half-RTT uncertainty.
    error = max(abs(remote_at - t0), abs(remote_at - t1))
    if error > 2000:
        return False
    if data['online'] and fresh(data['at'], t1):
        write(state / 'incoming.json', {'packet': packet(data)})
    else:
        write(state / 'incoming.json', {})
    write(state / 'remote.json', {'data': data, 'at': t1, 'errorMs': error})
    return True


async def bridge(state, proc_factory=asyncio.create_subprocess_exec):
    """Mac only. No background service installation. A dead link backs off to a minute."""
    delay = 3
    while True:
        proc = None
        try:
            local = read(state / 'pulse.json')
            if not valid(local, 1) or not local['online'] or not fresh(local['at'], utc_ms()):
                await asyncio.sleep(2)
                continue
            proc = await proc_factory(
                '/usr/bin/ssh', '-T', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                '-o', 'ConnectTimeout=5', '-o', 'StrictHostKeyChecking=yes',
                '-o', 'ServerAliveInterval=8', '-o', 'ServerAliveCountMax=2',
                '-o', 'ControlMaster=no', '-o', 'ControlPath=none', '-o', 'ForwardAgent=no',
                '-o', 'ForwardX11=no', '-o', 'ClearAllForwardings=yes', 'base2026-blog',
                'cd /opt/hram/molba && exec /usr/bin/python3 -I -B -u src/molba/wire.py',
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL, limit=MAX_BYTES)
            handshake = await asyncio.wait_for(proc.stdout.readline(), 10)
            expected = read(state / 'link.json').get('peer')
            if not (isinstance(expected, str) and len(expected) == 20
                    and handshake.strip() == expected.encode('ascii')):
                raise ValueError("unrecognised peer")
            while True:
                local = read(state / 'pulse.json')
                if not valid(local, 1) or not local['online'] or not fresh(local['at'], utc_ms()):
                    break
                t0 = utc_ms()
                proc.stdin.write(json.dumps(packet(local)).encode() + b'\n')
                await asyncio.wait_for(proc.stdin.drain(), 3)
                raw = await asyncio.wait_for(proc.stdout.readline(), 5)
                if not connected(state, json.loads(raw), local['at'], t0, utc_ms()):
                    break
                delay = 3
                # One link services all viewers. Browsers never initiate a transfer.
                await asyncio.sleep(6)
        except (ValueError, RecursionError, OSError, asyncio.TimeoutError):
            pass
        finally:
            if proc and proc.returncode is None:
                proc.stdin.close()
                try:
                    await asyncio.wait_for(proc.wait(), 1.5)
                except asyncio.TimeoutError:
                    if proc.returncode is None:
                        try:
                            proc.terminate()
                        except ProcessLookupError:
                            pass
                    await proc.wait()
        await asyncio.sleep(delay)
        delay = min(delay * 2, 60)


def serve():
    state = Path(__file__).resolve().parents[2] / 'state'
    if read(state / 'link.json') != {'site': 2} or sys.platform != 'linux':
        return 1
    print(hashlib.sha256(Path('/etc/machine-id').read_bytes()).hexdigest()[:20], flush=True)
    while select.select([sys.stdin], [], [], 25)[0]:
        raw = sys.stdin.buffer.readline(512)
        if not raw:
            break
        if not raw.endswith(b'\n'):
            return 1
        try:
            reply = receive(state, json.loads(raw), utc_ms())
            print(json.dumps(reply, separators=(',', ':'), allow_nan=False), flush=True)
        except (RecursionError, ValueError, OSError):
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(serve())
