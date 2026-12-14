from base import *
mg()
def search():
 r=req(srch+'/servicestats?api-version=2025-09-01',token=tok('https://search.azure.com'))
 return r['counters']
def autojobs():
 return [(a['properties']['runbook']['name'],a['properties']['startTime'],a['properties']['status']) for a in req(auto+'/jobs?api-version=2024-10-23')['value'][:5]]
def workflows():return [(q['properties']['startTime'],q['properties']['status']) for q in req(logic+'/runs?api-version=2019-05-01&$top=4')['value']]
def alert():return req(prefix+'Microsoft.Insights/metricAlerts/sequence-job-errors?api-version=2018-03-01')['properties']['enabled']
def metric():return [i['name']['value'] for i in req(logic+'/providers/microsoft.insights/metricDefinitions?api-version=2018-01-01')['value'] if 'Runs' in i['name']['value']]
many(jobs=autojobs,workflow=workflows,search=search,monitor=alert,definitions=metric)
