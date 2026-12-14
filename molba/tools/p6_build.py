from pathlib import Path
import sys,json,os,shutil,subprocess,hashlib,re
os.umask(0o077)
root=Path(__file__).resolve().parents[1]
p=root/'panel'
r=root/'state/releases/p6-20261213'
app=root.parent/'electronic-church'
def once(text,before,after):
    assert text.count(before)==1,before
    return text.replace(before,after)
server=(r/'server.mjs').read_text()
anchor="  if (url.pathname === '/api/p5')"
server=once(server,anchor,"""  if(url.pathname==='/api/memory'||url.pathname==='/api/history'){
    const h={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'};
    try {
      const file=path.join(nodeDir,url.pathname==='/api/memory'?'hram-memory.json':'hram-history.json');
      if(fs.statSync(file).size>300000)throw Error();
      const data=JSON.parse(fs.readFileSync(file,'utf8'));
      if(!Array.isArray(data)&&!Number.isSafeInteger(data.at))throw Error();
      res.writeHead(200,h);return res.end(req.method==='HEAD'?undefined:JSON.stringify(data));
    }catch{res.writeHead(503,h);return res.end('{}')}
  }
  if(url.pathname==='/api/hram-roster' && ['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){
    res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
    return res.end(req.method==='HEAD'?undefined:JSON.stringify({session,now:Date.now(),list:faithful.map(f=>city.person(f.id))}));
  }
"""+anchor)
h=(r/'index.html').read_text()
mapping=[('Мольба · Храм достатка','Храм · Пространство намерений'),('>Мольба</a>','>Храм</a>'),('К мольбе','К намерению'),('Сохранить мольбу','Сохранить формулу'),('с мольбой','с формулой'),('Мольбы','Формулы'),('Мольб за минуту','Чтений за минуту'),('стили мольбы','стили формул'),('Денежные мольбы','Формулы достатка'),('из свода мольб','из сборника формул'),('содержание мольб','содержание формул'),('Мольба','Формула'),('мольба','формула'),('мольбы','формулы'),('мольб','чтений'),('только на этом Mac','на MacBook'),('расписание храма на этом устройстве','расписание Храма на MacBook'),('только на Mac','на Mac')]
for a,b in mapping:h=h.replace(a,b)
h=h.replace("'формула','формулы','чтений'","'чтение','чтения','чтений'").replace("e.clan,e.method,","e.clan,(e.method||'').replace(/мол[ь]ба/gi,'формула'),")
h=h.replace("set('temple-name',temple.temple)","set('temple-name','Храм')")
h=once(h,'<a href="#temple">Храм</a><a href="#swarm">','<a href="#memory">Память</a><a href="#p5">Формулы</a><a href="#swarm">')
css="""
@media(min-width:761px) and (max-width:1040px){body>header nav{gap:15px;font-size:13px}body>header .status{padding-right:8px;margin-right:1px;font-size:12px}}
@media(max-width:760px){body>header{display:grid;grid-template-columns:1fr auto;height:auto;grid-template-rows:60px 39px}body>header nav{position:static;transform:none;display:flex;grid-column:1/-1;grid-row:2;width:100%;justify-content:space-between;gap:8px;font-size:13px}.tools{grid-row:1;grid-column:2}.tools .status{font-size:11px;margin:0 3px 0 0}}
@media(max-width:385px){.brand{font-size:15px;letter-spacing:.09em}.brand svg{width:24px}.tools .icon{width:37px}.tools .status{padding-right:5px;gap:5px}}
.p6 details{margin:13px 0 6px}.p6 details summary{cursor:pointer;color:var(--gold);font-size:14px}.p6 .p6-row{display:grid;grid-template-columns:1.25fr repeat(3,1fr);gap:6px;margin:6px 0;font-size:13px;text-align:right}.p6-row>:first-child{text-align:left}.p6 .p6-row span{min-width:0;overflow-wrap:anywhere}
.p6 .p6-days-list li{cursor:default}.p6 .p6-days-list li time{white-space:nowrap}
#cloud-strip{font-size:12px;text-align:center;padding:7px 12px;color:#bec9d7;background:#101828;line-height:1.4}#cloud-strip[data-stale="1"]{color:#f3cf90}
"""
part=(p/'p6.html').read_text().replace('Последний выбор и факт чтения — не мера удачи и не прогноз.','Счётчики отражают работу программы. Формула засчитывается один раз после успешного чтения.').replace('Чтений за 14 дней','Формул прочитано').replace('История 14 дней','По дням').replace('Узлы Храма','Как работает Храм').replace('Этапы проекта','Устройство проекта').replace('>Архив<','>Записей в архиве<').replace('>Стратегии<','>Стратегии редактора<')
part=once(part,'id="p6-days-note">—</p>','id="p6-days-note">—</p><details id="p6-more"><summary>Точные значения за последние 90 дней</summary><div id="p6-history"></div></details>')
js=(p/'p6.js').read_text().replace('Из них отклонено ','Повторов предотвращено · ').replace("s.mode==='cloud'?'Синхронизация: облако':s.mode==='local'?'Синхронизация: локально':'Синхронизация: —'","s.mode==='cloud'?'Cloudflare':'MacBook'").replace("num(s.cloudAt)?' · облако на '+date(s.cloudAt):''","s.mode==='local'&&s.cloudAt?' · отправлено в облако '+date(s.cloudAt):''").replace("str(x.name)).slice(0,8),strat","str(x.name)).slice(0,12),strat").replace("list.map(d=>{const li=el('li');","list.map(d=>{const li=el('li');li.title=d.day+' · '+d.picks+' / '+d.cloud+' / '+d.read;").replace("Дни по Минску · ','","Дни по Минску · ','").replace("' из 14 · полоски слева направо: выборы, формулы из облака, чтения'","' из 14 · отборы, из них облачных, прочитано'").replace("strat,1,x=>int(x.wins)","strat.map(x=>({...x,count:x.wins})),1,x=>int(x.wins)").replace("query=str(e.target.value,80);render()","query=str(e.target.value,80);recent()").replace("С '+date(data.since,false)","За период до 14 дней'").replace("slice(0,8),strat","slice(0,12),strat")
js=once(js,'function milestones(){',"""$('p6-more').addEventListener('toggle',async()=>{
 if(!$('p6-more').open)return;
 const box=$('p6-history');box.textContent='Загрузка…';
 try{
 const resp=await fetch('/api/history',{cache:'no-store'});if(!resp.ok)throw Error();
 const rows=await resp.json();if(!Array.isArray(rows))throw Error();
 box.replaceChildren();
 for(const row of [['День','Отборы','Облако','Чтения'],...rows.slice(0,90).map(r=>[dayLabel(r.day),int(r.picks),int(r.cloud),int(r.read)])]){
  const div=el('div','p6-row');for(const c of row)div.append(el('span','',c));box.append(div);
 }
 }catch{box.textContent='Не удалось обновить историю'}
});
function milestones(){""")
assert '</script' not in js
h=once(h,'</style>',(p/'p6.css').read_text()+css+'</style>')
h=once(h,'<section class="p5" id="p5"',part+'\n<section class="p5" id="p5"')
h=once(h,'</body>','<script>\n'+js+'\n</script></body>')
h=once(h,'<main>','<div id="cloud-strip" role="status" hidden></div><main>')
h=once(h,'  function stream(){',"""  const inCloud=location.hostname==='hram.example.workers.dev';
  function stream(){
    if(inCloud)return;""")
