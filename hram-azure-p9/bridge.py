from base import *
import re,math,fcntl
D=pathlib.Path('state')
lock=open(D/'ingest.lock','a')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
now=datetime.datetime.now(datetime.timezone.utc)
if now.date()>=datetime.date(2027,2,13):print('window ended');sys.exit()
def save(name,o):
 path=D/name
 t=path.with_suffix('.writing')
 t.write_bytes(js(o))
 t.replace(path)
def stored(name):
 try:return json.loads((D/name).read_text())
 except Exception:return {}
def hdr(**other):
 from email.utils import formatdate
 return {'x-ms-version':'2023-11-03','x-ms-date':formatdate(usegmt=True),**other}
def transfer():
 src=stored('feed.json').get('at',0)
 last=stored('receipt.json').get('at',0)
 audio=stored('audio.json').get('at',0)
 if audio and audio>=last and src//10800000<=last//10800000:return
 b=tok('https://storage.azure.com')
 try:
  a=req(blob+'latest.json',token=b,headers=hdr())
  if isinstance(a.get('at'),int) and a['at']>stored('audio.json').get('at',0) and re.fullmatch(r'voice/[0-9]{13}\.mp3',a['path']):
   x=req(blob+a['path'],token=b,headers=hdr(),raw=True)
   assert 10000<len(x)<4000000 and hashlib.sha256(x).hexdigest()==a['sha256']
   (D/'voice.new').write_bytes(x);(D/'voice.new').replace(D/'voice.mp3')
   save('audio.json',a)
   print('verified audio',len(x))
 except Fail as e:
  if not str(e).startswith('404'):raise
 o=stored('feed.json')
 if not o or not -20<time.time()-o['at']/1000<3*3600:print('No fresh feed');return
 last=stored('receipt.json')
 slot=o['at']//10800000
 if last.get('at',0)//10800000>=slot:return
 lines=o['sequence']
 assert len(lines)==16 and len(set(i['topic'] for i in lines))==5
 assert all(re.fullmatch('Я [а-яё ,‐–—-]{25,130}',i['text']) and i['topic'] in {'reserve','business_offer','windfall','money_surprise','debt_relief'} for i in lines)
 texts=[i['text'] for i in lines]
 unique=list(dict.fromkeys(texts))
 key=hashlib.sha256(js(texts)).hexdigest()
 if key==last.get('hash'):return
 tmp=stored('pending.json')
 if tmp.get('hash')==key:
  v=tmp['matrix']
 else:
  ct=tok('https://cognitiveservices.azure.com')
  res=req('https://hram-openai-example.openai.azure.com/openai/deployments/text-embedding-3-large/embeddings?api-version=2024-10-21','POST',dict(input=unique,dimensions=256),ct)
  from index10 import usage
  usage('series',res['usage']['prompt_tokens'])
  vec={unique[z['index']]:z['embedding'] for z in res['data']}
  assert len(vec)==len(unique) and all(len(z)==256 for z in vec.values())
  v=[[round(sum(x*y for x,y in zip(vec[a],vec[c]))/(math.sqrt(sum(x*x for x in vec[a]))*math.sqrt(sum(y*y for y in vec[c]))),6) for a in texts] for c in texts]
  save('pending.json',dict(hash=key,matrix=v))
 print('embeddings',len(unique))
 source=datetime.datetime.fromtimestamp(o['at']/1000,datetime.timezone.utc)
 best=max((v[i][j] for i in range(16) for j in range(i) if texts[i]!=texts[j]),default=0.)
 metrics=dict(id=str(o['at']),utc=source.strftime('%Y-%m-%dT%H:%M:%SZ'),uniq=len(unique),topics=5,repetitions=16-len(unique),closest=best,tags=['series','duplicate' if len(unique)<16 else 'unique','similar' if best>.84 else 'diverse'])
 t=tok('https://search.azure.com')
 z=req(srch+'/indexes/'+idx+'/docs/index?api-version=2025-09-01','POST',{'value':[{'@search.action':'mergeOrUpload',**metrics}]},t)
 assert z['value'][0]['status']
 print('index',z['value'][0]['statusCode'])
 payload=dict(at=o['at'],texts=texts,topics=[i['topic'] for i in lines],similarity=v)
 req(blob+'input.json','PUT',payload,b,hdr(**{'x-ms-blob-type':'BlockBlob'}))
 save('receipt.json',dict(at=o['at'],hash=key,unique=len(unique),maxCos=best,indexed=True,ready=True))
 print('blob ready',o['at'])
if __name__=='__main__':
 try:transfer()
 except Exception as e:
  save('error.json',dict(at=int(time.time()*1000),code=type(e).__name__))
  print(type(e).__name__,str(e)[:165]);sys.exit(1)
