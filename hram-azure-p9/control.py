from permissions import *
api='?api-version=2019-05-01'
def workflow():
 auth={'type':'ManagedServiceIdentity','audience':'https://storage.azure.com/'}
 headers={'x-ms-version':'2023-11-03','x-ms-date':'@formatDateTime(utcNow(), \'R\')'}
 def action(method,url,prev=None,body=None):
  x={'type':'Http','inputs':{'method':method,'uri':blob+url,'headers':dict(headers),'authentication':auth,'retryPolicy':{'type':'fixed','count':2,'interval':'PT30S'}},'runAfter':{prev:['Succeeded']} if prev else {}}
  if body is not None:
   x['inputs']['body']=body
   x['inputs']['headers'].update({'x-ms-blob-type':'BlockBlob','Content-Type':'application/json'})
  return x
 test="@and(lessOrEquals(float(body('Read_result')?['final']),float(body('Read_result')?['original'])),greater(int(body('Read_result')?['produced']),div(sub(ticks(addHours(utcNow(),-18)),ticks('1970-01-01T00:00:00Z')),10000)))"
 actions={'Read_result':action('GET','latest.json'),'Check_freshness':{'type':'If','expression':test,'runAfter':{'Read_result':['Succeeded']},'actions':{'Archive':action('PUT',"daily/@{formatDateTime(utcNow(),'yyyy-MM-dd')}.json",body="@body('Read_result')")},'else':{'actions':{'Stale':{'type':'Terminate','inputs':{'runStatus':'Failed','runError':{'code':'StaleSeries','message':'No recent valid render'}}}}}}}
 d={'$schema':'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#','contentVersion':'1.0.0.0','triggers':{'Daily':{'type':'Recurrence','recurrence':{'frequency':'Day','interval':1,'timeZone':'UTC','startTime':'2026-12-14T19:40:00Z','schedule':{'hours':[19],'minutes':[40]}}}},'actions':{'Window':{'type':'If','expression':"@less(ticks(utcNow()),ticks('2027-02-13T00:00:00Z'))",'actions':actions,'else':{'actions':{}},'runAfter':{}}},'outputs':{}}
 obj=dict(location=loc,tags=tags,identity={'type':'SystemAssigned'},properties={'state':'Enabled','definition':d})
 u=req(logic+api,'PUT',obj)
 print('workflow',u['properties']['state'])
 return grant(sto+'/blobServices/default/containers/series','ba92f5b4-2d11-453d-a403-e96b0029c9fe',u['identity']['principalId'])
def mon():
 u=prefix+'Microsoft.Insights/metricAlerts/sequence-job-errors?api-version=2018-03-01'
 cond={'criterionType':'StaticThresholdCriterion','name':'Failures','metricName':'TotalJob','metricNamespace':'Microsoft.Automation/automationAccounts','dimensions':[{'name':'Status','operator':'Include','values':['Failed','Stopped','Suspended']}],'timeAggregation':'Total','operator':'GreaterThan','threshold':0}
 p=dict(description='Hram scheduled audio and sequence failed, stopped or suspended',severity=2,enabled=True,scopes=[auto],evaluationFrequency='PT15M',windowSize='PT1H',criteria={'odata.type':'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria','allOf':[cond]},autoMitigate=True,actions=[])
 try:r=req(u,'PUT',dict(location='global',tags=tags,properties=p))
 except Fail as e:
  if 'not registered' not in str(e).lower():raise
  return str(e)
 return r['properties']['enabled']
if __name__=='__main__':
 mg()
 many(logic=workflow,monitor=mon)
