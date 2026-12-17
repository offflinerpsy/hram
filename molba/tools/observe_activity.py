"""Three-day prospective Hram activity study. No private text or external actions."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import time
import urllib.request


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
        if not swarm['running']:
            raise ValueError('inactive')
    if not -2 <= now - swarm['updated_at'] <= 100:
        raise ValueError('stale swarm')
    if not -10 <= now - pulse['at']/1000 <= 100 or not -10 <= now - lab['at']/1000 <= 240:
        raise ValueError('stale input')
    return dict(events=swarm['total_events'], rate=swarm['events_60s'],
                workers=swarm['workers'], focus=swarm['money_60s'],
                learned=swarm['learned_uses'], readings=pulse['readings'],
                unique=lab['local']['unique'], used=lab['local']['read'],
                selected=lab['local']['selected'], compared=lab['cloud']['compared'],
                editorAt=lab['cloud']['at'], lag=pulse['lag'])


def advance(prev, current, seconds):
    keys = ('events','learned','readings','unique','used','selected','compared')
    if not prev or not current or not 30 <= seconds <= 150:
        return dict(status='unknown')
    delta = {k:current[k]-prev[k] for k in keys}
    if min(delta.values()) < 0:
        return dict(status='reset')
    expected = prev['nextRate'] * seconds / 60
    return dict(status='observed', delta=delta, expected=round(expected),
                error=round(delta['events']-expected), changed=prev['workers']!=current['workers'])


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
    except (ValueError, OSError, TypeError, KeyError):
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
        current['editorFresh'] = 0 <= now-current['editorAt']/1000 <= 2100
    db.execute('INSERT INTO episodes VALUES(?,?,?)',(now,json.dumps(current),json.dumps(result)))
    db.commit()
    return result['status']


if __name__ == '__main__':
    os.umask(0o077)
    with sqlite3.connect(sys.argv[2]) as conn:
        print(run(Path(sys.argv[1]),conn,int(time.time())))
