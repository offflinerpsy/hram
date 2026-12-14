"""Aggregate Microsoft ActualCost by usage date and service, strip account identifiers."""
from datetime import date,datetime,timedelta,timezone
from pathlib import Path
import json,subprocess,os,collections
from decimal import Decimal
def az(*args):
 p=subprocess.run(['az',*args,'--only-show-errors','-o','json'],capture_output=True,timeout=28)
 if p.returncode:raise RuntimeError(next((x for x in ['TooManyRequests','429','AuthorizationFailed','InvalidQuery','BadRequest','Forbidden','ExpiredAuthenticationToken'] if x in p.stderr.decode()),'az request failed'))
 return json.loads(p.stdout)
account=az('account','show')
root='https://management.azure.com/subscriptions/'+account['id']
assert az('rest','--method','get','--url',root+'?api-version=2022-12-01')['subscriptionPolicies']['quotaId'].lower().startswith('sponsored')
now=datetime.now(timezone.utc); end=now.date()
body={'type':'ActualCost','timeframe':'Custom','timePeriod':{'from':str(end-timedelta(days=90))+'T00:00:00Z','to':str(end)+'T23:59:59Z'},'dataset':{'granularity':'Daily','aggregation':{'totalCost':{'name':'PreTaxCost','function':'Sum'}},'grouping':[{'type':'Dimension','name':'ServiceName'}]}}
url=root+'/providers/Microsoft.CostManagement/query?api-version=2025-03-01'
data=collections.defaultdict(dict)
for page in range(7):
 assert url.lower().startswith((root+'/providers/Microsoft.CostManagement/query?').lower())
 r=az('rest','--method','post','--url',url,'--body',json.dumps(body),'--headers','Content-Type=application/json')['properties']
 cols=[x['name'] for x in r['columns']]
 for values in r['rows']:
  row=dict(zip(cols,values)); assert row['Currency']=='USD'
  dt=datetime.strptime(str(row['UsageDate']),'%Y%m%d').date();s=row['ServiceName']
  data[s][dt]=data[s].get(dt,Decimal('0'))+Decimal(str(row.get('PreTaxCost',values[0])))
 url=r.get('nextLink')
 if not url:break
assert not url
days=[end-timedelta(days=i) for i in range(1,91)]
def streak(vals):
 n=0
 for v in vals:
  if not v:break
  n+=1
 return n
recent=[end]+days[:6]
daily={str(day):{s:float(data[s][day]) for s in data if day in data[s]} for day in [end]+days}
stats={}
for s,v in data.items():
 ok=[v.get(day,0)>=1 for day in days]
 stats[s]={'days':sum(ok[:60]),'streak':streak(ok),'recent':[round(float(v[d]),6) if d in v else None for d in recent]}
counts=[sum(v.get(day,0)>=1 for v in data.values()) for day in days]
report=dict(utc=now.isoformat(),recent=list(map(str,recent)),services=stats,active=counts[:6],max60=max(counts[:60]),m3=streak(x>=5 for x in counts),m4=streak(x>=7 for x in counts),daily=daily)
out=Path('state/releases/p8-20261213/azure-cost.json');out.write_text(json.dumps(report,indent=2))
print(json.dumps({k:v for k,v in report.items() if k!='daily'}))
