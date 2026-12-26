"""Aggregate Microsoft ActualCost by usage date and service, strip account identifiers."""
from datetime import date,datetime,timedelta,timezone
from pathlib import Path
import json,subprocess,os,collections
from decimal import Decimal
def az(*args):
 p=subprocess.run(['az',*args,'--only-show-errors','-o','json'],capture_output=True,timeout=28)
 if p.returncode:raise RuntimeError(next((x for x in ['TooManyRequests','429','AuthorizationFailed','InvalidQuery','BadRequest','Forbidden','ExpiredAuthenticationToken'] if x in p.stderr.decode()),'az request failed'))
 return json.loads(p.stdout, parse_float=Decimal)

def summarize(data, now):
    """Subscription planning only. A missing date breaks proof, not proof of $0."""
    end=now.astimezone(timezone.utc).date()
    days=[end-timedelta(days=i) for i in range(1,91)]
    recent=[end]+days[:6]
    if any(not name or name.strip()!=name for name in data) or len({s.casefold() for s in data})!=len(data):
        raise ValueError("Ambiguous service identity")
    daily={str(d):{name:format(v[d],'f') for name,v in data.items() if d in v} for d in [end]+days}
    stats={}
    def streak(marks):
        return next((i for i,x in enumerate(marks) if not x),len(marks))
    for name,v in data.items():
        inclusive=[d in v and v[d]>=1 for d in days]
        strict=[d in v and v[d]>1 for d in days]
        stats[name]=dict(days=sum(inclusive[:60]),streak=streak(inclusive),
                         strictDays=streak(strict[:60]),
                         missing=[str(d) for d in days[:60] if d not in v],
                         recent=[round(float(v[d]),6) if d in v else None for d in recent])
    def common(n,key):
        lengths=sorted((item[key] for item in stats.values()),reverse=True)
        return min(60,lengths[n-1]) if len(lengths)>=n else 0
    counts=[sum(day in v and v[day]>=1 for v in data.values()) for day in days]
    # m3/m4 retain historical inclusive sizes. strict7 is the owner's >1 check.
    return dict(utc=now.isoformat(),asOf=str(end),through=str(days[0]),scope='subscription',
                currency='USD',planningOnly=True,recent=list(map(str,recent)),services=stats,
                active=counts[:6],max60=max(counts[:60]),m3=common(5,'streak'),m4=common(7,'streak'),
                strict7=common(7,'strictDays'),daily=daily)


def main():
    account=az('account','show')
    root='https://management.azure.com/subscriptions/'+account['id']
    if not az('rest','--method','get','--url',root+'?api-version=2022-12-01')['subscriptionPolicies']['quotaId'].lower().startswith('sponsored'):
        raise ValueError('Expected sponsored subscription')
    now=datetime.now(timezone.utc); end=now.date()
    body={'type':'ActualCost','timeframe':'Custom','timePeriod':{'from':str(end-timedelta(days=90))+'T00:00:00Z','to':str(end)+'T23:59:59Z'},'dataset':{'granularity':'Daily','aggregation':{'totalCost':{'name':'PreTaxCost','function':'Sum'}},'grouping':[{'type':'Dimension','name':'ServiceName'}]}}
    url=root+'/providers/Microsoft.CostManagement/query?api-version=2025-03-01'
    data=collections.defaultdict(dict)
    for page in range(7):
     if not url.lower().startswith((root+'/providers/Microsoft.CostManagement/query?').lower()):
      raise ValueError('Unexpected pagination scope')
     r=az('rest','--method','post','--url',url,'--body',json.dumps(body),'--headers','Content-Type=application/json')['properties']
     cols=[x['name'] for x in r['columns']]
     for values in r['rows']:
      row=dict(zip(cols,values)); currency=row['Currency']
      if currency!='USD':raise ValueError('Expected USD')
      dt=datetime.strptime(str(row['UsageDate']),'%Y%m%d').date();s=row['ServiceName']
      if not isinstance(s,str) or not s.strip() or s.strip()!=s:raise ValueError('Invalid service name')
      if 'PreTaxCost' not in row and 'totalCost' not in row:raise ValueError('Missing cost column')
      amount=Decimal(str(row.get('PreTaxCost',row.get('totalCost'))))
      if not amount.is_finite():raise ValueError('Non-finite cost')
      data[s][dt]=data[s].get(dt,Decimal('0'))+amount
     url=r.get('nextLink')
     if not url:break
    if url:raise RuntimeError("Incomplete cost pages")
    report=summarize(data,now)
    out=Path('state/releases/p8-20261213/azure-cost.json')
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text(json.dumps(report,indent=2))
    print(json.dumps({k:v for k,v in report.items() if k!='daily'}))


if __name__=='__main__':
    main()
