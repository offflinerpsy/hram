"""Hram evening audio. The only delivery target is the owner's private chat."""
import os,pathlib,time,datetime as dt,sys,subprocess,fcntl,hashlib,json,sqlite3,tempfile,logging
from zoneinfo import ZoneInfo
from pathlib import Path
os.umask(0o077)
here=Path(__file__).resolve().parent
os.chdir(here)
tz=ZoneInfo(os.environ.get('HRAM_TIMEZONE','Europe/Minsk'))
idx=Path('state')
today=lambda:dt.datetime.now(tz)
def write(path,obj):
 temp=path.with_suffix('.writing');temp.write_text(json.dumps(obj,ensure_ascii=False));temp.replace(path)
def single(rows):
 h=hashlib.sha256()
 counts=[0]*5
 for (at,theme,fingerprint,heard) in rows:
  counts[theme]+=1+heard
  h.update((str(at)+'|'+str(theme)+'|'+fingerprint+'|'+str(heard)+'\n').encode())
 sig=h.hexdigest()
 top=[j for j,v in enumerate(counts) if v==max(counts)]
 return dict(hash=sig,best=top[int(sig[8:16],16)%len(top)],read=sum(r[3] for r in rows)/len(rows))
def render(day,directory):
 start=int(dt.datetime.combine(day,dt.time(),tz).timestamp()*1000)
 with sqlite3.connect('file:state/scores.db?mode=ro',uri=True,timeout=2) as db:
  rows=db.execute('select at,theme,hash,heard from events where at>=? and at<? order by at,key',(start,start+86400000)).fetchall()
 if not rows:raise ValueError('empty day')
 n=min(len(rows),23)
 bins=[single(rows[len(rows)*i//n:len(rows)*(i+1)//n]) for i in range(n)]
 if n<23:bins=[bins[j*n//23] for j in range(23)]
 meta=dict(day=str(day),events=len(rows),distinct=len(set(r[2] for r in rows)),read=sum(r[3] for r in rows),themes=len(set(r[1] for r in rows)),first=rows[0][0],last=rows[-1][0],digest=single(rows)['hash'],bins=bins)
 directory.mkdir(exist_ok=True,parents=True)
 audio=directory/('Hram-'+str(day)+'.mp3')
 with tempfile.TemporaryDirectory(dir=directory) as tmp:
  tmp=Path(tmp);s=tmp/'mix.json';raw=tmp/'sound.raw';out=tmp/'track.mp3'
  write(s,meta)
  subprocess.run(['node','mix.cjs',str(s),str(raw)],check=True,timeout=15)
  assert raw.stat().st_size==44100*60*4
  subprocess.run(['ffmpeg','-hide_banner','-nostdin','-v','error','-f','s16le','-ar','44100','-ac','2','-i',str(raw),'-map_metadata','-1','-c:a','libmp3lame','-b:a','128k','-metadata','artist=Храм','-metadata','title=Вечерняя минута · '+day.strftime('%d.%m.%Y'),str(out)],check=True,timeout=20)
  z=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=channels,duration','-of','json',str(out)],timeout=4))['streams'][0]
  assert z['channels']==2 and abs(float(z['duration'])-60)<.1 and 850000<out.stat().st_size<1100000
  out.replace(audio)
 meta.pop('bins')
 meta.update(sha256=hashlib.sha256(audio.read_bytes()).hexdigest(),seconds=60,channels=2)
 write(audio.with_suffix('.json'),meta)
 print('render',day,len(rows),meta['distinct'],meta['read'],meta['themes'],audio.stat().st_size,flush=True)
 return audio,meta
def target(now):
 if now.hour==0 and now.minute<25:return now.date()-dt.timedelta(days=1)
def collected_after(day, index, timeout=35):
 # Wait for the completed import covering the day boundary, not the mtime
 # of an import that may have begun on the previous day.
 end=int(dt.datetime.combine(day+dt.timedelta(days=1),dt.time(),tz).timestamp()*1000)
 deadline=time.monotonic()+timeout
 while True:
  try:
   stamp=int((index/'collected').read_text(encoding='ascii'))
   if end<=stamp<=int(today().timestamp()*1000)+5000:return True
  except (OSError,ValueError):pass
  if time.monotonic()>=deadline:return False
  time.sleep(1)


def readonly():
 return '--probe' in sys.argv
async def telegram(day,audio,receipt,meta):
 logging.disable(logging.CRITICAL)
 from dotenv import load_dotenv
 load_dotenv(Path(os.environ.get('HRAM_ENV_FILE', str(here.parents[1]/'.env'))))
 from telegram import Bot
 from telegram.error import RetryAfter
 owner=int(os.environ['HRAM_TELEGRAM_CHAT_ID'])
 expected_bot=os.environ['HRAM_TELEGRAM_BOT_USERNAME'].lstrip('@').casefold()
 async with Bot(os.environ['TELEGRAM_BOT_TOKEN']) as bot:
  if bot.username.casefold()!=expected_bot:raise RuntimeError('bot mismatch')
  dst=await bot.get_chat(owner)
  if owner<=0 or dst.id!=owner or dst.type!='private':raise RuntimeError('target mismatch')
  if readonly():print('private destination verified, no send');return
  if target(today())!=day or receipt.exists():return
  flags=dict(day=str(day),attempted=today().isoformat(),sha256=meta['sha256'],state='pending')
  with receipt.open('x') as f:json.dump(flags,f)
  try:
   with audio.open('rb') as media:
    result=await bot.send_audio(chat_id=owner,audio=media,filename=audio.name,duration=60,performer='Храм',title='Вечерняя минута · '+day.strftime('%d.%m'),caption='Храм · Вечерняя минута за '+day.strftime('%d.%m.%Y')+'\nМузыка дня · 60 секунд',disable_notification=False,read_timeout=38,write_timeout=40)
  except RetryAfter as e:
   wait=int(e.retry_after.total_seconds() if hasattr(e.retry_after,'total_seconds') else e.retry_after)
   write(receipt.with_suffix('.retry'),dict(after=time.time()+wait+2));receipt.unlink();raise
  if result.chat.id!=owner or not result.audio or not result.message_id:raise RuntimeError('ambiguous')
  flags.update(state='sent',sent=today().isoformat(),message_id=result.message_id,duration=result.audio.duration if isinstance(result.audio.duration,int) else int(result.audio.duration.total_seconds()))
  write(receipt,flags);print('sent',day,result.message_id)
def main():
 idx.mkdir(parents=True,exist_ok=True)
 lock=(idx/'dispatch.lock').open('a');fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
 now=today()
 if '--preview' in sys.argv:render(now.date(),Path('preview'));return
 if '--probe' in sys.argv:
  import asyncio
  asyncio.run(telegram(None,None,None,None));return
 if '--scheduled' not in sys.argv:raise ValueError('explicit mode')
 day=target(now)
 if day is None:print('outside dispatch window');return
 receipt=idx/(str(day)+'.receipt')
 if receipt.exists():print('delivery already attempted',day);return
 if receipt.with_suffix('.retry').exists() and time.time()<json.loads(receipt.with_suffix('.retry').read_text())['after']:return
 if not collected_after(day,idx):
  print('waiting for completed day import',day)
  return
 audio,meta=render(day,Path('tracks'))
 import asyncio
 asyncio.run(telegram(day,audio,receipt,meta))
 for path in Path('tracks').glob('Hram-*'):
  if path.suffix in ('.mp3','.json') and path.stat().st_mtime<time.time()-15*86400:path.unlink()
if __name__=='__main__':
 try:main()
 except Exception as e:
  import traceback
  print(today().isoformat(),type(e).__name__,type(e.__cause__).__name__,[(Path(f.filename).name,f.lineno) for f in traceback.extract_tb(e.__traceback__)][-7:],flush=True)
  sys.exit(1)
