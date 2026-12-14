from pathlib import Path
import json,re,subprocess,sys,hashlib
root=Path(__file__).resolve().parents[1]
rel=root/'state/releases/p7-20261213'
src=rel/'before'
dst=rel/'qa'
pane=root/'panel'
def get(k):return (pane/k).read_text().strip()
def one(data,x,y):
    if data.count(x)!=1:raise ValueError((x[:47],data.count(x)))
    return data.replace(x,y)
h=(src/'index.html').read_text()
h=one(h,get('scene.js'),get('scene7.js'))
h=one(h,'</style>',get('p7.css')+'\n</style>')
h=one(h,'<body>','<body data-room="temple">')
a=h.index('<nav aria-label="Разделы">');b=h.index('</nav>',a)+6
h=h[:a]+"""<nav aria-label="Разделы"><a href="#temple" aria-current="page">Город</a><a href="#p5">Формулы</a><a href="#memory">Память</a><a href="#swarm">Рой</a><a href="#chronicle">Летопись</a></nav>"""+h[b:]
h=one(h,'<div class="glass zoom"','''<button id="help7" class="glass" aria-label="Как смотреть город" title="Как смотреть город" aria-haspopup="dialog">?</button>
    <div class="glass zoom"''')
h=one(h,'<section class="prayer" id="reading"',get('rhythm7.html')+'\n<section class="prayer" id="reading"')
h=one(h,'<div class="lower">','''<div class="lower">
<div hidden class="p7-note" id="subnav7"><a href="#p5">Редактор</a><a href="#p4">Расписание</a><a href="#pn">Мой ритм</a></div>''')
h=one(h,'<dialog id="practice-dialog"',get('p7.html')+'\n<dialog id="practice-dialog"')
h=h.replace('До резонанса','До общей волны').replace('Голосов роя','Участников роя').replace('Чтений за 14 дней','Формул прочитано').replace('Ковены','Дома').replace('выберите жителя','выберите жителя').replace('дом ковена','дом группы').replace('список служителей','список участников').replace('К жрецу','К участнику').replace("+' ковенов'","+' домов'").replace("'Идёт обряд · '","'Читает · '").replace("'К алтарю · '","'Далее · '").replace("+' обрядов'","+' чтений'").replace("+' обряда'","+' чтения'").replace("'обряд','обряда','обрядов'","'чтение','чтения','чтений'").replace('Глава ковена','Глава дома').replace('Служитель','Участник').replace('служителя','участника').replace('служителей','участников').replace('служитель','участник').replace('Ковен ·','Дом ·').replace('Ковен</','Дом</')
h=h.replace('feedLimit=10','feedLimit=5').replace('feedLimit+=15','feedLimit+=5')
a=h.index('  const navItems=');b=h.index("  document.querySelectorAll('dialog [data-close]')",a)
h=h[:a]+get('p7.js')+'\n'+h[b:]
h=one(h,"    if(e.key==='Escape'&&cinema)theatre(false);","    if(document.body.dataset.room!=='temple')return;\n    if(e.key==='Escape'&&cinema)theatre(false);")
h=one(h,"      art?.follow(index);","      if(document.body.dataset.room!=='temple'){history.pushState(null,'','#temple');panel7.navigate();art?.resize()}\n      art?.follow(index);")
h=one(h,'data=next;failed=false;',"""data=next;failed=false;
  document.dispatchEvent(new CustomEvent('hram:hours',{detail:next}));""")
h=one(h,'data=body;failed=false;',"""data=body;failed=false;
    document.dispatchEvent(new CustomEvent('hram:memory',{detail:body}));""")
h=h.replace("    if(!frozen&&e.type!==","    if(document.body.dataset.room==='chronicle'&&!frozen&&e.type!==")
h=one(h,"document.body.dataset.room=page;","document.body.dataset.room=page;if(page==='chronicle'&&temple&&!frozen)feedView();")

# Long-lived personal logs stay untouched, only normalise render data.

def fix_expr(name):
    return name+".replace(/(?<![а-яё])Алекс[аa](?![а-яё])/gu,'Алексея').replace(/(?<![а-яё])Алекс(?![а-яё])/gu,'Алексей')"
