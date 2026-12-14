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
import urllib.parse,html
sets={
 'wording':('"self-affirmation"[Title] OR "positive self-statements"[Title]',['19493324','25133846','25089345']),
 'spacing':('"spaced practice"[Title] OR "distributed practice"[Title] OR "spacing effect"[Title] OR "spaced repetition"[Title]',['16719566','40564553']),
 'music':('music[Title] AND (sleep[Title] OR insomnia[Title])',['36000763']),
 'rhythm':('"binaural beat"[Title] OR "binaural beats"[Title]',['37205669'])}
def ncbi(fn,**params):
 params.update(retmode='json',tool='hram_literature_digest',db='pubmed')
 u='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'+fn+'.fcgi?'+urllib.parse.urlencode(params)
 for delay in [.45,3,9]:
  time.sleep(delay)
  try:
   with http.urlopen(http.Request(u,headers={'User-Agent':'HramLiteratureDigest/1.0'}),timeout=16) as r:
    result=json.load(r)
    if result.get('error'):raise ValueError('service error')
    return result
  except Exception as e:
   print('retry',fn,type(e).__name__,getattr(e,'code',''))
 raise RuntimeError('PubMed retrieval failed')
def collect():
 ids={}; stamp=int(time.time()*1000)
 until=datetime.datetime.utcnow().strftime('%Y/%m/%d')
 for topic,(q,seed) in sets.items():
  query='('+q+') AND (review[pt] OR meta-analysis[pt] OR randomized controlled trial[pt] OR systematic review[pt]) AND english[lang] NOT (retracted publication[pt] OR retraction of publication[pt])'
  rows=ncbi('esearch',term=query,retmax=18,sort='pub_date',datetype='pdat',mindate='1980/01/01',maxdate=until)['esearchresult']['idlist']
  if not rows:raise ValueError('empty '+topic)
  for k in seed+rows:
   if re.fullmatch('[0-9]{5,10}',k):ids.setdefault(k,topic)
 records=[]
 for i in range(0,len(ids),60):
  groups=list(ids)[i:i+60]
  resp=ncbi('esummary',id=','.join(groups))['result']
  for k in groups:
   m=resp.get(k,{})
   tags=' '.join(m.get('pubtype',[])).lower()
   title=' '.join(re.sub('<[^>]+>','',html.unescape(m.get('title',''))).split())[:400]
   if 'retract' in tags or 'retract' in title.lower() or not title:continue
   kind='meta' if 'meta-analysis' in tags else 'review' if 'review' in tags else 'trial' if 'randomized controlled trial' in tags else 'study'
   y=re.search(r'\b(19|20)\d\d\b',m.get('pubdate',''))
   if not y:continue
   records.append(dict(id=k,topic=ids[k],title=title,year=int(y.group(0)),kind=kind,journal=m.get('source','')[:96]))
 if not all(any(r['topic']==topic for r in records) for topic in sets) or len(records)<len(ids)*.85:raise ValueError('incomplete batch')
 return {'at':stamp,'records':records}
if __name__=='__main__' and datetime.datetime.utcnow().date()<datetime.date(2027,2,13):
 records=collect()
 day=datetime.datetime.utcnow().strftime('%Y-%m-%d')
 b=token('https://storage.azure.com/')
 put('library/history/'+day+'.json',records)
 put('library/latest.json',records)
 print('research',len(records['records']),len(sets),day)
