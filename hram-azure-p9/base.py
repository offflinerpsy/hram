import os,sys,json,hashlib,pathlib,subprocess,urllib.request,urllib.parse,urllib.error,time,concurrent.futures,uuid,datetime
os.umask(0o077)
os.chdir(pathlib.Path(__file__).resolve().parent)
sub=os.environ['AZURE_SUBSCRIPTION_ID']
uuid.UUID(sub)  # explicit per-environment subscription; missing configuration fails closed
arm='https://management.azure.com'
root='/subscriptions/'+sub
rg=root+'/resourceGroups/rg-hram-p9-eu'
loc='swedencentral'
prefix=rg+'/providers/'
st='hramstorageexample'
sto=prefix+'Microsoft.Storage/storageAccounts/'+st
auto=prefix+'Microsoft.Automation/automationAccounts/aa-hram-p9'
logic=prefix+'Microsoft.Logic/workflows/logic-hram-p9'
speech=prefix+'Microsoft.CognitiveServices/accounts/hram-speech-example'
idx='hram-series-p9'
srch='https://hram-search-example.search.windows.net'
sres=root+'/resourceGroups/rg-hram-search-example/providers/Microsoft.Search/searchServices/hram-search-example'
model=root+'/resourceGroups/rg-hram-models-example/providers/Microsoft.CognitiveServices/accounts/hram-openai-example'
blob='https://'+st+'.blob.core.windows.net/series/'
tags={'application':'Hram','purpose':'sequence-quality','review':'2027-02-12'}
def js(x):return json.dumps(x,ensure_ascii=False,separators=(',',':')).encode()
def tok(scope=arm):
 t=subprocess.run(['az','account','get-access-token','--subscription',sub,'--resource',scope+'/', '-o','json','--only-show-errors'],capture_output=True,timeout=18)
 if t.returncode:raise ValueError('auth '+scope)
 return json.loads(t.stdout)['accessToken']
class Fail(Exception):pass
def req(path,method='GET',data=None,token=None,headers={},raw=False,link=False):
 u=arm+path if path.startswith('/') else path
 assert u.startswith((arm+'/',blob,srch+'/','https://hram-openai-example.openai.azure.com/','https://hram-speech-example.cognitiveservices.azure.com/'))
 h={'Authorization':'Bearer '+(token or mg()),'Content-Type':'application/json',**headers}
 if data!=None and not isinstance(data,bytes):data=js(data)
 class Local(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*args):return None
 try:
  with urllib.request.build_opener(Local).open(urllib.request.Request(u,data=data,headers=h,method=method),timeout=18) as r:
   b=r.read()
   if link: return r.status
   if raw:return b
   return json.loads(b) if b else {'http':r.status}
 except urllib.error.HTTPError as e:
  s=e.read()
  try:
   jj=json.loads(s)
   msg=jj.get('error',jj)
   code=str(msg.get('code',''))+' '+str(msg.get('message','')).replace(sub,'[subscription]')[:145]
  except Exception:code=str(e.headers.get('x-ms-error-code',''))+' '+s.decode('utf8','ignore')[:115].replace(sub,'[sub]')
  raise Fail(str(e.code)+' '+code) from None
cache={}
def mg():
 if 'a' not in cache:cache['a']=tok()
 return cache['a']
def many(**jobs):
 with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
  tasks={pool.submit(f):k for k,f in jobs.items()}
  for t in concurrent.futures.as_completed(tasks):
   try: print(tasks[t],t.result(),flush=True)
   except Exception as e: print(tasks[t],'ERROR',type(e).__name__,str(e)[:210],flush=True)
def create(route,version,body):
 p=route+'?api-version='+version
 try:r=req(p)
 except Fail as e:
  if not str(e).startswith('404'):raise
  r=req(p,'PUT',body)
 if 'tags' in body and r.get('tags') and r['tags'].get('application')!='Hram':raise Fail('collision')
 return r.get('properties',{}).get('provisioningState',r.get('http','ok'))
if __name__=='__main__':
 m=mg()
 acc=req(root+'?api-version=2022-12-01')
 assert acc['subscriptionPolicies']['quotaId'].lower().startswith('sponsored')
 print(create(rg,'2022-09-01',dict(location=loc,tags=tags)),flush=True)
 many(automation=lambda:req(root+'/providers/Microsoft.Automation/register?api-version=2021-04-01','POST')['registrationState'],storage=lambda:create(sto,'2023-05-01',dict(location=loc,tags=tags,sku={'name':'Standard_LRS'},kind='StorageV2',properties={'allowBlobPublicAccess':False,'allowSharedKeyAccess':False,'minimumTlsVersion':'TLS1_2','supportsHttpsTrafficOnly':True,'defaultToOAuthAuthentication':True})),speech=lambda:create(speech,'2024-10-01',dict(location=loc,tags=tags,sku={'name':'F0'},kind='SpeechServices',properties={'customSubDomainName':'hram-speech-example','disableLocalAuth':True})))
