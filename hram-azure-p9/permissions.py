from base import *
mg()
def grant(scope,role,principal,kind='ServicePrincipal'):
 key=str(uuid.uuid5(uuid.NAMESPACE_URL,scope+role+principal))
 u=scope+'/providers/Microsoft.Authorization/roleAssignments/'+key+'?api-version=2022-04-01'
 assert scope in [sto+'/blobServices/default/containers/series',speech]
 try:
  r=req(u,'PUT',dict(properties=dict(roleDefinitionId=root+'/providers/Microsoft.Authorization/roleDefinitions/'+role,principalId=principal,principalType=kind)))
  return r['properties']['principalType']+' ok'
 except Fail as e:
  if 'RoleAssignmentExists' in str(e):return 'exists'
  raise
if __name__=='__main__':
 import base64
 def who():
  j=mg().split('.')[1]
  return json.loads(base64.urlsafe_b64decode(j+'==='))['oid']
 mi=req(auto+'?api-version=2023-11-01')['identity']['principalId']
 cs=sto+'/blobServices/default/containers/series'
 def info():
  return [i['name'] for i in req(auto+'/providers/microsoft.insights/metricDefinitions?api-version=2018-01-01')['value'] if 'Job' in i['name']['value']]
 many(autoBlob=lambda:grant(cs,'ba92f5b4-2d11-453d-a403-e96b0029c9fe',mi),userBlob=lambda:grant(cs,'ba92f5b4-2d11-453d-a403-e96b0029c9fe',who(),'User'),voice=lambda:grant(speech,req(speech+"/providers/Microsoft.Authorization/roleDefinitions?api-version=2022-04-01&$filter=roleName%20eq%20%27Cognitive%20Services%20Speech%20User%27")['value'][0]['name'],mi),metrics=info,sku=lambda:req(speech+'?api-version=2024-10-01')['sku'])
