from pathlib import Path
import sys,time,json,urllib.request,copy,importlib.util
r=Path('state/releases/p8-20261213')
sys.path.insert(0,str(Path('tools').resolve()))
import p4_cycle as core
spec=importlib.util.spec_from_file_location('p5_staging',r/'qa/p5_cycle.py')
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
core.SQL=p.SQL
raw=core.read_cloud()
now=int(time.time()*1000)
s=p.program8(raw)
assert s and now-s['at']<180000
assert core.validate(raw,now)['size']==4194304
assert p.editorial(raw['editor'],now)['runs']>0
for bad in ('[]','null','{}','[{"text":"<i>"}]','invalid',None):assert p.program8(dict(raw,program=bad))==None
x=json.loads(raw['program']);x[1]['text']='<script>'
assert p.program8(dict(raw,program=json.dumps(x))) is None
m=json.load(urllib.request.urlopen("http://127.0.0.1:7788/api/memory",timeout=1))
m['series8']=s
(r/'qa/memory.json').write_text(json.dumps(m))
print('series',s['at'],s['unique'],s['base'],s['loss'],len(s['sequence']),'rows JSON',len(json.dumps(raw).encode()))
print('PASS P8 live D1 and legacy validators')
