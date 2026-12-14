from base import *
from email.utils import formatdate
from collections import Counter
import re,math,fcntl
S=pathlib.Path('state')
Q={'wording':'self affirmation positive self statements relative benefits and drawbacks','spacing':'distributed practice spaced repetition intervals retention recall','music':'music listening sleep relaxation randomized systematic review','rhythm':'binaural beats brain entrainment randomized control systematic review'}
def write(name,obj):
 p=S/name;t=p.with_suffix('.new');t.write_bytes(js(obj));t.replace(p)
def read(name):
 try:return json.loads((S/name).read_text())
 except FileNotFoundError:return {}
def headers():return {'x-ms-version':'2023-11-03','x-ms-date':formatdate(usegmt=True)}
def usage(what,count):
 with (S/'tokens10.jsonl').open('ab') as f:f.write(js({'time':time.time(),'task':what,'prompt':int(count)})+b'\n')
def setup(t):
 a=srch+'/indexes/'+idx+'?api-version=2025-09-01'
 sc=req(a,token=t); fields=sc['fields']
 if any(v['name']=='paperVector' for v in fields):return
 assert [v['name'] for v in fields]==['id','utc','uniq','topics','repetitions','closest','tags']
 assert not (sc.get('vectorSearch') or {}).get('profiles')
 write('prior-schema10.json',sc)
 etag=sc.pop('@odata.etag');sc.pop('@odata.context',None)
 fields.extend([dict(name='paperTitle',type='Edm.String',searchable=True),dict(name='paperSubject',type='Edm.String',filterable=True),dict(name='paperYear',type='Edm.Int32',sortable=True,filterable=True),dict(name='paperVector',type='Collection(Edm.Single)',searchable=True,dimensions=256,vectorSearchProfile='paper-profile',retrievable=False)])
 sc['vectorSearch']={'algorithms':[dict(name='paper-knn',kind='exhaustiveKnn',exhaustiveKnnParameters={'metric':'cosine'})],'profiles':[dict(name='paper-profile',algorithm='paper-knn')]}
 req(a,'PUT',sc,t,{'If-Match':etag});o=req(a,token=t);assert any(f['name']=='paperVector' for f in o['fields']);print('fields',len(o['fields']))
def emb(d):
 cache=read('paper-vectors10.json')
 keys={k:hashlib.sha256(s.encode()).hexdigest() for k,s in d.items()}
 missing=[k for k in d if keys[k] not in cache]
 if missing:
  ct=tok('https://cognitiveservices.azure.com')
  for block in range(0,len(missing),24):
   sub=missing[block:block+24]
   res=req('https://hram-openai-example.openai.azure.com/openai/deployments/text-embedding-3-large/embeddings?api-version=2024-10-21','POST',dict(input=[d[k] for k in sub],dimensions=256),ct)
   assert len(res['data'])==len(sub)
   for v in res['data']:
    em=v['embedding'];assert len(em)==256 and all(math.isfinite(x) for x in em)
    cache[keys[sub[v['index']]]]=em
   write('paper-vectors10.json',cache)
   usage('literature',res['usage']['prompt_tokens'])
 print('vectors new',len(missing),'cached',len(d)-len(missing))
 return {k:cache[v] for k,v in keys.items()}
def go():
 if datetime.datetime.now(datetime.timezone.utc).date()>=datetime.date(2027,2,13):return
 b=tok('https://storage.azure.com')
 pub=req(blob+'library/latest.json',token=b,headers=headers())
 now=time.time()
 assert -20<now-pub['at']/1000<86400*2
 records={p['id']:p for p in pub['records']}
 assert len(records) in range(5,110) and all(re.fullmatch('[0-9]{5,10}',k) and v['topic'] in Q and 2<len(v['title'])<=400 for k,v in records.items())
 older=read('research10.json')
 if pub['at']==older.get('at') and '--verify' not in sys.argv:print('up to date');return
 t=tok('https://search.azure.com')
 setup(t)
 docs=srch+'/indexes/'+idx+'/docs/'
 v=emb({**Q,**{k:p['title'] for k,p in records.items()}})
 old={p['id']:p for p in older.get('records',[])}
 updated=[{'@search.action':'mergeOrUpload','id':'pm'+k,'paperTitle':p['title'],'paperSubject':p['topic'],'paperYear':p['year'],'paperVector':v[k],'tags':['pubmed',p['topic'],p['kind']]} for k,p in records.items() if p!=old.get(k)]
 if updated:
  resp=req(docs+'index?api-version=2025-09-01','POST',dict(value=updated),t)
  assert len(resp['value'])==len(updated) and all(i['status'] for i in resp['value'])
  print('added',len(updated));time.sleep(3)
 def query(k):
  p=dict(search=Q[k],searchFields='paperTitle',filter="paperSubject eq '"+k+"'",vectorQueries=[dict(kind='vector',vector=v[k],fields='paperVector',k=32)],select='id',top=36)
  for i in range(4):
   r=req(docs+'search?api-version=2025-09-01','POST',p,t)
   ranked=[a['id'][2:] for a in r['value'] if a['id'][2:] in records and records[a['id'][2:]]['topic']==k]
   if set(ranked)=={p['id'] for p in records.values() if p['topic']==k}:return ranked
   time.sleep(2)
  raise ValueError('incomplete query '+k)
 rank={k:query(k) for k in Q}
 removed=[{'@search.action':'delete','id':'pm'+k} for k in old.keys()-records.keys() if re.fullmatch('[0-9]{5,10}',k)]
 if removed:
  resp=req(docs+'index?api-version=2025-09-01','POST',dict(value=removed),t)
  assert all(x['status'] for x in resp['value'])
 summary={'at':pub['at'],'indexed':int(time.time()*1000),'records':pub['records'],'rank':rank,'added':len(set(records)-set(old))}
 req(blob+'library/ranked.json','PUT',summary,b,{**headers(),'x-ms-blob-type':'BlockBlob'})
 write('research10.json',summary)
 print('verified hybrid',len(records),{k:len(r) for k,r in rank.items()})
if __name__=='__main__':
 with (S/'research10.lock').open('a') as lock:
  fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);go()
