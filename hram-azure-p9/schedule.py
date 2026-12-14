from base import *
mg()
ver='?api-version=2024-10-23'
sn='HramEveryThreeHours'
sj=str(uuid.uuid5(uuid.NAMESPACE_URL,auto+'/'+sn))
def schedule():
 path=auto+'/schedules/'+sn+ver
 try:z=req(path)
 except Fail as e:
  if not str(e).startswith('404'):raise
  z=req(path,'PUT',dict(properties=dict(startTime='2026-12-13T18:30:00Z',expiryTime='2027-02-13T00:00:00Z',interval=3,frequency='Hour',timeZone='UTC',description='Process only new inputs from the private Cloudflare sequence feed')))
 print('timer',[(k,z['properties'].get(k)) for k in ('isEnabled','startTime','expiryTime','frequency','interval','nextRun')])
 path=auto+'/jobSchedules/'+sj+ver
 try:j=req(path)
 except Fail as e:
  if not str(e).startswith('404'):raise
  j=req(path,'PUT',dict(properties={'schedule':{'name':sn},'runbook':{'name':'SequenceReview'},'parameters':{}}))
 return j['properties']['runbook']['name']
def trigger():
 return req(logic+'/triggers/Daily/run?api-version=2019-05-01','POST',link=True)
def progress():
 return [(a['properties']['status'],a['properties']['startTime']) for a in req(logic+'/runs?api-version=2019-05-01&$top=3')['value']]
def summary():
 return [(i['type'].split('/')[-1],i['name']) for i in req(rg+'/resources?api-version=2021-04-01')['value']]
if __name__=='__main__':many(schedule=schedule,run=trigger,assets=summary)
