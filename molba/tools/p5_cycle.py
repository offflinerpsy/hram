"""P-5 public editorial state and local selections. No IDs, journal or profile leave this machine."""
from pathlib import Path
import argparse, fcntl, time, os, json, re, math
from urllib.parse import urlsplit
import p4_cycle as core
import p5_lab as lab

SQL = 'SELECT p4.at,ticks,size,counts,best,coherence,aiCalls,aiOk,p4.ideas AS program,p5.body AS editor FROM p4 LEFT JOIN p5 ON p5.id=p4.id WHERE p4.id=1'
HOSTS = ('arxiv.org','doi.org','europepmc.org')
METHOD = {'refine':'Переписывание','diversity':'Разные стили','contrast':'Сравнение'}
def safe(v,n=156):
    if isinstance(v,str) and not re.search(r'[<>\x00-\x1f\u202a-\u202e]', v):
        return v[:n]
    return ''

def publication(x):
    if not isinstance(x,dict):return
    url=safe(x.get("url"),280)
    if not re.fullmatch(r'https://(?:arxiv\.org/abs/[a-zA-Z0-9./-]+|doi\.org/10\.\d{4,9}/[^\s<>"\']+|europepmc\.org/article/[A-Za-z0-9./_-]+)',url):
        return
    title=safe(x.get("title"),170)
    if not title or x.get("method") not in METHOD or type(x.get('year'))!=int or not 2015<=x['year']<=2100:return
    if re.search(r'vulnerab|jailbreak|attack|safety|diffusion|neural architecture',title,re.I):return
    return dict(title=title,url=url,year=x["year"],method=METHOD[x["method"]])

def editorial(data,now):
    if isinstance(data,str):data=json.loads(data)
    if not isinstance(data,dict):raise ValueError()
    c={k:core.number(data[k]) for k in ['at','runs','calls','wins','kept','compared','agreed','level','researchAt','due','todayCalls','todayMicros']}
    if not (-60000<=now-c['at']<3*86400000 and c['wins']+c['kept']==c['compared'] and c['wins']<=c['agreed']<=c['compared']<=c['runs'] and c['level'] in (1,2,3)):raise ValueError()
    c.update(discovered=core.number(data.get('discovered',0)),revised=core.number(data.get('revised',0)),model="GPT-OSS 120B",method=METHOD.get(data["method"],"—"),reason=safe(data.get('reason')),papers=[],arms=[],ideas=[],last=None)
    for x in data['arms'][:3]:
        if x.get('name') in METHOD:c['arms'].append(dict(name=METHOD[x['name']],n=core.number(x['n']),wins=core.number(x['wins'])))
    for p in data['papers'][:8]:
        q=publication(p)
        if q:c['papers'].append(q)
    for x in data['ideas'][:30]:
        if x.get('topic') not in core.TOPICS or x.get('method') not in METHOD or type(x.get('at'))!=int or x['at']>now+15000:continue
        text=lab.sanitize(safe(x.get('text')))
        if text:c['ideas'].append(dict(at=x['at'],topic=x['topic'],text=text,method=METHOD[x['method']]))
    pair=data.get('last')
    if pair and pair.get('topic') in core.TOPICS and pair.get("choice") in ("A","B","tie"):
        a,b=safe(pair.get("before")),safe(pair.get("after"))
        if a and b:c['last']=dict(topic=pair["topic"],mode="open" if pair.get("mode")=="open" else "revision",before=a,after=b,choice=pair["choice"],reason=safe(pair["reason"]))
    return c

def pending(state,now,result):
    """Keep one winner per theme until it is heard. No retroactive success."""
    import sqlite3
    done=set()
    failed={}
    for name in ("p4-events.1.jsonl","p4-events.jsonl"):
        try:
            with (state/name).open() as fh:
                for line in fh:
                    try: e=json.loads(line)
                    except ValueError: continue
                    if not isinstance(e,dict): continue
                    i=e.get("id")
                    if not isinstance(i,str) or not i.startswith('p5-'):continue
                    if e.get("ok") is True:done.add(i)
                    elif e.get('ok') is False:failed.setdefault(i,set()).add(str(e.get('key','')))
        except FileNotFoundError:pass
    try:
        con=sqlite3.connect((state/'p5-lab.db').resolve().as_uri()+"?mode=ro",uri=True,timeout=.6)
        try:
            rows=con.execute("select id, topic, text, score, arm from picks where source='cloud' and at>=? and at<=? order by at,rowid",(now-5400000,now)).fetchall()
        finally:con.close()
    except sqlite3.Error:return dict(queued=0,heard=0)
    ready={}; heard=0; waiting=0
    for i,t,v,score,arm in rows:
        if i in done:
            heard+=1;continue
        if len(failed.get(i,()))>=2 or t not in core.TOPICS or lab.sanitize(v)!=v:continue
        waiting+=1
        if t not in ready:
            ready[t]=dict(id=i,topic=t,text=v,arm=lab.ARMS.get(arm,'облако'),source='cloud',score=round(score,3))
    result["picks"]=[ready.get(p["topic"],p) for p in result["picks"]]
    return dict(queued=waiting,heard=heard)

