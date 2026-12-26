"""Three-day prospective Hram activity study. No private text or external actions."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import urllib.request


def count(value):
    if type(value) is not int or not 0 <= value <= 2**53 - 1:
        raise ValueError('invalid counter')
    return value


def sample(root, now):
    def read(name):
        return json.loads((root / (name + '.json')).read_text(encoding='utf8'))
    if str(root)=='loopback':
        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *args):
                return None
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)
        def fetch(key):
            with client.open('http://127.0.0.1:7788/api/'+key,timeout=2) as response:
                return json.loads(response.read(512000))
        swarm, lab = fetch('swarm'), fetch('p5')
        pulse = swarm['network']['mac']
        if pulse['status'] != 'live' or swarm['status'] != 'live':
            raise ValueError('inactive')
    else:
        swarm, lab, pulse = read('swarm'), read('p5'), read('pulse')
        if swarm['running'] is not True or count(pulse['online']) != 1:
            raise ValueError('inactive')
    if not -2 <= now - swarm['updated_at'] <= 15:
        raise ValueError('stale swarm')
    if not -1 <= now - count(pulse['at'])/1000 <= 15 or not -10 <= now - count(lab['at'])/1000 <= 240:
        raise ValueError('stale input')
    # Both files are emitted from one telemetry snapshot. A read during
    # publication can mix generations, even when both timestamps are fresh.
    if (int(swarm['updated_at'] * 1000) != pulse['at']
            or not 0 < count(pulse['started']) <= pulse['at']
            or count(pulse['lifetime']) != count(swarm['total_events'])
            or count(pulse['workers']) != count(swarm['workers'])
            or not 0 < swarm['workers'] <= 10000
            or not count(swarm['money_60s']) <= count(swarm['events_60s']) <= swarm['total_events']
            or count(pulse['readings']) > swarm['total_events']
            or count(swarm['learned_uses']) > swarm['total_events']):
        raise ValueError('inconsistent snapshot')
    editor = lab['cloud']
    editor_at = count(editor['at']) if editor else None
    fresh = bool(editor and editor.get('synced') is True and 0 <= now-editor_at/1000 < 2100)
    return dict(events=swarm['total_events'], rate=swarm['events_60s'], observedAt=pulse['at'],
                workers=swarm['workers'], focus=swarm['money_60s'], started=pulse['started'],
                learned=swarm['learned_uses'], readings=pulse['readings'],
                unique=count(lab['local']['unique']), used=count(lab['local']['read']),
                selected=count(lab['local']['selected']), lag=count(pulse['lag']),
                compared=count(editor['compared']) if fresh else None,
                editorAt=editor_at, editorFresh=fresh)


def advance(prev, current, seconds):
    keys = ('events','learned','readings','unique','used','selected')
    if not prev or not current or 'observedAt' not in prev or not 30 <= seconds <= 150:
        return dict(status='unknown')
    if prev['started'] != current['started']:
        return dict(status='reset')
    delta = {k:current[k]-prev[k] for k in keys}
    if prev['editorFresh'] and current['editorFresh']:
        delta['compared'] = current['compared'] - prev['compared']
    if min(delta.values()) < 0:
        return dict(status='reset')
    delta.setdefault('compared', None)
    elapsed_ms = current['observedAt'] - prev['observedAt']
    if elapsed_ms <= 0:
        return dict(status='unknown')
    expected = round(prev['nextRate'] * elapsed_ms / 60000)
    return dict(status='observed', delta=delta, expected=expected,
                error=delta['events']-expected, changed=prev['workers']!=current['workers'])


def run(root, db, now):
    db.execute('CREATE TABLE IF NOT EXISTS episodes(t INTEGER PRIMARY KEY, observation TEXT, result TEXT)')
    first = db.execute('SELECT min(t) FROM episodes').fetchone()[0]
    if first is not None and now > first + 259200:
        return 'complete'
    last = db.execute('SELECT t,observation FROM episodes ORDER BY t DESC LIMIT 1').fetchone()
    if last and now-last[0] < 30:
        return 'duplicate'
    try:
        current = sample(root, now)
    except (ValueError, OSError, TypeError, KeyError, AttributeError, OverflowError):
        current = {}
    prev = json.loads(last[1]) if last else {}
    dt = now-last[0] if last else 0
    result = advance(prev, current, dt)
    if current:
        rate = current['rate']
        if result['status']=='observed' and not result['changed']:
            rate = .6*rate + .4*prev['nextRate']
        current['nextRate'] = round(rate,2)
        current['nextAt'] = now+60
    db.execute('INSERT INTO episodes VALUES(?,?,?)',(now,json.dumps(current),json.dumps(result)))
    db.commit()
    return result['status']


if __name__ == '__main__':
    os.umask(0o077)
    with sqlite3.connect(sys.argv[2]) as conn:
        print(run(Path(sys.argv[1]),conn,int(time.time())))
