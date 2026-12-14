import os,time,json,urllib.request as http,urllib.error as err,hashlib,datetime,math,re
from email.utils import formatdate
blob='https://hramstorageexample.blob.core.windows.net/series/'
def token(scope):
 u=os.environ['IDENTITY_ENDPOINT']+'?resource='+scope
 h={'X-IDENTITY-HEADER':os.environ['IDENTITY_HEADER'],'Metadata':'True'}
 return json.load(http.urlopen(http.Request(u,headers=h),timeout=15))['access_token']
def call(url,h,data=None):
 try:
  with http.urlopen(http.Request(url,headers=h,data=data,method='PUT' if data is not None and url.startswith(blob) else None),timeout=45) as r:
   return r.read()
 except err.HTTPError as e:
  print('request',url.split('/')[2],e.code,str(e.headers.get('x-ms-error-code','')),flush=True)
  raise
def get(path):
 try:return json.loads(call(blob+path,headers()))
 except err.HTTPError as e:
  if e.code==404:return {}
  raise
def headers():return {'Authorization':'Bearer '+b,'x-ms-version':'2023-11-03','x-ms-date':formatdate(usegmt=True)}
def put(path,data,ct='application/json'):
 h=headers();h.update({'x-ms-blob-type':'BlockBlob','Content-Type':ct})
 call(blob+path,h,data if isinstance(data,bytes) else json.dumps(data).encode())
def exact(cost):
 # Held-Karp. State (mask,last) is the minimum over every starting position.
 from array import array
 n=len(cost)
 assert 1<=n<=16 and all(len(r)==n for r in cost)
 size=1<<n
 dist=array('i',[2147483647])*(size*n)
 prev=bytearray([255])*(size*n)
 for mask in range(1,size):
  remaining=mask
  while remaining:
   bit=remaining&-remaining;remaining-=bit
   last=bit.bit_length()-1;sub=mask^bit;key=n*mask+last
   if not sub:dist[key]=0;continue
   q=sub;base=n*sub;best=2147483647
   while q:
    edge=q&-q;q-=edge;other=edge.bit_length()-1
    d=dist[base+other]+cost[other][last]
    if d<best:best=d;arg=other
   dist[key]=best;prev[key]=arg
 mask=size-1
 last=min(range(n),key=lambda x:dist[n*mask+x])
 path=[]
 while mask:
  path.append(last);back=prev[n*mask+last];mask^=1<<last;last=back
 return path[::-1]

def run():
 o=get('input.json')
 if not o or time.time()-o['at']/1000>12*3600:print('No fresh source');return
 previous=get('latest.json')
 audit=previous.get('at',0)>=o['at']
 if audit and previous.get('solver')=='held-karp':print('Already rendered');return
 texts=o['texts'];sim=o['similarity'];topics=o['topics']
 assert len(texts)==len(topics)==len(sim)==16
 assert all(re.fullmatch('\u042f [\u0430-\u044f\u0451 ,\u2010\u2013\u2014-]{25,130}',s) for s in texts)
 assert all(len(r)==16 and all(math.isfinite(x) and -1.01<x<1.01 for x in r) for r in sim)
 def loss(seq):
  return sum(sim[i][j]+0.6*(topics[i]==topics[j])+1.5*(texts[i]==texts[j]) for i,j in zip(seq,seq[1:]))
 # Stable best-improvement search over all pair swaps. Preserve the complete topic mix.
 seq=list(range(16));start=loss(seq);current=start
 for step in range(32):
  best=current;choice=None
  for i in range(15):
   for j in range(i+1,16):
    seq[i],seq[j]=seq[j],seq[i];q=loss(seq)
    if q<best-1e-8:best=q;choice=(i,j)
    seq[i],seq[j]=seq[j],seq[i]
  if choice is None:break
  i,j=choice;seq[i],seq[j]=seq[j],seq[i];current=best
 assert sorted(seq)==list(range(16)) and current<=start+1e-8
 print('sequence',round(start,4),round(current,4),flush=True)
 rr=dict(at=o['at'],original=round(start,5),final=round(current,5),order=seq,unique=len(set(texts)))
 baseline=current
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
 put('order.json',rr)
 ssml='<speak version="1.0" xml:lang="ru-RU" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="ru-RU-SvetlanaNeural"><prosody rate="-8%">'+'<break time="1200ms"/>'.join(texts[i].strip(' ,')+'.' for i in seq)+'</prosody></voice></speak>'
 t=token('https://cognitiveservices.azure.com/')
 h={'Content-Type':'application/ssml+xml','X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3','User-Agent':'HramSequenceReader','Authorization':'Bearer aad#SPEECH_ID#'+t}
 a=call('https://hram-speech-example.cognitiveservices.azure.com/tts/cognitiveservices/v1',h,ssml.encode())
 assert 10000<len(a)<4000000 and (a[:3]==b'ID3' or a[0]==255)
 path='voice/'+str(o['at'])+'.mp3'
 put(path,a,'audio/mpeg')
 rr.update(characters=sum(len(v) for v in texts),path=path,sha256=hashlib.sha256(a).hexdigest(),size=len(a),produced=int(time.time()*1000))
 put('latest.json',rr)
 print('audio bytes',len(a),flush=True)
if datetime.datetime.utcnow().date()<datetime.date(2027,2,13):
 b=token('https://storage.azure.com/')
 run()