def program8(row):
    try:
        lines=json.loads(row['program'])
        if len(lines)!=16 or core.number(row['size'])!=4194304:return None
        m=lines[0]['experiment']
        if m.get("version")!=8 or m.get("baseline")!=8192 or m.get("programs")!=262144:return None
        if not all(type(m.get(k)) in (int,float) and math.isfinite(m[k]) for k in ("base","loss")):return None
        if not 0<=m['loss']<=m['base']<9999:return None
        unique=core.number(m['unique'],16)
        stamp=core.number(row['at'])
        out=[]
        for q in lines:
            if q['topic'] not in core.TOPICS or q['at']!=stamp or not re.fullmatch(r"Я [а-яё ,\-]{25,130}",q["text"]):return None
            out.append(dict(text=q["text"],topic=q["topic"]))
        if len(set(x['text'] for x in out))!=unique or len(set(x['topic'] for x in out))!=5:return None
        return dict(at=stamp,base=m["base"],loss=m["loss"],unique=unique,programs=m["programs"],sequence=out)
    except (ValueError,IndexError,KeyError,TypeError,AttributeError):return None


def cycle(state,offline=False):
    state=Path(state)
    with (state/'p4.lock').open("a") as f:
        fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        ext=state/'p5-editor.json'
        def fetch():
            if offline: return {}
            prev=core.SQL
            try:
                core.SQL=SQL
                row=core.read_cloud()
            finally:
                core.SQL=prev
            try:
                t=int(time.time()*1000)
                prog=program8(row)
                if prog and prog["at"]>core.js(state/"p8-series.json").get("at",0) and -15000<=t-prog["at"]<=170000:
                    core.save(state/"p8-series.json",prog)
                data=row.pop("editor")
                v=editorial(data,t)
                if v['at']>=core.js(ext).get('at',0):core.save(ext,json.loads(data))
            except (ValueError,KeyError,AttributeError,TypeError,OSError):pass
            return row
        cloud=core.collect(state,int(time.time()*1000),fetch)
        now=int(time.time()*1000)
        try: c=editorial(core.js(ext),now)
        except (ValueError,KeyError,AttributeError,TypeError):c={}
        fresh=cloud['status']=='live' and c and now-c['at']<5400000
        use={**cloud,'ideas':c.get('ideas',[])} if fresh else {}
        person=core.js(state/"personal.json")
        plan=core.control(state,now,use,person)
        result=lab.build(state,now,use,person)
        if c:
            cloud.update(aiCalls=c['calls'],aiOk=c['compared'])
            c['synced']=cloud['status']=='live' and now-c['at']<2100000
        local=dict(selected=result['round']*len(result['picks']),read=result['used'],unique=result['unique'],round=result['round'])
        local.update(pending(state,now,result))
        out=dict(at=now,version=1,cloud=c,local=local)
        p4=dict(v=1,at=now,cloud={k:v for k,v in cloud.items() if k!='ideas'},plan=plan,lab=result)
        if len(json.dumps([out,p4],ensure_ascii=False).encode())>145000:raise ValueError('size')
        core.save(state/'p5.json',out)
        core.save(state/'p4.json',p4)
        return p4
if __name__=="__main__":
    os.umask(0o077)
    a=argparse.ArgumentParser()
    a.add_argument('--state-dir',type=Path,required=True)
    a.add_argument('--offline',action='store_true')
    args=a.parse_args()
    q=cycle(args.state_dir,args.offline)
    print(q['at'],q['cloud']['status'],q['lab']['round'],q['lab']['accepted'])

