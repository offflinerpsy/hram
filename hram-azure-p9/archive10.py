from base import *
mg()
ver='?api-version=2019-05-01'
def workflow():
 old=req(logic+ver)
 assert old['tags']['application']=='Hram'
 p=old['properties']; q=p['definition']
 assert set(q['triggers'])=={'Daily'} and p['state']=='Enabled'
 if 'Research_input' in q['actions']['Window']['actions']:return 'present'
 assert set(q['actions']['Window']['actions'])=={'Read_result','Check_freshness'}
 pathlib.Path('backups10/logic.json').write_bytes(js(q))
 a=q['actions']['Window']['actions']
 h={'type':'ManagedServiceIdentity','audience':'https://storage.azure.com/'}
 ix={'method':'GET','uri':blob+'library/ranked.json','headers':{'x-ms-date':"@formatDateTime(utcNow(),'R')",'x-ms-version':'2023-11-03'},'authentication':h,'retryPolicy':{'type':'fixed','count':2,'interval':'PT30S'}}
 a['Research_input']=dict(type='Http',runAfter={},inputs=ix)
 it={'method':'PUT','uri':blob+"daily/research/@{formatDateTime(utcNow(),'yyyy-MM-dd')}.json",'headers':{**ix['headers'],'x-ms-blob-type':'BlockBlob','Content-Type':'application/json'},'authentication':h,'body':{'at':"@body('Research_input')?['at']",'count':"@length(body('Research_input')?['records'])",'new':"@body('Research_input')?['added']",'match':"@body('Research_input')?['rank']"}}
 expression="@and(greater(length(body('Research_input')?['records']),0),greater(int(body('Research_input')?['at']),div(sub(ticks(addHours(utcNow(),-30)),ticks('1970-01-01T00:00:00Z')),10000)))"
 a['Fresh_research']={'type':'If','runAfter':{'Research_input':['Succeeded']},'expression':expression,'actions':{'Keep_research':{'type':'Http','inputs':it,'runAfter':{}}},'else':{'actions':{'Missing_results':{'type':'Terminate','inputs':{'runStatus':'Failed','runError':{'code':'StaleResearch','message':'No fresh publication set in the last 30h'}}}}}}
 new=req(logic+ver,'PUT',dict(location=old['location'],tags=old['tags'],identity={'type':'SystemAssigned'},properties={'state':'Enabled','definition':q}))
 assert old['identity']['principalId']==new['identity']['principalId']
 print('workflow updated, identity preserved')
 return req(logic+'/triggers/Daily/run'+ver,'POST',link=True)
def monitor():
 u=prefix+'Microsoft.Insights/metricAlerts/hram-archive-failure?api-version=2018-03-01'
 cond={'criterionType':'StaticThresholdCriterion','name':'Failures','metricName':'RunsFailed','metricNamespace':'Microsoft.Logic/workflows','timeAggregation':'Total','operator':'GreaterThan','threshold':0}
 p=dict(description='Verify archive and research after failed daily freshness check',severity=2,enabled=True,scopes=[logic],evaluationFrequency='PT15M',windowSize='PT1H',criteria={'odata.type':'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria','allOf':[cond]},autoMitigate=True,actions=[])
 v=req(u,'PUT',dict(location='global',tags=tags,properties=p))
 return v['properties']['enabled']
if __name__=='__main__':many(archive=workflow,monitor=monitor)
