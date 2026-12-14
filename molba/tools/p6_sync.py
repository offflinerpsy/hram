"""Храм · Private one-way projection of the owner dashboard. No credential copies."""
import os
import base64, gzip, os, sys, json, time, sqlite3, fcntl, tempfile, re, subprocess, urllib.request
from pathlib import Path
import p6_memory as mem
from p4_cycle import save
ROOT=Path(__file__).resolve().parents[1]
S=ROOT/'state'
CFG=ROOT/'deploy/cloudflare/p6/target.json'
URL='http://127.0.0.1:7788/api/'
DAY=86400000
def now():return int(time.time()*1000)
def pack(x):return json.dumps(x,ensure_ascii=False,allow_nan=False,separators=(',',':'))
def fetch(name):
    with urllib.request.urlopen(URL+name,timeout=2) as h:
        raw=h.read(850001)
        if h.status!=200 or len(raw)>850000:raise ValueError('size')
    return json.loads(raw)
def body(text):
    return base64.b64encode(gzip.compress(text.encode(),compresslevel=4,mtime=0)).decode('ascii')
WRITE='INSERT INTO current(name,at,body) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET at=excluded.at,body=excluded.body WHERE excluded.at>=current.at'
DAILY='INSERT INTO daily(day,at,body) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET at=excluded.at,body=excluded.body WHERE excluded.at>=daily.at'
def push(batch):
    cfg=json.loads(CFG.read_text())
    acct=json.loads((ROOT.parent/'electronic-church/state/waves.json').read_text())['account']
    if cfg['account']!=acct or cfg['name']!='hram-dashboard-v1':raise ValueError('target')
    env={'HOME':str(Path.home()),'PATH':os.environ.get('PATH','/usr/local/bin:/usr/bin:/bin'),'CLOUDFLARE_ACCOUNT_ID':acct}
    with tempfile.TemporaryDirectory(prefix='hram-') as d:
        tmp=Path(d)/'p.json'
        tmp.write_text(pack([dict(sql=sql,params=params) for sql,params in batch]))
        res=subprocess.run(['cf','d1','query',cfg['database'],'--profile','default','--batch','@'+str(tmp)],cwd='/',env=env,timeout=14,capture_output=True)
        if res.returncode:raise RuntimeError('cf-'+str(res.returncode))
        data=json.loads(res.stdout)
        if len(data)!=len(batch) or any(not v.get('success') for v in data):raise ValueError('commit')
        return sum(r['meta']['changes'] for r in data)
