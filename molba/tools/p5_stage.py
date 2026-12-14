"""Build P5 from the signed-off pre-P5 backup. Use an empty destination."""
from pathlib import Path
import os,sys,json,hashlib,tarfile
os.umask(0o077)
root=Path(__file__).resolve().parents[1]
release=root/'state/releases/p5-20261213'
folder=Path(sys.argv[1])
out=folder/'electronic-church'
out.mkdir(parents=True)
pack=tarfile.open(release/'backup.tar')
for k,h in json.loads((release/'before.json').read_text()).items():
    raw=pack.extractfile(k).read()
    assert hashlib.sha256(raw).hexdigest()==h
    if k.startswith('temple/'):
        p=out/k[7:]
        p.parent.mkdir(exist_ok=True)
        p.write_bytes(raw)
    if k=='tools/p4_cycle.py':
        old=raw.decode()
        a='        d=once(Path(args.state_dir),args.offline)'
        assert old.count(a)==1
        (folder/'p4_cycle.py').write_text(old.replace(a,"""        if not args.offline and Path(args.state_dir)==STATE:
            from p5_cycle import cycle
            d=cycle(STATE)
        else:
            d=once(Path(args.state_dir),args.offline)"""))
api="""  if (url.pathname === '/api/p5') {
    const h={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    try {
      const file=path.join(nodeDir,'p5.json');
      if(fs.statSync(file).size>128000) throw Error();
      const body=JSON.parse(fs.readFileSync(file,'utf-8'));
      if(body.version!==1 || !Number.isSafeInteger(body.at) || !body.local || !body.cloud) throw Error();
      res.writeHead(200,h);
      return res.end(req.method==='HEAD'?undefined:JSON.stringify({version:1,at:body.at,cloud:body.cloud,local:body.local}));
    } catch {res.writeHead(503,h);return res.end(req.method==='HEAD'?undefined:'{}')}
  }
"""
def once(s,a,b):
    assert s.count(a)==1,(a,s.count(a))
    return s.replace(a,b)
f=out/'server.mjs'
anchor="  if (url.pathname === '/api/swarm')"
f.write_text(once(f.read_text(),anchor,api+anchor))
h=out/'public/index.html'
html=h.read_text()
p=root/'panel'
part=(p/'p5.html').read_text().replace("На доход, удачу и события не влияет.","Личные события здесь не измеряются.").replace(">Стало<",">Новая версия<").replace("источники метода","найденные публикации").replace(">Сохранено<",">Без пополнения<").replace("как выбирает","как выбирает")
js=(p/'p5.js').read_text()
js=js.replace("body;failed=false;","body;failed=body.cloud?.synced===false||!body.cloud?.at;").replace("['Вызовов',int(c.calls)]","""['Вызовов',int(c.calls)],['Сегодня, UTC',int(c.todayCalls)+' из 720'],['Оценка за сегодня',num(c.todayMicros)?'$'+(c.todayMicros/1000000).toFixed(4):'—'],['Следующая проверка',num(c.due)&&c.due>Date.now()?date(c.due):'По расписанию']""").replace("Источники проверены ","Поиск по названиям · ")
js=js.replace("data=body;failed", "if(!data&&body.cloud?.ideas?.length)topic=body.cloud.ideas[0].topic;data=body;failed")
part=part.replace('>Было<','>Вариант А<').replace('>Новая версия<','>Вариант Б<')
js=js.replace("  $('p5-before').textContent", """  if(has){
    $('p5-last-title').textContent=x.mode==='open'?'Две новые версии':'Проверка замены';
    $('p5-verdict').textContent=choice==='tie'?'Единого решения нет':x.mode==='open'?'Выбран вариант '+(choice==='A'?'А':'Б'):choice==='A'?'Оставлен исходный вариант А':'Принята новая версия Б';
  }
  $('p5-before').textContent""")
js=js.replace("['Вызовов',int(c.calls)]", "['Вызовов',int(c.calls)],['Новых в коллекции',int(c.discovered)],['Улучшено прежних',int(c.revised)]")
js=js.replace("num(c.researchAt)?", "num(c.researchAt)&&c.researchAt>0?")
assert '</script' not in js.lower()
anchor='<section class="p4" id="p4"'
html=once(html,anchor,part+'\n'+anchor)
html=once(html,'</style>',(p/'p5.css').read_text()+'\n</style>')
html=once(html,'</body>','<script>\n'+js+'\n</script>\n</body>')
for a,b in [('Выгодный договор','Свобода выбора'),('Деловое предложение','Свобода выбора'),('Лёгкий заработок','Свобода выбора'),('Внезапные деньги','Везение'),('Нежданная сумма','Достаток'),('Вызовов LLM','Вызовов редактора'),('Ответов по формату','Сравнено пар')]:
    html=html.replace(a,b)
# Same stable ids, same number of slots. Only change the six related practices.
practice=out/'personal-practices.json'
lit=out/'liturgy.json'
book=json.loads(practice.read_text())
data=json.loads(lit.read_text())
start=html.index('const practices=')+len('const practices=')
rows,n=json.JSONDecoder().raw_decode(html[start:])
new=[
('Мой день','Я выбираю ритм своего дня и оставляю время на то, что люблю.','Вспомнить момент, когда получилось поступить по своему желанию.'),
('Открытая дверь','Я открываю дверь новому и сам решаю, что впустить в свою жизнь.','Назвать про себя то, что хочется сохранить.'),
('Право на паузу','Я могу остановиться, перевести дыхание и услышать собственное желание.','Сделать короткую паузу, если хочется.'),
('Лёгкость','Я позволяю себе радоваться достатку и выбирать то, что мне по душе.','Представить, какой простой радости сегодня хочется.'),
('Моя свобода','Я ценю свободу менять решение, когда лучше понимаю себя.','Вспомнить одно решение, принятое без спешки.'),
('Время для себя','Я сам выбираю, чему посвятить этот час. Мне спокойно от этой мысли.','Дать себе минуту тишины.')]
rite=next(v for v in data['rites'] if v.get('topic')=='business_offer' and v.get('origin')=='molba-v1')
assert set(rite['phrases'])==set(book['business_offer'].values()) and len(rite['phrases'])==len(new)
for k,(title,t,action) in zip(book['business_offer'],new):
    r=next(x for x in rows if x['id']==k)
    i=rite['phrases'].index(book['business_offer'][k])
    r.update(title=title,text=t,action=action,sources=[])
    rite['phrases'][i]=t
    book['business_offer'][k]=t
rite['name']='Свобода выбора'
lit.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
practice.write_text(json.dumps(book,ensure_ascii=False))
h.write_text(html[:start]+json.dumps(rows,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')+html[start+n:])
print('P5 stage ready',len(rows),'practices')
