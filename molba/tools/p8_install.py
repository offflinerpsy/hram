from pathlib import Path
import json,sys,os,time,hashlib,urllib.request,stat
base=Path(__file__).resolve().parents[1]
r=base/'state/releases/p8-20261213'
app=base.parent/'electronic-church'
items=[base/'tools/p5_cycle.py',base/'tools/p6_sync.py',app/'public/index.html']
rollback=sys.argv[1:]==['--rollback']
assert rollback or sys.argv[1:]==['--install']
before,after=('qa','before') if rollback else ('before','qa')
if not rollback:
    assert not (r/'installed.json').exists()
    for w in (390,320,1440):assert ('PASS qa '+str(w)) in (r/f'qa-{w}.log').read_text()
    assert 'fail 0' in (r/'worker.log').read_text()
for p in items:
    assert p.read_bytes()==(r/before/p.name).read_bytes()
    assert (r/after/p.name).stat().st_size>1000
def get(k):
    return json.load(urllib.request.urlopen('http://127.0.0.1:7788/api/'+k,timeout=1))
s=get('state');network=get('swarm')['network']
proof={'before':{k:s[k] for k in ['startedAt','session','totalRites','tick','serial']},'at':int(time.time()*1000),'nodes':{k:{q:network[k].get(q) for q in ('workers','cpu','mib','status','rate')} for k in ['mac','linux']},'files':{}}
def install(p,folder):
    tmp=p.with_name(p.name+'.p8-new')
    with tmp.open('xb') as f:
        f.write((r/folder/p.name).read_bytes())
        os.fchmod(f.fileno(),stat.S_IMODE(p.stat().st_mode))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp,p)
done=[]
try:
    for p in items:
        install(p,after)
        done.append(p)
        proof['files'][p.name]=hashlib.sha256(p.read_bytes()).hexdigest()
        assert p.read_bytes()==(r/after/p.name).read_bytes()
    (r/'rolled-back.json' if rollback else r/'installed.json').write_text(json.dumps(proof))
except Exception:
    for p in reversed(done):install(p,before)
    raise
print('installed',after,proof['files']['index.html'][:12],proof['nodes'])
