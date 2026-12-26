#!/usr/bin/env python3
"""Anonymous numeric sources for tools/personal.py. Runs every minute on the Mac.

Reads one D1 row (throttled to once per 5 minutes, counted before the call, so a
failure or a restart cannot repeat it) and writes state/cloud-source.json and
state/sky-source.json atomically. The account id is taken from the waves.json
field "account" and passed to the cf cli only through its environment; it is
never printed. Nothing but a fixed public URL is requested, and only on this Mac.
"""
import os
import argparse
import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / 'state'
ACCOUNT_FILE = ROOT.parent / 'electronic-church/state/waves.json'
DATABASE_FILE = STATE / 'personal-d1.json'
CF = 'cf'
SQL = 'SELECT at,ticks,slot,kp,sky_at,gaps FROM pulse WHERE id=1'
CLOUD_EVERY = 5 * 60 * 1000
CLOUD_LIVE = 6 * 60 * 1000      # slot floor (5 min) plus cron jitter
SKY_STALE = 12 * 60 * 60 * 1000   # Kp comes every 3 hours; an older measurement is kept as cached only
SKY_FALLBACK_EVERY = 30 * 60 * 1000
SKY_PERIOD = 3 * 60 * 60 * 1000
KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
KP_MAX_BYTES = 262144
MARKER = STATE / 'personal-sources.json'
CLOUD_OUT = STATE / 'cloud-source.json'
SKY_OUT = STATE / 'sky-source.json'


def atomic_json(path, value):
    """Replace a small private JSON file in one step."""
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix='.' + path.name + '.')
    try:
        with os.fdopen(fd, 'w') as fh:
            json.dump(value, fh, separators=(',', ':'))
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, str(path))
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def read_json(path):
    try:
        value = json.loads(path.read_text())
        return value if isinstance(value, dict) else None
    except (OSError, ValueError):
        return None


def valid_row(row):
    """Only plain numbers in fixed ranges pass; anything else counts as no row."""
    def whole(x, low=0):
        return type(x) in (int, float) and x >= low and float(x).is_integer() and x < 2 ** 53

    if not isinstance(row, dict):
        return None
    try:
        kp = row['kp']
        if not (whole(row['at'], 1) and whole(row['ticks']) and whole(row['slot']) and row['slot'] <= 4
                and whole(row['sky_at']) and whole(row['gaps'])
                and (kp is None or (type(kp) in (int, float) and 0 <= kp <= 9))):
            return None
    except KeyError:
        return None
    out = {k: int(row[k]) for k in ('at', 'ticks', 'slot', 'sky_at', 'gaps')}
    out['kp'] = None if kp is None else float(kp)
    return out


def row_from_output(text):
    try:
        data = json.loads(text)
    except ValueError:
        return None
    if not isinstance(data, list) or len(data) != 1 or data[0].get('success') is not True:
        return None
    results = data[0].get('results')
    if not isinstance(results, list) or len(results) > 1:
        return None
    if not results:
        return {}                  # table exists, row not written yet
    return valid_row(results[0])


def read_pulse(cf=CF, account_file=ACCOUNT_FILE, database_file=DATABASE_FILE):
    """Fixed read-only SELECT through the same cf cli and profile as conductor.mjs."""
    account = read_json(account_file)
    config = read_json(database_file)
    if not account or not isinstance(account.get('account'), str) or not account['account'] \
            or not config or not isinstance(config.get('database'), str) or not config['database']:
        return None
    env = {'HOME': os.path.expanduser('~'), 'PATH': os.environ.get('PATH','/usr/local/bin:/usr/bin:/bin'),
           'CLOUDFLARE_ACCOUNT_ID': account['account']}
    out = subprocess.run([cf, 'd1', 'query', config['database'], '--profile', 'default', '--sql', SQL],
                         cwd='/', env=env, capture_output=True, timeout=12, check=False)
    if out.returncode != 0:
        return None
    return row_from_output(out.stdout.decode('utf8', 'replace'))


def parse_kp(text, now):
    """Newest valid row of the official feed: objects now, legacy arrays before; 0.0 counts."""
    from datetime import datetime, timezone
    try:
        data = json.loads(text)
    except ValueError:
        return None
    if not isinstance(data, list):
        return None
    best = None
    for row in data:
        if isinstance(row, list) and len(row) >= 2 and isinstance(row[0], str):
            row = {'time_tag': row[0], 'Kp': row[1]}
        if not isinstance(row, dict) or row.get('Kp') in (None, ''):
            continue
        try:
            raw = row['Kp']
            if type(raw) not in (float, int) and not (
                    isinstance(raw, str) and re.fullmatch(r'[0-9]+(?:\.[0-9]+)?', raw.strip())):
                continue
            kp = float(raw)
            tag = str(row['time_tag']).strip()
            if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z?', tag):
                continue
            at = datetime.fromisoformat(tag[:19]).replace(tzinfo=timezone.utc).timestamp() * 1000
        except (TypeError, ValueError, KeyError, OverflowError):
            continue
        item = {'kp': kp, 'at': int(at)}
        if 0 <= kp <= 9 and at <= now + 600000 and now - at < 48 * 3600000 and \
                (best is None or item['at'] > best['at']):
            best = item
    return best


