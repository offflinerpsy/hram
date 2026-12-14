"""Read the legacy temple's final idle snapshot. No writes or process control."""
import re
from collections import deque
from datetime import datetime


def roster(state, config):
    """Get the exact old server IDs, including chiefs and duplicate names in other houses."""
    if len(state['clans']) != len(config['clans']):
        raise ValueError('Roster shape changed')
    rows = {}
    for clan, definition in zip(state['clans'], config['clans']):
        if clan['name'] != definition['name'] or clan['chief'] != definition['chief']:
            raise ValueError('Coven changed')
        for person in clan['shamans']:
            name = person['name']
            key = (clan['name'], name)
            if key in rows or person['chief'] != (name == clan['chief']):
                raise ValueError('Ambiguous chief or duplicate identity')
            uid = definition['id'] + ('-chief' if person['chief'] else ':' + name)
            rows[key] = {**person, 'id': uid}
    if len({p['id'] for p in rows.values()}) != len(rows):
        raise ValueError('Duplicate IDs')
    if sum(p['count'] for p in rows.values()) != state['totalRites']:
        raise ValueError('Counters do not match')
    return rows


def next_index(state, config, rows):
    """The old oracle finished out of order. A whole wave is a contiguous circular set."""
    ids = [key for key, person in rows.items() if not person['chief']]
    if not state['tick']:
        return 0
    latest = [e for e in state['feed'] if e['type'] in ('rite', 'resonance')]
    if not latest or latest[-1]['type'] == 'resonance':
        raise ValueError('Wait for the next regular wave')
    size = 27 if state['tick'] % 108 == 0 else config['resonance']['waveSize']
    wave = latest[-size:]
    if len(wave) != size or any(e['type'] != 'rite' for e in wave):
        raise ValueError('Incomplete wave')
    positions = {ids.index((e['clan'], e['shaman'])) for e in wave}
    after = {(index + 1) % len(ids) for index in positions} - positions
    if len(positions) != size or len(after) != 1:
        raise ValueError('Last wave has gaps')
    return after.pop()


PREFIX = re.compile(r'^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z) \[(rite|edict|resonance)\] ([^\n]+?) :: ')


def prior_marks(state, config, rows, lines):
    """Recover only allowlisted time/title metadata before the public feed. No log bodies."""
    titles = [r['name'] for r in config['rites']]
    labels = {}
    history = {p['id']: deque(maxlen=6) for p in rows.values()}
    for (house, name), person in rows.items():
        kinds = ['Совет ковена', 'Указ после Резонанса'] if person['chief'] else titles
        event = 'edict' if person['chief'] else 'rite'
        for title in kinds:
            labels[(event, f'{house} {name} {title}')] = (person['id'], title)
    oldest = min((e['ts'] for e in state['feed']), default=0)
    for line in lines:
        match = PREFIX.match(line)
        if not match:
            continue
        date, kind, label = match.groups()
        try:
            ts = round(datetime.fromisoformat(date[:-1]+'+00:00').timestamp()*1000)
        except ValueError:
            continue
        if not state['startedAt'] <= ts < oldest:
            continue
        if kind == 'resonance' and label == '  Великий Резонанс':
            targets, title = history.keys(), 'Великий Резонанс'
        elif (kind, label) in labels:
            uid, title = labels[(kind, label)]
            targets = [uid]
        else:
            continue
        for uid in targets:
            history[uid].append(dict(type=kind, ts=ts, rite=title, text='', source='archive'))
    return {uid: list(entries) for uid, entries in history.items() if entries}


def migrate(state, config, lines=()):
    if state.get('oracleQueue') != 0 or 'session' in state:
        raise ValueError('Expected idle legacy server')
    rows = roster(state, config)
    return dict(startedAt=state['startedAt'], totalRites=state['totalRites'],
                feed=state['feed'][-150:], tick=state['tick'],
                waveCursor=next_index(state, config, rows),
                lastRiteAt={p['id']: p['lastRiteAt'] for p in rows.values()},
                recent=prior_marks(state, config, rows, lines))
