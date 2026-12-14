"""Project memory projection. Only bibliographic metadata and scalar sequence metrics."""
import json,re
from pathlib import Path
def attach(m):
 d=Path(__file__).resolve().parents[2]/'hram-azure-p9/state'
 def read(n):return json.loads((d/n).read_text())
 try:
  data=read('research10.json')
  rows=data['records'];assert len(rows)<110 and len(data['rank'])==4
  assert all(re.fullmatch('[0-9]{5,10}',e['id']) for e in rows)
  m['papers10']={'at':data['at'],'rank':data['rank'],'records':[{k:e[k] for k in ('id','title','kind','year','journal','topic')} for e in rows]}
 except (KeyError,ValueError,AssertionError,OSError,TypeError):pass
 try:
  tests=[read('comparison10.json'),read('audio.json')]
  q=max([r for r in tests if r.get('solver')=='held-karp'],key=lambda a:a['at'])
  assert q['final']<=q['baseline']+0.00001 and q['baseline']<=q['original']+0.00001
  m['test10']={k:q[k] for k in ('at','original','baseline','final','audit')}
 except (KeyError,ValueError,AssertionError,OSError,TypeError):pass