def fetch_kp(now):
    """Direct public NOAA endpoint, a plain GET with nothing attached."""
    with urllib.request.urlopen(urllib.request.Request(KP_URL, headers={'Accept': 'application/json'}),
                                timeout=10) as res:
        body = res.read(KP_MAX_BYTES + 1)
    if len(body) > KP_MAX_BYTES:
        return None
    return parse_kp(body.decode('utf8', 'replace'), now)


def run(now=None, fetch=fetch_kp, on_mac=(sys.platform == 'darwin'), state=STATE,
        cf=CF, account_file=ACCOUNT_FILE, database_file=DATABASE_FILE, hook=None):
    """One minute step. Returns the two written documents."""
    now = int(time.time() * 1000) if now is None else now
    marker_file, cloud_file, sky_file = state / MARKER.name, state / CLOUD_OUT.name, state / SKY_OUT.name
    marker = read_json(marker_file) or {}
    mark = dict(marker)

    def save():
        atomic_json(marker_file, mark)
    previous = read_json(cloud_file) or {}
    saved = marker.get('row')
    saved = valid_row(saved) if saved else None     # last good row, None before the first
    row, cloud_state = saved, 'skipped'
    if now - int(mark.get('cloudAt') or 0) >= CLOUD_EVERY:
        mark.update(cloudAt=now, row=saved)
        save()   # the retained direct read (mark['sky']) stays
        try:
            got = read_pulse(cf, account_file, database_file)
        except (subprocess.SubprocessError, OSError):
            got = None
        if got is None:
            cloud_state = 'failed'
        else:
            row, cloud_state = (got or None), 'read'
            mark.update(row=row)
            save()
    if hook:
        hook('read', row)
    cloud = {'v': 1, 'checked': now}
    if row:
        age = now - row['at']
        cloud.update(status='live' if age < CLOUD_LIVE else 'cached', at=row['at'], ticks=row['ticks'],
                     slot=row['slot'], gaps=row['gaps'])
    else:
        cloud.update(status='offline')
    atomic_json(cloud_file, cloud)

    sky = {'v': 1, 'checked': now}
    # Candidates carry the measurement time only; a read time is kept apart and never emitted.
    candidates = []
    if row and row['kp'] is not None:
        candidates.append({'kp': row['kp'], 'at': row['sky_at'],
                           'live': now - row['at'] < CLOUD_LIVE and now - row['sky_at'] <= SKY_STALE})
    kept = mark.get('sky')
    if isinstance(kept, dict) and type(kept.get('kp')) in (int, float) and 0 <= kept['kp'] <= 9 \
            and isinstance(kept.get('at'), int) and 0 < kept['at'] <= now + 600000 \
            and isinstance(kept.get('read'), int):
        candidates.append({'kp': kept['kp'], 'at': kept['at'], 'live': now - kept['read'] < SKY_FALLBACK_EVERY})
    candidates = [c for c in candidates if now - c['at'] <= SKY_STALE]
    if not any(c['live'] for c in candidates) and on_mac and \
            now - int(mark.get('skyAt') or 0) >= SKY_FALLBACK_EVERY:
        mark.update(skyAt=now)
        save()
        try:
            got = fetch(now)
        except (OSError, ValueError):
            got = None
        if isinstance(got, dict) and type(got.get('kp')) in (int, float) and 0 <= got['kp'] <= 9 \
                and isinstance(got.get('at'), int) and 0 < got['at'] <= now + 600000 \
                and now - got['at'] <= SKY_STALE:
            mark.update(sky={'kp': got['kp'], 'at': got['at'], 'read': now})
            save()
            candidates[:] = [c for c in candidates if c['at'] > got['at']] + [{'kp': got['kp'], 'at': got['at'], 'live': True}]
    if candidates:
        best = max(candidates, key=lambda c: c['at'])            # newest measurement wins
        confirmed = best['live'] or any(c['live'] and best['at'] - c['at'] <= SKY_PERIOD for c in candidates)
        sky.update(status='live' if confirmed else 'cached', kp=best['kp'], at=best['at'])
    else:
        sky.update(status='offline', kp=None, at=0)
    atomic_json(sky_file, sky)
    return {'cloud': cloud, 'sky': sky, 'read': cloud_state}


