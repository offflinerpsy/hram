"""Read-only verification of the private release. Report only safe counters."""
import os
from pathlib import Path
import json, os, time, base64, gzip, hashlib, re, urllib.request, subprocess
from p6_sync import ROOT, CFG, S, fetch
r=ROOT/'state/releases/p8-20261213'
installed=json.loads((r/'installed.json').read_text())
cfg=json.loads(CFG.read_text())
assert cfg['name']=='hram-dashboard-v1'
env={'HOME':str(Path.home()),'PATH':os.environ.get('PATH','/usr/local/bin:/usr/bin:/bin'),'CLOUDFLARE_ACCOUNT_ID':cfg['account']}
proc=subprocess.run(['cf','d1','query',cfg['database'],'--profile','default','--sql','select name,at,body from current'],cwd='/',env=env,capture_output=True,timeout=7)
if proc.returncode: raise RuntimeError('cf exit '+str(proc.returncode))
rows=json.loads(proc.stdout)
if isinstance(rows,list): rows=rows[0]
rows=rows['results']
raw={x['name']:gzip.decompress(base64.b64decode(x['body'])) for x in rows}
live=urllib.request.urlopen('http://127.0.0.1:7788/',timeout=2).read()
local=fetch('state')
mem=fetch('memory')
s={k:json.loads(v) for k,v in raw.items() if k!='ui'}
id7=s['memory'].get('identity',{})
stamps=[x['at'] for x in rows if x['name']!='ui']
last=int(time.time()*1000)
before=installed['before']
sensitive=json.loads((ROOT/'data/people.json').read_text())['people']['alex']['birth']
# Old spellings in the replacement regexes inside scripts are deliberate.
alltext='\n'.join(v.decode('utf8') for k,v in raw.items() if k!='ui')+'\n'+re.sub('<script[^>]*>.*?</script>','',live.decode('utf8'),flags=re.S)
facts=dict(pageMatch=raw['ui']==live and hashlib.sha256(live).hexdigest()==installed['files']['index.html'],
    fresh=len(set(stamps))==1 and 0<=last-min(stamps)<100000 and len(stamps)==7,
    syncedProfile=id7.get('verified') is True and mem.get('identity',{}).get('verified') is True and id7.get('name')=='Алексей' and id7.get('life')==8,
    localName=local.get('owner')=='Алексея' and 'Алексея' in local['intent'],
    oldNameAbsent=not re.search(r'(?<![А-Яа-яёЁ])Алекс(?:[аa])?(?![А-Яа-яёЁ])',alltext),
    noBirthData=all(str(sensitive[k]) not in alltext for k in ['date','lat','lon','place'] if k in sensitive and len(str(sensitive[k]))>6) and '"time_local"' not in alltext,
    sameSession=local['session']==s['state']['session']==before['session'] and local['startedAt']==before['startedAt'],
    running=local['tick']>before['tick'] and local['totalRites']>=before['totalRites'],
    targets=len(s['people'])==100 and len(s['state']['clans'])==10 and len(s['p4']['plan']['hours'])==48)
series=s['memory'].get('series8',{})
nodes=s['swarm']['network']
facts.update(program=series.get('programs')==262144 and len(series.get('sequence',[]))==16 and series.get('loss',100)<=series.get('base',-1) and 0<=last-series.get('at',0)<230000,
localProgram=len(mem.get("series8",{}).get('sequence',[]))==16,cloudSize=s['p4']['cloud']['size']==4194304 and s['p4']['cloud']['status']=='live',
sameNodes=all(nodes[k]['workers']==installed['nodes'][k]['workers'] and nodes[k]['status']=='live' for k in ('mac','linux')))
report=dict(at=last,slot=series.get('at'),loss=series.get('loss'),old=series.get('base'),macWorkers=nodes['mac']['workers'],macCpu=nodes['mac'].get('cpu'),macMemory=nodes['mac'].get('mib'),runs=s['p5']['cloud']['runs'],today=s['p5']['cloud']['todayMicros'],ageSec=round((last-min(stamps))/1000),people=len(s['people']),windows=len(s['p4']['plan']['hours']),ticks=local['tick']-before['tick'],checks=facts)
print(report)
(r/'verification.json').write_text(json.dumps(report))
assert all(facts.values())
