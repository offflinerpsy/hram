from base import *
mg()
run=auto+'/runbooks/SequenceReview'
ver='?api-version=2024-10-23'
def job():
 jid=str(uuid.uuid4())
 j=req(auto+'/jobs/'+jid+ver,'PUT',dict(properties=dict(runbook={'name':'SequenceReview'},parameters={})))
 pathlib.Path('state/orderjob10').write_text(jid)
 print('job',j['properties']['status'])
if __name__=='__main__':
 if 'job' not in sys.argv:
  src=pathlib.Path('runbook10.py').read_text().replace('SPEECH_ID',speech).encode()
  actual=req(run+'/content'+ver,raw=True).decode('utf-8-sig').strip().replace('\r','')
  expect=pathlib.Path('backups10/runbook.py').read_text().replace('SPEECH_ID',speech).strip()
  assert actual==expect,'different live worker'
  r=req(run+ver,'PUT',dict(location=loc,tags=tags,properties=dict(runbookType='Python',draft={'inEdit':True},runtimeEnvironment='Python-3.10',description='Order the latest set by semantic distance and synthesize it once.',logVerbose=False,logProgress=False)))
  print('draft',r['properties']['state'],r['properties'].get('runtimeEnvironment'))
  print('content',req(run+'/draft/content'+ver,'PUT',src,headers={'Content-Type':'text/plain; charset=utf-8'},link=True))
  print('publish',req(run+'/publish'+ver,'POST',link=True))
  for _ in range(15):
   time.sleep(2)
   if req(run+ver)['properties']['state']=='Published':break
  else:raise ValueError('not published')
  assert req(run+'/content'+ver,raw=True).decode('utf-8-sig').strip().replace('\r','')==src.decode().strip().replace('\r','')
  print('source verified')
 job()