def selftest():
    """Offline: temp state, a fake cf script, an injected fallback."""
    import shutil
    from datetime import datetime, timezone
    base = Path(tempfile.mkdtemp()) / 'proj'
    state = base / 'state'
    (base.parent / 'electronic-church/state').mkdir(parents=True)
    state.mkdir(parents=True)
    account = base.parent / 'electronic-church/state/waves.json'
    database = state / 'personal-d1.json'
    account.write_text(json.dumps({'account': 'a' * 32, 'other': 1}))
    database.write_text(json.dumps({'database': '11111111-2222-3333-4444-555555555555'}))
    fake = base / 'cf'
    fake.write_text('#!/bin/sh\n[ "$1" = d1 ] && [ "$7" = "' + SQL + '" ] || exit 9\n'
                    '[ "$4$5" = --profiledefault ] || exit 9\n'
                    '[ -n "$CLOUDFLARE_ACCOUNT_ID" ] || exit 8\n'
                    '[ "$(cat ' + str(base / 'mode') + ')" = fail ] && exit 7\n'
                    'printf \'%s\' \'[{"success":true,"results":\'; cat ' + str(base / 'rows') + '; printf \'}]\'\n')
    fake.chmod(0o755)
    (base / 'mode').write_text('ok')
    now = int(datetime(2026, 12, 13, 12, 0, 20, tzinfo=timezone.utc).timestamp() * 1000)
    sky_sample = int(datetime(2026, 12, 13, 3, 0, tzinfo=timezone.utc).timestamp() * 1000)
    live = {'at': now // 300000 * 300000, 'ticks': 7, 'slot': 2, 'kp': None, 'sky_at': 0, 'gaps': 0}
    calls = []

    def fake_fetch(n):
        calls.append(n)
        return parse_kp('["h",["2026-12-13 03:00:00.000",1.7,5,5]]', n)

    def rows(value):
        (base / 'rows').write_text(json.dumps([] if value is None else [dict(value)]))

    def bad(value):
        (base / 'rows').write_text(value)

    common = dict(fetch=fake_fetch, on_mac=True, state=state, cf=str(fake), account_file=account,
                  database_file=database)
    rows(live)
    out = run(now, **common)
    assert out['cloud'] == {'v': 1, 'checked': now, 'status': 'live', 'at': live['at'], 'ticks': 7, 'slot': 2, 'gaps': 0}, out
    assert out['sky'] == {'v': 1, 'checked': now, 'status': 'live', 'kp': 1.7, 'at': sky_sample}, out
    assert read_json(state / 'sky-source.json') == out['sky'] and calls == [now]
    for _ in range(4):                                   # one cf call per 5 minutes
        run(now + 60000, **common)
    assert read_json(state / 'personal-sources.json')['cloudAt'] == now
    later = {'at': now // 300000 * 300000 + 300000, 'ticks': 8, 'slot': 3, 'kp': 2.5,
             'sky_at': now + 300000, 'gaps': 1}
    rows(later)
    out = run(now + 300000, **common)
    assert out['cloud']['status'] == 'live' and out['cloud']['slot'] == 3 and out['cloud']['gaps'] == 1
    assert out['sky']['status'] == 'live' and out['sky']['kp'] == 2.5 and len(calls) == 1
    for i, value in enumerate(('[{"at":1,"ticks":8,"slot":9,"kp":1,"sky_at":0,"gaps":0}]',
                  '[{"at":1,"ticks":8,"slot":1,"kp":"1","sky_at":0,"gaps":0}]',
                  '[{"at":true,"ticks":8,"slot":1,"kp":1,"sky_at":0,"gaps":0}]',
                  'not json', '[{"success":false}]', '[{"success":true,"results":[{},{}]}]')):
        bad(value)
        out = run(now + 900000 + i * 300000, **common)
        assert out['read'] == 'failed' and out['cloud']['at'] == later['at'], (value, out)
    (base / 'mode').write_text('fail')
    out = run(now + 3000000, **common)
    assert out['read'] == 'failed' and out['cloud']['ticks'] == 8, out      # last good row is reused
    out = run(now + 3000001, **common)
    assert out['read'] == 'skipped', out                                   # a failure is throttled too
    database.unlink()
    out = run(now + 3300000, **common)
    assert out['read'] == 'failed' and out['cloud']['status'] == 'cached', out   # no database id: last row kept
    database.write_text('{}')
    out = run(now + 3600000, **common)
    assert out['read'] == 'failed' and out['cloud']['ticks'] == 8, out
    database.write_text(json.dumps({'database': '11111111-2222-3333-4444-555555555555'}))
    (base / 'mode').write_text('ok')
    rows(None)                                           # table without the row
    out = run(now + 3900000, **common)
    assert out['cloud']['status'] == 'offline' and 'ticks' not in out['cloud'], out
    assert out['sky'] == {'v': 1, 'checked': now + 3900000, 'status': 'live', 'kp': 1.7,
                          'at': sky_sample}, out                            # absent: direct read on the Mac
    fresh = dict(live, at=now + 4200000, sky_at=now + 4180000, kp=0.0)
    rows(fresh)
    out = run(now + 4200000, **common)
    assert out['sky'] == {'v': 1, 'checked': now + 4200000, 'status': 'live', 'kp': 0.0,
                          'at': now + 4180000}, out
    out = run(now + 4800000, **common)                   # pulse 10 min old: both cached, newest measurement
    assert out['cloud']['status'] == 'cached' and out['sky']['status'] == 'cached', out
    assert out['sky']['kp'] == 0.0 and out['sky']['at'] == now + 4180000, out
    out = run(now + 4900000, **common)                   # the older direct read cannot confirm it
    assert out['sky'] == {'v': 1, 'checked': now + 4900000, 'status': 'cached', 'kp': 0.0,
                          'at': now + 4180000}, out
    rows(None)
    out = run(now + 5100000, **{k: v for k, v in common.items() if k != 'on_mac'})
    assert out['cloud']['status'] == 'offline' and len(calls) == 3, out
    last = calls[-1]                                     # time of the last direct read (25 min ago)
    assert out['sky'] == {'v': 1, 'checked': now + 5100000, 'status': 'live', 'kp': 1.7,
                          'at': sky_sample}, out               # D1 missing: the direct read persists
    out = run(last + 1700000, **{k: v for k, v in common.items() if k != 'on_mac'})
    assert out['sky']['status'] == 'live' and len(calls) == 3, out
    off = dict(common, on_mac=False)
    out = run(last + 1800000, **off)                     # 30 min: kept as cached, never invented
    assert out['sky'] == {'v': 1, 'checked': last + 1800000, 'status': 'cached', 'kp': 1.7,
                          'at': sky_sample} and len(calls) == 3, out
    out = run(last + 1800001, **common)                  # on the Mac: exactly one new direct read
    assert len(calls) == 4 and calls[-1] == last + 1800001, out
    assert out['sky']['status'] == 'live' and out['sky']['at'] == sky_sample, out
    out = run(last + 1860001, **common)
    assert len(calls) == 4, out                          # never more than one per 30 minutes
    newer = dict(live, at=last + 2100000, sky_at=last + 2050000, kp=4.0)  # D1 has the newer measurement
    rows(newer)
    out = run(last + 2100000, **common)
    assert out['sky'] == {'v': 1, 'checked': last + 2100000, 'status': 'live', 'kp': 4.0,
                          'at': last + 2050000}, out
    out = run(last + 3660000, **off)                     # both sources past 30 min: cached, not a Mac
    assert out['sky'] == {'v': 1, 'checked': last + 3660000, 'status': 'cached', 'kp': 4.0,
                          'at': last + 2050000} and len(calls) == 4, out
    rows(None)
    out = run(last + 3960001, **off)                    # D1 gone again: older direct read, cached
    assert out['sky'] == {'v': 1, 'checked': last + 3960001, 'status': 'cached', 'kp': 1.7,
                          'at': sky_sample}, out
    official = '[{"time_tag":"2026-12-13T06:00:00","Kp":0.0,"a_running":0,"station_count":8}]'
    assert parse_kp(official, now) == {'kp': 0.0, 'at': sky_sample + 3 * 3600000}
    assert parse_kp('[["time_tag","Kp"],["2026-12-13 03:00:00.000",2.3,8,8]]', now)['kp'] == 2.3
    assert parse_kp('[{"time_tag":"2026-12-13T06:00:00","Kp":""}]', now) is None
    assert parse_kp('[["2026-12-13 03:00:00.000",22,8,8]]', now) is None
    assert parse_kp('{"time_tag":"2026-12-13T06:00:00","Kp":1}', now) is None
    shutil.rmtree(base.parent)
    print('personal_sources selftest ok')


def main():
    parser = argparse.ArgumentParser(description='Числовые источники для personal.py')
    parser.add_argument('--selftest', action='store_true', help='offline check')
    args = parser.parse_args()
    if args.selftest:
        selftest()
        return 0
    try:
        run()
    except (OSError, ValueError) as exc:
        print('personal_sources: ' + type(exc).__name__, file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
