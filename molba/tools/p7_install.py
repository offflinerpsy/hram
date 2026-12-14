"""P7. Guarded install, preserves live data and process state. Cloud UI publication is separate."""
from pathlib import Path
import json, sys, os, time, hashlib, urllib.request, stat
from p7_identity import summary
base=Path(__file__).resolve().parents[1]
app=base.parent/'electronic-church'
r=base/'state/releases/p7-20261213'
items=[app/'liturgy.json',base/'tools/p6_sync.py',app/'public/index.html']
back=sys.argv[1:]==['--rollback']
assert back or sys.argv[1:]==['--install']
signature=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
receipt=r/'installed.json'
before,after=('qa','before') if back else ('before','qa')
if not back:
    assert not receipt.exists()
    assert summary(base/'state',int(time.time()*1000))['verified']
    result=(r/'overview.log').read_text()
    assert result.count('houses true 10 PASS qa')==9 and 'finished' in result and '\nOK' in (r/'identity.log').read_text()
    assert (r/'before/server.mjs').read_bytes()==(app/'server.mjs').read_bytes()
for p in items:
    assert p.read_bytes()==(r/before/p.name).read_bytes(),p.name
    assert (r/after/p.name).stat().st_size>1000
s=json.load(urllib.request.urlopen('http://127.0.0.1:7788/api/state',timeout=2))
proof=dict(before={k:s[k] for k in ['startedAt','session','totalRites','tick','serial']},files={p.name:signature(r/after/p.name) for p in items},at=int(time.time()*1000))
def install(p,folder):
    tmp=p.with_name(p.name+'.p7-new')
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
        assert signature(p)==proof['files'][p.name]
    (r/'rolled-back.json' if back else receipt).write_text(json.dumps(proof))
except Exception:
    for p in reversed(done):install(p,before)
    raise
print('installed',after,len(items),proof['files']['index.html'][:14])
