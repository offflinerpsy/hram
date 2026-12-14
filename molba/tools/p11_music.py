"""Private album. Use the same authenticated, range-capable reader for both recordings."""
import base64, datetime as dt, hashlib, json, time, subprocess, array
from pathlib import Path
from p4_cycle import save
home=Path(__file__).resolve().parents[2]/'hram-azure-p9'
cache=home/'player'
mark='CREATE TABLE IF NOT EXISTS evening11(at INTEGER PRIMARY KEY)'
def waveform(audio):
    raw=subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-ac','1','-ar','4000','-f','s16le','-'],input=audio,capture_output=True,check=True,timeout=6).stdout
    a=array.array('h',raw)
    if not 10<len(a)/4000<600: raise ValueError('duration')
    width=112
    bars=[max(map(abs,a[len(a)*i//width:len(a)*(i+1)//width])) for i in range(width)]
    peak=max(bars)
    if peak<10:raise ValueError('silence')
    return dict(sec=round(len(a)/4000),bars=[round(100*(b/peak)**.7) for b in bars])
def track(kind,push):
    cache.mkdir(exist_ok=True,mode=0o700)
    if kind=='music':
        f=max((home/'evening/tracks').glob('Hram-????-??-??.json'))
        x=json.loads(f.read_text())
        day=dt.date.fromisoformat(x['day'])
        if f.stem!='Hram-'+day.isoformat() or x['seconds']!=60:raise ValueError('track')
        audio=f.with_suffix('.mp3')
        at=int(audio.stat().st_mtime_ns//1000000)
    else:
        x=json.loads((home/'state/audio.json').read_text())
        audio=home/'state/voice.mp3'
        at=int(x['produced'])
        day=dt.datetime.fromtimestamp(at/1000,dt.timezone(dt.timedelta(hours=3))).date()
    if not 1700000000000<at<=time.time()*1000+10000:raise ValueError('stamp')
    receipt=cache/(kind+'.json')
    mirror=cache/(kind+'-'+str(at)+'.mp3')
    old=json.loads(receipt.read_text()) if receipt.exists() else {}
    if old.get('sha')==x['sha256'] and old['info']['at']==at and mirror.exists() and (not push or old.get('remote')):return old['info']
    b=audio.read_bytes()
    if not 10000<len(b)<1350000 or hashlib.sha256(b).hexdigest()!=x['sha256']:raise ValueError('audio')
    info=dict(at=at,day=str(day),**waveform(b))
    if kind=='music' and push:
        if info['sec']!=60:raise ValueError('length')
        push([('CREATE TABLE IF NOT EXISTS voice9(at INTEGER PRIMARY KEY, audio TEXT NOT NULL)',[]),(mark,[]),
              ('INSERT OR IGNORE INTO evening11(at) VALUES(?)',[at]),
              ('INSERT INTO voice9(at,audio) VALUES(?,?) ON CONFLICT(at) DO UPDATE SET audio=excluded.audio',[at,base64.b64encode(b).decode()]),
              ('DELETE FROM voice9 WHERE at IN (SELECT at FROM evening11 ORDER BY at DESC LIMIT -1 OFFSET 2)',[]),
              ('DELETE FROM evening11 WHERE at NOT IN (SELECT at FROM voice9)',[])])
    tmp=mirror.with_suffix('.part')
    tmp.write_bytes(b)
    tmp.replace(mirror)
    save(receipt,dict(sha=x['sha256'],info=info,remote=bool(push)))
    for p in sorted(cache.glob(kind+'-?????????????.mp3'),reverse=True)[2:]:p.unlink()
    return info
def attach(m,push):
    for k in ('music','voice'):
        try:
            i=track(k,push)
            if k=='voice' and push and i['at']!=m.get('voice9'):continue
            m[k+'11']=i
        except Exception as exc:
            save(cache/(k+'-error.json'),dict(at=int(time.time()*1000),cause=type(exc).__name__))
            try:
                previous=json.loads((cache/(k+'.json')).read_text())
                if previous['remote'] or not push:m[k+'11']=previous['info']
            except Exception:pass
