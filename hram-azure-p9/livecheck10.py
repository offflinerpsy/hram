from index10 import *
mg()
def cloud():
 r=req(logic+'/runs?api-version=2019-05-01&$top=2')['value'][0];print('logic',r['properties']['status'])
 if r['properties']['status']!='Succeeded':
  print([(z['name'],z['properties'].get('status'),str(z['properties'].get('error'))[:155]) for z in req(r['id']+'/actions?api-version=2019-05-01')['value']])
 return r['properties']['startTime']
def results():
 b=tok('https://storage.azure.com')
 a=req(blob+'analysis/latest.json',token=b,headers=headers());print('analysis',a['baseline'],a['final'])
 write('comparison10.json',a)
 row=req(blob+'daily/research/'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d')+'.json',token=b,headers=headers())
 print('verified archive',row['count'],len(row['match']))
 return 'ok'
def lookup():
 t=tok('https://search.azure.com')
 v=req(srch+'/indexes/'+idx+'/docs/search?api-version=2025-09-01','POST',dict(search='*',count=True,filter="tags/any(t:t eq 'series')",top=3,select='id,uniq'),t)
 return v['@odata.count']
many(archive=cloud,data=results,series=lookup)
