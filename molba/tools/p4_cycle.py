"""P-4. One local pass. No profile or machine results are uploaded to the Worker."""
import os
import argparse
import fcntl
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "state"
SQL = "SELECT at,ticks,size,counts,best,coherence,aiCalls,aiOk,ideas FROM p4 WHERE id=1"
TOPICS = ("windfall", "money_surprise", "business_offer", "reserve", "debt_relief")

def js(path):
    try:
        data = json.loads(path.read_text()) if path.stat().st_size <= 512000 else {}
        return data if isinstance(data,dict) else {}
    except (OSError,ValueError):
        return {}

def save(path,data):
    fd,tmp = tempfile.mkstemp(dir=str(path.parent))
    try:
        with os.fdopen(fd,"w") as fh:
            json.dump(data,fh,ensure_ascii=False,allow_nan=False,separators=(",",":"))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)

def read_cloud():
    a = js(ROOT.parent / "electronic-church/state/waves.json").get("account","")
    b = js(STATE / "personal-d1.json").get("database","")
    if not re.fullmatch("[a-fA-F0-9]{32}", a) or not re.fullmatch("[a-fA-F0-9-]{36}", b):
        raise ValueError("configuration")
    env = {"HOME":str(Path.home()),"PATH":os.environ.get("PATH","/usr/local/bin:/usr/bin:/bin"),"CLOUDFLARE_ACCOUNT_ID":a}
    proc = subprocess.run(["cf","d1","query",b,"--profile","default","--sql",SQL],
                          cwd="/",env=env,capture_output=True,timeout=12,check=True)
    if len(proc.stdout)>32768:
        raise ValueError("bytes")
    response = json.loads(proc.stdout.decode())
    if len(response)!=1 or not response[0].get("success"):
        raise ValueError("query")
    return response[0]["results"][0]

def number(n,b=10**15):
    if type(n) not in (float,int) or not math.isfinite(n) or not 0<=n<=b or int(n)!=n:
        raise ValueError("bounds")
    return int(n)

def validate(row,now):
    data={k:number(row[k]) for k in ("at","ticks","size","best","aiCalls","aiOk")}
    if not (0 < data["ticks"] and -15000<=now-data["at"]<86400000 and 0<data["size"]<=2**22
            and data["best"]<5 and data["aiOk"]<=data["aiCalls"]):
        raise ValueError("row")
    counts=row["counts"]
    if isinstance(counts,str): counts=json.loads(counts)
    if not isinstance(counts,list) or len(counts)!=5:
        raise ValueError("counts")
    data["counts"]=[number(n) for n in counts]
    if sum(data["counts"])!=data["size"]:
        raise ValueError("total")
    co=float(row["coherence"])
    if not 0<=co<=1: raise ValueError("coherence")
    data["coherence"]=co
    ideas=row.get("ideas",[])
    if isinstance(ideas,str): ideas=json.loads(ideas)
    data["ideas"]=[]
    if isinstance(ideas,list):
        for idea in ideas[:5]:
            if not isinstance(idea,dict):continue
            at=idea.get("at")
            s=idea.get("text")
            if (idea.get("topic") in TOPICS and type(at) in (float,int) and -15000<=now-at<1800000
                and isinstance(s,str) and re.fullmatch(r"Я [А-ЯЁа-яё ,.!—–\-]{18,142}",s)):
                data["ideas"].append({"at":int(at),"topic":idea["topic"],"text":s})
    return data

def collect(state,now,fetch=read_cloud):
    file=state/"p4-source.json"
    old=js(file)
    try:
        fresh=validate(fetch(),now)
        if fresh["at"]>=old.get("at",0):
            save(file,fresh)
            old=fresh
    except (IndexError,AttributeError,OSError,ValueError,TypeError,KeyError,subprocess.SubprocessError):
        pass
    try:
        data=validate(old,now)
        if now-data["at"]<170000:
            return dict(data,status="live")
        return dict(data,status="cached",ideas=[])
    except (AttributeError,ValueError,TypeError,KeyError):
        return {"status":"offline","at":0,"counts":[0]*5,"ticks":0,"size":0,"aiCalls":0,"aiOk":0,
                "coherence":0,"best":0,"ideas":[]}

