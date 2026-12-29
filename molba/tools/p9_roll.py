"""Incremental, de-identified sonification ledger. Never upload phrase text."""
import hashlib,sqlite3,time
from pathlib import Path
DAY=86400000
def roll(s,at,force=False):
 home=Path(__file__).resolve().parents[2]/'hram-azure-p9/evening/state'
 db=home/'scores.db'
 last=home/'collected'
 if not force and last.exists() and at-last.stat().st_mtime*1000<115000 and 120000<=(at+10800000)%DAY<DAY-90000:return
 if not home.is_dir():return
 with sqlite3.connect(db,timeout=.45) as con:
  con.execute('CREATE TABLE IF NOT EXISTS events(key TEXT PRIMARY KEY,at INTEGER,theme INTEGER,hash TEXT,heard INTEGER)')
  con.execute('CREATE INDEX IF NOT EXISTS by_time ON events(at)')
  since=(at+10800000)//DAY*DAY-10800000-DAY
  # A fresh P5 row must not cut off a lagging P4 import.
  con.execute('CREATE TABLE IF NOT EXISTS cursors(source TEXT PRIMARY KEY,at INTEGER NOT NULL)')
  for dbname in ('p4-lab.db','p5-lab.db'):
   prior=con.execute('SELECT at FROM cursors WHERE source=?',(dbname,)).fetchone()
   edge=prior[0] if prior and not force and (at+10800000)%DAY>=120000 else 0
   newest=edge
   c=sqlite3.connect((s/dbname).as_uri()+'?mode=ro',uri=True,timeout=.5)
   try:
    for i,ts,topic,text in c.execute('SELECT id,at,topic,text FROM picks WHERE at>=? AND at<=?',(max(since,edge-600000),at)):
     if topic not in ('windfall','money_surprise','business_offer','reserve','debt_relief'):continue
     newest=max(newest,ts)
     tag=('windfall','money_surprise','business_offer','reserve','debt_relief').index(topic)
     finger=hashlib.sha256((' '.join(text.casefold().split())).encode()).hexdigest()
     con.execute('INSERT OR IGNORE INTO events VALUES(?,?,?,?,0)',(hashlib.sha256(i.encode()).hexdigest(),ts,tag,finger))
    con.execute('INSERT OR REPLACE INTO cursors VALUES(?,?)',(dbname,newest))
   finally:c.close()
  h=sqlite3.connect((s/'hram-memory.db').as_uri()+'?mode=ro',uri=True,timeout=.5)
  try:
   con.executemany('UPDATE events SET heard=1 WHERE key=? and heard=0',((hashlib.sha256(i.encode()).hexdigest(),) for i, in h.execute('select id from formula where heard=1 and at>=?',(since,))))
  finally:h.close()
  con.execute('delete from events where at<?',(since-6*DAY,))
 # Publish the input time only after both sources have committed. A roll
 # started before midnight can finish afterwards, so mtime alone is unsafe.
 marker=last.with_suffix('.tmp')
 marker.write_text(str(int(at)),encoding='ascii')
 marker.replace(last)
