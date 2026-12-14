from base import *
mg()
def pre():
 return req(auto+'/runbooks/SequenceReview?api-version=2024-10-23')['properties']['state']
def stat():
 jid=pathlib.Path('state/job').read_text()
 path=auto+'/jobs/'+jid
 r=req(path+'?api-version=2024-10-23')['properties']
 print('state',r['status'],str(r.get('exception') or '')[-360:])
 if r['status'] not in ('New','Running','Queued','Activating'):
  rows=req(path+'/streams?api-version=2024-10-23')['value']
  print('output',[q['properties'].get('summary','')[:110] for q in rows][-8:])
 return r['status']
def mon():
 return [(x['name']['value'],x['dimensions'],x['primaryAggregationType']) for x in req(auto+'/providers/microsoft.insights/metricDefinitions?api-version=2018-01-01')['value'] if x['name']['value']=='TotalJob']
def search():
 r=req(srch+'/indexes/'+idx+'/docs/search?api-version=2025-09-01','POST',dict(search='series',count=True,top=1),tok('https://search.azure.com'))
 return r.get('@odata.count'),r['value'][0]['uniq']
if __name__=='__main__':many(status=stat,book=pre,metrics=mon,search=search)