def control(state,now,cloud,person):
    """Stable local times anchored to the original hourly window, adaptive peak estimates.
    Full cycle = quiet pause + measured duration, not a promise of changing a life event.
    """
    from datetime import datetime, timedelta
    import personal, p4_plan
    minute=60000
    tz=personal.ZoneInfo("Europe/Minsk")
    here=datetime.fromtimestamp(now/1000,tz)
    profile=js(state/"profile.json")
    all_events=sorted(set((int(t),str(label)) for t,label in p4_plan.sky_events(state,now)
                          if now-3600000<=t<=now+45*86400000))
    upcoming=[{"at":t,"label":s} for t,s in all_events if t>now]
    rows=sorted(p4_plan.read_events(state/"p4-events.jsonl",now),key=lambda r:r["at"])[-32:]
    # EWMA over actual eligible waves, learn duration separately from failures.
    duration=5.0
    bad=0.0
    for r in rows:
        sec=r["elapsedMs"]/1000
        bad=0.85*bad+0.15*int(not r["ok"] or sec>9)
        if r["ok"] and 0.7<sec<=30:
            duration=.85*duration+.15*min(9.,sec)
    protection=max(0.,1.-4*bad)
    if len(rows)>=2 and not any(r["ok"] for r in rows[-2:]):
        protection=0.
    # G is the engineering target for throughput, relative to one full 24s+D cycle.
    # W = (24+D)/G - D, limited to [8, 24] s. Recomputed each minute from live readings.
    def factor(gain):
        goal=1+(gain-1)*protection
        wait=max(8.,min(24.,(24.+duration)/goal-duration))
        return round(24./wait,3)
    def ruler(start,end):
        return personal.sky(datetime.fromtimestamp((start+end)/2000,tz)).get("planet") or "—"
    hours=[]
    base=here.replace(minute=0,second=0,microsecond=0)
    for index in range(50):
        h=base+timedelta(hours=index)
        n=personal.numerology(profile,h)
        if not profile and h.date()==here.date():
            n=(person.get("calendar") or {}).get("number",n)
        date=h.strftime("%Y-%m-%d")
        old_start,old_end=personal.window(date,h.hour,n)
        h0=int(h.timestamp()*1000)
        mid=h0+int((old_start+old_end)/2*minute)
        close=any(abs(mid-t)<=3600000 for t,label in all_events)
        clock=ruler(h0+old_start*minute,h0+old_end*minute)
        strong=clock in personal.MONEY_HOURS or close
        width=(25 if strong else 16)+personal.seed(date,h.hour,n,"p4-width")%(8 if strong else 9)
        start=max(1,min(59-width,(old_start+old_end-width)//2))
        a,b=h0+start*minute,h0+(start+width)*minute
        if b<=now:continue
        planet=ruler(a,b)
        # High-priority symbolic times get more capacity. Independent of real-world outcomes.
        peak=1.87+.055*(n-1)/8+.20*int(strong)+.10*int(close)
        hours.append(dict(start=a,end=b,planet=planet,boost=factor(peak)))
        if len(hours)==48:break
    current=hours[0];focus=current["start"]<=now<current["end"]
    nxt=hours[int(focus)]["start"]
    until=current["end"] if focus else nxt
    base_boost=factor(1.19)
    if focus:
        pos=(now-current["start"])/(current["end"]-current["start"])
        z=min(1.,max(0.,min(pos,1.-pos)/.22))
        weight=z*z*(3.-2.*z)
        boost=round(base_boost+(current["boost"]-base_boost)*weight,3)
        reason="Усиление по календарю · "+current["planet"]
    else:
        boost=base_boost;reason="Между усилениями"
    if protection<.85:reason="Замедление после сбоев или задержек"
    return dict(at=now,until=until,focus=focus,boost=boost,next=nxt,reason=reason,
                events=upcoming[:55],hours=hours)

def once(state,offline=False):
    import p4_plan, p4_lab
    with (state/"p4.lock").open("a") as f:
        fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        seed=int(time.time()*1000)
        cloud=collect(state,seed,(lambda: {}) if offline else read_cloud)
        now=int(time.time()*1000)
        person=js(state/"personal.json")
        use=cloud if cloud['status']=='live' else {}
        action=control(state,now,use,person)
        lab=p4_lab.build(state,now,use,person)
        pub={k:v for k,v in cloud.items() if k!="ideas"}
        result={"v":1,"at":now,"cloud":pub,"lab":lab,"plan":action}
        if len(json.dumps(result,ensure_ascii=False).encode())>192000:
            raise ValueError("oversize")
        save(state/"p4.json",result)
        return result

if __name__=="__main__":
    os.umask(0o077)
    cmd=argparse.ArgumentParser()
    cmd.add_argument("--state-dir",default=str(STATE))
    cmd.add_argument("--offline",action="store_true")
    args=cmd.parse_args()
    try:
        if not args.offline and Path(args.state_dir)==STATE:
            from p5_cycle import cycle
            d=cycle(STATE)
        else:
            d=once(Path(args.state_dir),args.offline)
        print(d["at"],d["cloud"]["status"],d["plan"]["boost"],d["lab"]["choices"])
    except Exception as e:
        if Path(args.state_dir)!=STATE:raise
        save(STATE/"p4-lasterror.json",{"at":int(time.time()*1000),"kind":type(e).__name__})
        sys.exit(1)