def ledger(s,at):
    midnight=(at+10800000)//DAY*DAY-10800000
    cutoff=midnight-13*DAY
    with sqlite3.connect(s/'hram-memory.db',timeout=2) as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS formula(id TEXT PRIMARY KEY, at INTEGER NOT NULL, src TEXT, heard INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS formula_at ON formula(at);
        CREATE TABLE IF NOT EXISTS daylog(day TEXT PRIMARY KEY, picks INTEGER, cloud INTEGER, read INTEGER);
        """)
        for base in ('p4-lab.db','p5-lab.db'):
            if not (s/base).exists():continue
            c=sqlite3.connect((s/base).as_uri()+'?mode=ro',uri=True,timeout=1)
            try:
                edge=db.execute('SELECT coalesce(max(at),0) FROM formula WHERE id LIKE ?', (base[:2]+'-%',)).fetchone()[0]
                db.executemany('INSERT OR IGNORE INTO formula(id,at,src) VALUES(?,?,?)',c.execute('select id,at,source from picks where at>=? and at<=?',(edge-600000,at)))
            finally:c.close()
        db.executemany('UPDATE formula SET heard=1 WHERE id=? AND heard=0',[(i,) for i,q in mem._load_events(s)[0].items() if q is True])
        # Keep exact confirmation for 14 calendar dates, retain rollups beyond that.
        rows=db.execute("SELECT date(at/1000,'unixepoch','+3 hours'),count(*),sum(src='cloud'),sum(heard) FROM formula GROUP BY 1").fetchall()
        db.executemany('INSERT OR REPLACE INTO daylog VALUES(?,?,?,?)',rows)
        db.execute('DELETE FROM formula WHERE at<?',(cutoff,))
        return [dict(day=d,picks=p,cloud=c,read=r) for d,p,c,r in db.execute('SELECT * FROM daylog ORDER BY day DESC LIMIT 90')]
def build(api,at):
    m=mem.build(S,at,api)
    try:
        from p7_identity import summary
        info=summary(S,at)
        if set(info)=={'name','city','verified','life','day','sun','moon','rising','longitude','phase','skySign'} and info['name']=='Алексей' and info['city']=='Минск':
            m['identity']=info
    except (OSError,ImportError,ValueError,TypeError,KeyError,RuntimeError):
        pass
    try:
        series=json.loads((S/'p8-series.json').read_text())
        if -15000<=at-series['at']<=200000 and len(series['sequence'])==16:
            m['series8']={k:series[k] for k in ('at','base','loss','unique','programs')}
            m['series8']['sequence']=[dict(text=o['text'],topic=o['topic']) for o in series['sequence']]
    except (OSError,KeyError,TypeError,ValueError):pass
    hist=ledger(S,at)
    m['days']=[r for r in hist if r['day']>=mem.minsk_day(at-13*DAY)]
    m['since']=max(m['since'],(at+10800000)//DAY*DAY-10800000-13*DAY)
    m['events']=sum(a['count'] for a in m['themes'])
    n=api['swarm']['network']
    p=api['p5']['cloud']
    m['strategies']=[dict(name=x['name'],n=x['n'],wins=x['wins']) for x in p['arms']]
    m['nodes']=[]
    def node(name,stamp,detail,limit=100000,ok=True):
        fresh='live' if ok and 0<stamp<=at+10000 and stamp>=at-limit else 'stale'
        m['nodes'].append(dict(name=name,at=stamp,detail=detail,status=fresh if stamp else 'unknown'))
    for k,name in [('mac','MacBook'),('linux','Linux')]:
        z=n[k]
        node(name,z.get('at',0),f"Исполнителей — {z.get('workers',0):,}. Чтений за минуту — {z.get('rate',0):,}".replace(',',' '),ok=z.get('status')=='live')
    series=m.get('series8')
    title8='Серии за минуту · 262 144. Разных фраз в выбранной серии · '+str(series['unique'])+' из 16' if series else 'Вычисления каждую минуту. Результаты поступают в планировщик'
    node('Cloudflare · расчёты',api['p4']['cloud']['at'],title8,200000)
    node('Cloudflare · редактор',p['at'],f"Сравнений — {p['compared']}. Принято — {p['wins']}",2100000,ok=p.get('synced'))
    node('Память · SQLite',at,'Личная история, архив формул и подтверждения чтений на Mac')
    node('Календарь · Минск',api['p4']['at'],f"Окон в расписании — {len(api['p4']['plan']['hours'])}",180000)
    # P9: local data exchange. Network calls stay out of the projection.
    try:
        az=Path(__file__).resolve().parents[2]/'hram-azure-p9/state'
        if series and az.is_dir() and at<1802476800000:
            save(az/'feed.json',{'at':series['at'],'sequence':series['sequence']})
        rec=json.loads((az/'receipt.json').read_text())
        if rec.get('indexed') and rec.get('ready'):
            node('Azure · смысл',int(rec['at']),f"Разных фраз — {int(rec['unique'])} из 16. Карта сходства сохранена.",14400000)
        voice=json.loads((az/'audio.json').read_text())
        if voice.get('size') and (az/'voice.mp3').stat().st_size==voice['size']:
            length=round(voice['size']/6000)
            before=float(voice['original']); after=float(voice['final'])
            node('Azure · голос',int(voice['produced']),f"Запись {length//60}:{length%60:02d} · штраф за повторы {before:.2f} → {after:.2f}".replace('.',','),14400000)
    except (OSError,ValueError,TypeError,KeyError):
        pass
    m['milestones']=[
        dict(name='Рой',detail='MacBook и Linux выполняют чтения и обмениваются счётчиками.'),
        dict(name='Город',detail='У каждого участника есть карточка, время активности и последние записи.'),
        dict(name='Личный ритм',detail='Календарь задаёт время. История помогает избегать повторов.'),
        dict(name='Формулы',detail='Локальный генератор формирует варианты и проверяет новизну.'),
        dict(name='Редактор',detail='Модель сравнивает пару дважды, меняя порядок. Алгоритм учитывает согласованные решения.'),
        dict(name='Храм',detail='Веб-панель получает копию состояния через D1. Дневные итоги сохраняются отдельно от списка фраз.')]
    m['sync']=dict(mode='local',at=at,cloudAt=0)
    return m,hist
def publish():
    ap={k:fetch(k) for k in ('state','swarm','personal','p4','p5')}
    at=now()
    m,hist=build(ap,at)
    try:
        from p9_roll import roll
        roll(S,at)
    except Exception as err:
        save(S/'p9-roll-error.json',dict(at=at,error=type(err).__name__))
    from p10_projection import attach
    attach(m)
    stamp=S/'hram-sync.json'
    if stamp.exists():m['sync']['cloudAt']=json.loads(stamp.read_text()).get('at',0)
    save(S/'hram-history.json',hist)
    if '--local' in sys.argv:
        from p11_music import attach as album
        album(m,None)
        save(S/'hram-memory.json',m)
        return
    ap['state'].pop('owner',None)
    ap['state']['temple']='Храм'
    try:
        from p9_voice import upload
        m['voice9']=upload(ROOT,push,save)
    except Exception as err:
        save(S/'p9-voice-error.json',dict(at=at,error=type(err).__name__))
    try:
        from p11_music import attach as album
        album(m,push)
    except Exception as err:
        save(S/'player11-error.json',dict(at=at,error=type(err).__name__))
    save(S/'hram-memory.json',m)
    ap['memory']=m
    people=fetch('hram-roster')
    if people['session']!=ap['state']['session'] or len(people['list'])!=sum(len(c['shamans']) for c in ap['state']['clans']):raise ValueError('roster')
    ap['people']={q['id']:dict(session=people['session'],now=people['now'],person=q) for q in people['list']}
    batch=[]
    for key,val in ap.items():
        raw=pack(val)
        if key in ('state','people'):
            raw=re.sub(r'(?<![А-Яа-яёЁ])Алекс[аa](?![А-Яа-яёЁ])','Алексея',raw)
            raw=re.sub(r'(?<![А-Яа-яёЁ])Алекс(?![А-Яа-яёЁ])','Алексей',raw)
        if re.search(r'(?i)(/Users/|/home/|BEGIN [A-Z ]*PRIVATE KEY|"(?:auth|token|password|secret|email|profile|account|credentials|apiKey|privateKey)"\s*:|eyJ[\w-]{18,}\.)',raw):raise ValueError('projection')
        raw=re.sub(r'\bмольба\b','формула',raw,flags=re.I)
        batch.append((WRITE,[key,at,body(raw)]))
    # Reconcile two newest nonempty days across midnight. Older history backfills once.
    for item in (hist if not stamp.exists() else hist[:2]):
        batch.append((DAILY,[item['day'],at,pack(item)]))
    updated=push(batch)
    if updated<len(ap):raise RuntimeError('stale')
    save(stamp,dict(at=at,updated=updated))
    m['sync']['cloudAt']=at
    save(S/'hram-memory.json',m)
    print(pack(dict(at=at,updated=updated,bytes=sum(len(z[1][-1]) for z in batch),days=len(hist),recent=len(m['recent']),people=len(ap['people']))))
if __name__=='__main__':
    os.umask(0o077)
    with (S/'hram-sync.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        try:
            if '--page' in sys.argv:
                html=(ROOT.parent/'electronic-church/public/index.html').read_text()
                dungeon=(ROOT.parent/'dungeon/index.html').read_text()
                assert '<title>Храм' in html and 'p6-state' in html and not re.search('мольб|церк|молитв',html,re.I)
                assert '<title>Храм · Темница</title>' in dungeon and 'Демо-счётчик, реальные платежи не подключены.' in dungeon
                at=now()
                print(push([(WRITE,['ui',at,body(html)]),(WRITE,['dungeon',at,body(dungeon)])]))
            else:publish()
        except Exception as e:
            save(S/'hram-error.json',dict(at=now(),error=type(e).__name__,line=__import__('traceback').extract_tb(e.__traceback__)[-1].lineno))
            if '--debug' in sys.argv: raise
            sys.exit(1)
