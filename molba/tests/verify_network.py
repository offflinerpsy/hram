"""Short read-only audit of real scheduled waves. No private payload is printed."""
import json
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter


def get(route):
    with urllib.request.urlopen('http://127.0.0.1:7788/api/' + route, timeout=3) as r:
        return json.load(r)


def counts(state):
    return {p['id']: p['count'] for clan in state['clans'] for p in clan['shamans']}


def council(old, new):
    # Councils have independent timers, and the hourly tick also calls a chief.
    # Each edict increments that one resident in addition to any scheduled rite.
    n = new['edicts'] - old['edicts']
    assert n >= 0
    if not n:
        return []
    prior = {(e['ts'], e.get('actor')) for e in old['feed'] if e['type'] == 'edict'}
    items = [e for e in new['feed'] if e['type'] == 'edict'
             and (e['ts'], e.get('actor')) not in prior]
    assert len(items) == n
    return items


def observe(seconds):
    end=time.monotonic()+seconds
    session=get('state')['session']
    observed=0
    while time.monotonic()<end:
        old=get('state')
        assert old['session']==session
        nxt=old['city']['next']
        if not nxt.get('at') or nxt['at']-old['now']<2500:
            time.sleep(2)
            continue
        wait=(nxt['at']-old['now'])/1000
        if wait>end-time.monotonic():
            break
        before=get('swarm')
        kind=nxt['kind']
        ids=set(nxt['ids'])
        assert len(ids)=={'japa':27,'resonance':100,'wave':4}[kind]
        prior=counts(old)
        assert len(prior)==100
        time.sleep(max(0,wait-.3))
        active=set()
        limit=time.monotonic()+40
        while time.monotonic()<limit:
            new=get('state')
            assert new['session']==session
            active.update(x['id'] for x in new['city']['jobs'] if x['kind']=='rite')
            if new['tick']>old['tick'] and new['city']['next'].get('at'):
                break
            time.sleep(.42)
        else:
            raise AssertionError('no completed tick in time')
        after=get('swarm')
        assert new['tick']==old['tick']+1
        total=counts(new)
        edicts=council(old,new)
        extra=Counter(e['actor'] for e in edicts)
        assert set(extra) <= prior.keys()
        assert new['totalRites']-old['totalRites']==len(ids)+len(edicts)
        assert all(total[k]==v+int(k in ids)+extra[k] for k,v in prior.items())
        if kind!='resonance':
            assert active==ids
        assert new['resonances']==old['resonances']+int(kind=='resonance')
        relevant=[e for e in new['feed'] if e['type']==('resonance' if kind=='resonance' else 'rite')
                  and e['ts']>=nxt['at']-100]
        assert len(relevant)==(1 if kind=='resonance' else len(ids))
        planned=all(e.get('order')=='d1' for e in relevant)
        assert after['orders']['total']==before['orders']['total']+int(kind=='wave')
        assert after['orders']['cloud']==before['orders']['cloud']+int(planned)
        assert after['cloud']['completed']==before['cloud']['completed']+int(planned)
        assert not planned or kind=='wave'
        for key in ids | set(extra):
            member=get('participant?id='+urllib.parse.quote(key,safe=''))
            record=member['person']
            assert member['session']==session and record['id']==key and record['count']==total[key]
            expected=[e for e in edicts if e['actor']==key]
            if key in ids:
                expected.append(next(e for e in relevant if kind=='resonance' or e.get('actor')==key))
            for event in expected:
                assert any(all(entry.get(k)==event.get(k) for k in ['ts','text','type','rite','order'])
                           for entry in record['recent'])
        observed+=1
        print(json.dumps(dict(at=new['now'], session=session, kind=kind, tick=new['tick'],
                              active=len(active), histories=len(ids), edicts=len(edicts), total=new['totalRites'],
                              cloud=planned, denominator=after['orders']['total'], linked=after['network']['linked'],
                              phase=after['network']['reason'], saved=after['journalOK'])),flush=True)
        if kind=='resonance':
            return
    if not observed:
        raise AssertionError('no complete scheduled wave within the observation interval')


if __name__=='__main__':
    seconds=int(sys.argv[1]) if len(sys.argv)>1 else 90
    assert __debug__ and 1<=seconds<=3700
    observe(seconds)
