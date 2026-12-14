from pathlib import Path
r=Path('backups10/runbook.py').read_text()
def replace(a,b):
 global r
 assert r.count(a)==1,a
 r=r.replace(a,b)
replace('def run():',Path('dp10.py').read_text()+'\ndef run():')
replace(" if get('latest.json').get('at',0)>=o['at']:print('Already rendered');return", """ previous=get('latest.json')
 audit=previous.get('at',0)>=o['at']
 if audit and previous.get('solver')=='held-karp':print('Already rendered');return""")
replace(" put('order.json',rr)", """ baseline=current
 edges=[[int(round(sim[i][j]*1000000))+600000*int(topics[i]==topics[j])+1500000*int(texts[i]==texts[j]) for j in range(16)] for i in range(16)]
 candidate=exact(edges)
 assert sorted(candidate)==list(range(16))
 candidate_score=loss(candidate)
 assert candidate_score<=baseline+1e-5
 if candidate_score<baseline-1e-8:seq=candidate
 current=loss(seq)
 rr.update(final=round(current,6),order=seq,solver='held-karp',baseline=round(baseline,6),audit=audit)
 print('held-karp',rr['baseline'],rr['final'],audit,flush=True)
 put('analysis/'+str(o['at'])+'.json',rr)
 put('analysis/latest.json',rr)
 if audit:return
 put('order.json',rr)""")
replace(" rr.update(path=path,", " rr.update(characters=sum(len(v) for v in texts),path=path,")
compile(r,'runbook10','exec')
Path('runbook10.py').write_text(r)
p=Path('publish.py').read_text().replace("pathlib.Path('runbook.py')","pathlib.Path('runbook10.py')").replace("'state/job'","'state/orderjob10'")
assert "  r=req(run+ver" in p
p=p.replace("  r=req(run+ver","""  actual=req(run+'/content'+ver,raw=True).decode('utf-8-sig').strip().replace('\\r','')
  expect=pathlib.Path('backups10/runbook.py').read_text().replace('SPEECH_ID',speech).strip()
  assert actual==expect,'different live worker'
  r=req(run+ver""")
Path('publish_order10.py').write_text(p)
Path('order_check10.py').write_text(Path('research_check.py').read_text().replace('bookjob10','orderjob10'))