h=once(h,'connection(true);facts();updateCity();if(refresh',"""if(inCloud){
      const age=Math.max(0,Date.now()-data.snapshotAt);
      const bar=$('cloud-strip');bar.hidden=false;bar.dataset.stale=age>100000?'1':'0';
      const mark=new Date(data.snapshotAt).toLocaleString('ru-RU',{timeZone:'Europe/Minsk',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'});
      bar.textContent=(age>100000?'Архивный снимок. MacBook давно не обновлял данные · ':'Cloudflare · Последняя синхронизация ')+mark+' · Минск';
      clockDelta=0;
    }
    connection(!inCloud||Date.now()-data.snapshotAt<=100000);facts();updateCity();if(refresh""")
h=h.replace('if(Date.now()-latest>45000)connection(false);',"""if(Date.now()-latest>45000){connection(false);if(inCloud){$('cloud-strip').hidden=false;$('cloud-strip').dataset.stale='1';$('cloud-strip').textContent='Нет связи. Показаны сохранённые данные. Обновите страницу для повторного входа.'}}""")
h=h.replace('requestSwarm()},4000)','requestSwarm()},inCloud?20000:4000)').replace('requestState()},35000)','requestState()},inCloud?20000:35000)').replace("if(!document.hidden&&(!connected||!liveStream","if(!inCloud&&!document.hidden&&(!connected||!liveStream")
assert not re.search('мольб|церк|молитв',h,re.I)
out=r/'build'
out.mkdir(exist_ok=True)
for k,text in [('server.mjs',server),('index.html',h)]:
    (out/k).write_text(text)
subprocess.run(['node','--check',str(out/'server.mjs')],check=True)
for block in re.findall(r'<script>(.*?)</script>',h,re.S):
    subprocess.run(['node','--check','-'],input=block,text=True,check=True)
print('assembled',len(h.encode()),len(server.encode()))
