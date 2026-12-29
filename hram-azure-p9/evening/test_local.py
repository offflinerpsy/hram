"""No network. Simulate exact delivery boundary and a repeated dispatch."""
import os,sys,datetime as dt,asyncio,tempfile,json,types,pathlib,send,unittest.mock as mock
from pathlib import Path
from types import SimpleNamespace as Obj
os.environ.update(TELEGRAM_BOT_TOKEN='test-only-placeholder',HRAM_TELEGRAM_CHAT_ID='123456789',HRAM_TELEGRAM_BOT_USERNAME='hram_test_bot')
seen=[]
class Fake:
 username='hram_test_bot'
 def __init__(self,c):pass
 async def __aenter__(self):return self
 async def __aexit__(self,*a):pass
 async def get_chat(self,owner):return Obj(id=owner,username='test_owner',type='private')
 async def send_audio(self,**k):
  assert k['duration']==60 and k['chat_id']==123456789
  assert len(k['audio'].read())>800000
  assert k['disable_notification'] is False and '13.12.2026' in k['caption'] and 'Храм' in k['caption']
  seen.append(k['title'])
  return Obj(chat=Obj(id=k['chat_id']),message_id=101,audio=Obj(duration=60))
def dtat(s):return dt.datetime.fromisoformat(s).replace(tzinfo=send.tz)
assert send.target(dtat('2026-12-14T00:00'))==dt.date(2026,12,13)
assert send.target(dtat('2027-01-01T00:00'))==dt.date(2026,12,31)
assert send.target(dtat('2026-12-13T23:59')) is None
assert send.target(dtat('2026-12-14T00:25')) is None
send.today=lambda:dtat('2026-12-14T00:00')
with tempfile.TemporaryDirectory() as d:
 marker=Path(d)/'collected'
 day=dt.date(2026,12,13)
 end=int(send.today().timestamp()*1000)
 for value in (None,'',str(end-1),'invalid',str(end+60000),str(end)):
  if value is not None:marker.write_text(value)
  assert send.collected_after(day,Path(d),0)==(value==str(end))
 t=types.ModuleType('telegram');t.Bot=Fake
 e=types.ModuleType('telegram.error');e.RetryAfter=TimeoutError
 f=types.ModuleType('dotenv');f.load_dotenv=lambda _:None
 g=types.ModuleType('gateway.config');g.Platform=Obj(TELEGRAM='t');g.load_gateway_config=lambda:Obj(platforms={'t':Obj(token=None)})
 with mock.patch.dict(sys.modules,{'telegram':t,'telegram.error':e,'dotenv':f,'gateway.config':g}):
  r=Path(d)/'test.receipt'
  synthetic=Path(d)/'synthetic.mp3';synthetic.write_bytes(bytes(900001))
  for i in (1,2):
   asyncio.run(send.telegram(dt.date(2026,12,13),synthetic,r,dict(sha256='test')))
  assert len(seen)==1 and json.loads(r.read_text())['message_id']==101
print('PASS: midnight, year boundary, late guard, audio payload, single delivery, receipt. No network.')