h=h.replace("element('p',e.text)","element('p',"+fix_expr("(e.text||'')")+")")
h=h.replace('data=await response.json();','data=await response.json();')
h=h.replace("el('p', 'person-text', entry.text)","el('p', 'person-text', "+fix_expr("entry.text")+")")
h=one(h,"    const refresh=!temple||data.session!==temple.session||data.serial!==serial;","""    const refresh=!temple||data.session!==temple.session||data.serial!==serial;
    const seenSerial=serial;
    if(data.snapshotAt && temple && data.session===temple.session && data.serial>seenSerial && Date.now()-data.snapshotAt<100000){
      for(const e of data.feed.filter(row=>row.type==='rite'&&row.id>seenSerial&&keys.has(row.actor)).slice(-4)){
        art?.completed(keys.get(e.actor),!!topics[e.topic]);
      }
    }""")
h=h.replace("set('intent',temple.intent+' '+temple.seal)","set('intent',"+fix_expr("(temple.intent||'')")+"+' '+temple.seal)")
h=h.replace("обрядов,","чтений,")
# P7.1. Keep canonical names intact for feed lookups and translate at display boundaries.
for old,new in [
 ('Последний указ или обряд','Последнее действие'),('Последний обряд','Последнее чтение'),('последний обряд был','последнее чтение было'),('последнего обряда','последнего чтения'),('Обрядов','Чтений'),('обрядов','чтений'),('Обряд','Чтение'),('обряды','чтения'),('общему обряду','общему чтению'),('обряду','чтению'),('обряде','чтении'),('Идёт обряд','Идёт чтение'),('Собирается к алтарю','Готовится к чтению'),
 ('Вождь ковена','Глава дома'),('Шаман ковена','Участник дома'),('Шаман','Участник'),('Вождь','Глава'),('Соседние служители','Другие участники'),('ковенов','домов'),('ковена','дома'),('ковену','дому'),('ковен','дом'),('Ковен','Дом'),('над каменным алтарём','над площадью')
]:h=h.replace(old,new)
h=one(h,"    if(!clan||!$('clan-dialog').open)return;","""    if(!clan||!$('clan-dialog').open)return;
    set('clan-title',clan.name.replace(/^Ковен /,'Дом '));""")
h=one(h,"[i,c.name]","[i,c.name.replace(/^Ковен /,'Дом ')]")
h=one(h,"const house = text(clan && clan.name),","const house = text(clan && clan.name).replace(/^Ковен /,'Дом '),")
h=one(h,"id=>temple?.clans[id]?.name);","id=>temple?.clans[id]?.name?.replace(/^Ковен /,'Дом '));")
h=one(h,"meta.append([e.clan,","meta.append([e.clan?.replace(/^Ковен /,'Дом '),")
h=one(h,"</style>","#clan-title{font-size:clamp(21px,4.6vw,30px);line-height:1.15;text-wrap:balance}</style>")
# Keep URL fragments and every detail section reachable.
for name in ['memory','p4','p5','pn','swarm','chronicle']:
    h,n=re.subn('(<section [^>]*id="'+name+'")',r'\1 hidden',h)
    assert n==1
for block in re.findall(r'<script>(.*?)</script>',h,re.S):subprocess.run(['node','--check','-'],input=block,text=True,check=True)
assert '<title>Храм' in h and not re.search('мольб|церк|молитв',h,re.I)
(dst/'index.html').write_text(h)
l=(src/'liturgy.json').read_text()
assert json.loads(l)['owner']=='Алекса'
l=l.replace('Алекса','Алексея')
assert json.loads(l)['owner']=='Алексея'
(dst/'liturgy.json').write_text(l)
sy=(src/'p6_sync.py').read_text()
sy=one(sy,'    m=mem.build(S,at,api)',"""    m=mem.build(S,at,api)
    try:
        from p7_identity import summary
        info=summary(S,at)
        if set(info)=={'name','city','verified','life','day','sun','moon','rising','longitude','phase','skySign'} and info['name']=='Алексей' and info['city']=='Минск':
            m['identity']=info
    except (OSError,ImportError,ValueError,TypeError,KeyError,RuntimeError):
        pass""")
sy=one(sy,"        raw=pack(val)","""        raw=pack(val)
        if key in ('state','people'):
            raw=re.sub(r'(?<![А-Яа-яёЁ])Алекс[аa](?![А-Яа-яёЁ])','Алексея',raw)
            raw=re.sub(r'(?<![А-Яа-яёЁ])Алекс(?![А-Яа-яёЁ])','Алексей',raw)""")
compile(sy,'sync','exec')
(dst/'p6_sync.py').write_text(sy)
print(len(h),len(l),len(sy))
