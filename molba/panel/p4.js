(()=>{
'use strict';
// «Живые формулы». Reads GET /api/p4 every 10 s while the tab is visible. Text nodes only, never markup.
const PERIOD=10000,MAX_AGE=180000,MINSK='Europe/Minsk';
const root=document.getElementById('p4');if(!root)return;
const $=id=>document.getElementById(id);
const TOPICS=['windfall','money_surprise','business_offer','reserve','debt_relief'];
const TOPIC={windfall:'Внезапные деньги',money_surprise:'Нежданная сумма',business_offer:'Выгодный договор',reserve:'Резерв',debt_relief:'Свобода от долгов'};
const SOURCE={local:'локально',cloud:'облако',hybrid:'гибрид'};
const STATUS={live:'Активно',cached:'Кэш',offline:'Нет связи'};
const nf=new Intl.NumberFormat('ru-RU');
const dtf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,hour:'2-digit',minute:'2-digit'});
const ddf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const num=v=>typeof v==='number'&&Number.isFinite(v);
const int=v=>num(v)?nf.format(Math.max(0,Math.round(v))):'—';
const dec=(v,d)=>num(v)?Math.abs(v).toFixed(d).replace('.',','):'—';
const boost=v=>num(v)?'×'+dec(v,2):'—';
const pct=v=>num(v)?Math.round(Math.min(1,Math.max(0,v))*100)+'%':'—';
const str=(v,n)=>typeof v==='string'?v.slice(0,n||160):'';
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const arr=v=>Array.isArray(v)?v:[];
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined&&txt!==null)n.textContent=String(txt);return n}
function rows(node,list){node.replaceChildren(...list.map(([k,v,gold])=>[el('dt','',k),el('dd',gold?'gold':'',v)]).flat())}
function plural(n,one,few,many){const m10=n%10,m100=n%100;return m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<12||m100>14)?few:many}
function span(ms){if(!num(ms)||ms<0)return'—';const s=Math.round(ms/1000),m=Math.floor(s/60),r=s%60;return m?`${m} ${plural(m,'минута','минуты','минут')} ${r?r+' с':''}`:`${s} с`}
function clock(ms){return num(ms)&&ms>0?dtf.format(new Date(ms)):'—'}
function date(ms){return num(ms)&&ms>0?ddf.format(new Date(ms)):'—'}
// Entries whose moment (default `at`, for hours `start`) is still ahead, soonest first.
function ahead(list,now,key){key=key||'at';return list.map(obj).filter(x=>num(x[key])&&x[key]>now).sort((a,b)=>a[key]-b[key])}

let data=null,failed=false,topic='windfall',view=null,cloudPrev=null,rate=null,busy=false,inited=false;

function status(){
  const now=Date.now(),fresh=!!(data&&num(data.at)&&now-data.at<MAX_AGE);
  const st=fresh?(failed?'cached':'live'):data?'cached':'offline';
  root.dataset.status=st;root.dataset.active=String(st==='live');
  $('p4-state').textContent=STATUS[st]+(data&&num(data.at)?' · '+clock(data.at):'');
  return st;
}
function metrics(){
  const a=obj(data.applied),l=obj(data.lab),p=obj(data.plan),now=Date.now(),t=data.tickSec;
  const tick=num(t)?t:a.tickSec;
  $('p4-m-tick').textContent=num(tick)?dec(tick,1)+' с':'—';
  $('p4-m-tick-note').textContent=num(tick)?(a.throttled?'Замедлено до базового темпа':'Без замедления'):'Нет данных о волнах';
  $('p4-m-plan').textContent=p.at?boost(p.boost):'—';
  $('p4-m-plan-note').textContent=p.until>now?(p.focus?'Фокус · ещё ':'Ритм · ещё ')+span(p.until-now):'План не активен';
  $('p4-m-waves').textContent=num(a.completed)&&num(a.waves)?int(a.completed)+' / '+int(a.waves):num(a.waves)?int(a.waves):'—';
  $('p4-m-waves-note').textContent=num(a.matched)?'Совпадений '+int(a.matched):'—';
  $('p4-m-used').textContent=int(l.used);
  $('p4-m-used-note').textContent=num(l.choices)?'Вариантов за раунд '+int(l.choices)+' · уникальных '+int(l.unique):'—';
  $('p4-plan-note').textContent=p.at?(p.focus?'Фокус':'Базовый ритм')+(p.until?' · до '+clock(p.until):''):'—';
  $('p4-reason').textContent=str(p.reason,140)||(p.at?'Причина в плане не указана':'Плана пока нет');
}
// Confirmed text belongs to one exact topic: the topic named by data.lastText.
function confirmed(){
  const top=obj(data.lastText),a=obj(data.applied),s=str(a.lastText,400);
  if(str(top.text,400))return {topic:TOPICS.includes(top.topic)?top.topic:null,text:str(top.text,400),at:num(top.at)?top.at:null,bound:true};
  if(s)return {topic:null,text:s,at:num(a.at)?a.at:null,bound:false};
  return null;
}
function tabs(){
  const box=$('p4-tabs');
  if(!inited){
    box.replaceChildren(...TOPICS.map(t=>{const b=el('button','',TOPIC[t]);b.type='button';b.dataset.p4Topic=t;b.setAttribute('role','tab');b.addEventListener('click',()=>{topic=t;render()});return b}));
    inited=true;
  }
  [...box.children].forEach(b=>{const on=b.dataset.p4Topic===topic;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});
  if(!view)view=confirmed()?'applied':'lab'; // never confirmed → start on new variants
  $('p4-v-applied').setAttribute('aria-pressed',String(view==='applied'));
  $('p4-v-lab').setAttribute('aria-pressed',String(view==='lab'));
}
function formulas(){
  const l=obj(data.lab),c=confirmed();
  const picks=arr(l.picks).map(obj).filter(x=>x.topic===topic&&str(x.text)).sort((x,y)=>(num(y.score)?y.score:0)-(num(x.score)?x.score:0));
  const mine=c&&c.bound&&c.topic===topic,other=c&&!mine&&c.bound;
  let src,text,meta;
  if(view==='applied'){
    if(mine){src='Чтение · '+TOPIC[topic];text=c.text;meta='Последний подтверждённый текст · '+(c.at?date(c.at):'—')+(picks.length?' · новых вариантов: '+picks.length:'')}
    else if(other){src='Чтение';text='По теме «'+TOPIC[topic]+'» показан только последний результат.';meta='Последняя подтверждённая фраза в теме «'+TOPIC[c.topic]+'».'+(picks.length?' Новых вариантов здесь: '+picks.length+'.':'')}
    else if(c){src='Чтение';text=c.text;meta='Подтверждённый текст · тема не указана · '+(c.at?date(c.at):'—')}
    else {src='Чтение';text='Подтверждённого чтения ещё нет.';meta='Как только чтение будет подтверждено, текст появится в своей теме.'}
  }else{
    src='Новые варианты · '+TOPIC[topic];
    if(!picks.length){text='Новых вариантов по этой теме пока нет.';meta='Рой ещё не предложил текст по теме «'+TOPIC[topic]+'».'}
    else{const x=picks[0];text=str(x.text,400);
      meta='Оценка '+(num(x.score)?dec(x.score,2):'—')+' · '+(SOURCE[x.source]||'источник неизвестен')+(str(x.arm,30)?' · '+str(x.arm,30):'')+' · всего '+picks.length+' '+plural(picks.length,'вариант','варианта','вариантов')}
  }
  $('p4-f-src').textContent=src;$('p4-text').textContent=text;$('p4-text-meta').textContent=meta;
  const round=l.round;
  $('p4-counts').replaceChildren(el('span','','Создано '+int(l.created)),el('span','','Допущено '+int(l.accepted)),el('span','','Использовано '+int(l.used)),el('span','','Уникальных '+int(l.unique)),num(round)?el('span','','Раунд '+int(round)):null);
}
function cloud(){
  const c=obj(data.cloud),list=$('p4-cloud'),bars=$('p4-bars');
  const counts=arr(c.counts).slice(0,5).map(v=>num(v)?Math.max(0,v):0),max=Math.max(1,...counts);
  bars.replaceChildren(...counts.map(v=>{const i=el('i');i.style.setProperty('--p4-w',Math.round(v/max*100)+'%');return i}));
  const best=num(c.best)&&TOPIC[TOPICS[c.best]]?TOPIC[TOPICS[c.best]]:'—';
  rows(list,[['Проходов Cloudflare',int(c.ticks)],['Кандидатов в минуту',num(rate)?dec(rate,1):'—'],['Кандидатов за проход',int(c.size)],['Тема прохода',c.size?best:'—'],['Вызовов LLM',int(c.aiCalls)],['Ответов по формату',int(c.aiOk)],['Согласованность чисел',pct(c.coherence)],['Данные',({live:'Свежие',cached:'Архив',offline:'Нет связи'})[c.status]||'—']]);
  list.title='Фазовый показатель — числовая мера совпадения фаз, не доказательство влияния или пользы';
  $('p4-counts-topics').textContent=counts.length?'Кандидаты по темам: '+TOPICS.map((t,i)=>TOPIC[t]+' '+int(counts[i])).join(' · '):'—';
}
function thompson(){
  const s=arr(obj(data.lab).strategies).map(obj).filter(x=>str(x.name)).slice(0,6),box=$('p4-strat');
  const max=Math.max(1,...s.map(x=>num(x.mean)?Math.abs(x.mean):0)),a=obj(data.applied);
  box.replaceChildren(...s.map(x=>{const r=el('div','p4-strategy'),head=el('span'),bar=el('div','p4-bar'),i=el('i');
    head.append(el('b','',str(x.name,40)),el('em','',int(x.trials)+' опытов · '+dec(x.mean,2)));
    i.style.setProperty('--p4-w',Math.round((num(x.mean)?Math.abs(x.mean):0)/max*100)+'%');bar.append(i);r.append(head,bar);return r}));
  if(!s.length)box.textContent='Статистики методов пока нет.';
  rows($('p4-applied'),[['Режим',({base:'Базовый',focus:'Усиление',normal:'Между усилениями',fallback:'Резервный'})[a.policy]||'—'],['Прошлая пауза',a.waitMs?span(a.waitMs):'—'],['Базовая пауза',span(a.baseMs)],['Перегрузка',a.throttled?'Сдерживаем':'Нет']]);
}
function hourRow(h,withDate){
  const tr=el('tr');tr.append(el('td','',withDate?date(h.start)+' – '+clock(h.end):clock(h.start)+' – '+clock(h.end)),el('td','',str(h.planet,30)||'—'),el('td','',boost(h.boost)));return tr;
}
function horizon(){
  const now=Date.now(),p=obj(data.plan),all=ahead(arr(p.hours),now,'end'),hours=all.slice(0,8),ev=ahead(arr(p.events),now);
  $('p4-hours').replaceChildren(...hours.map(h=>{const li=el('li'),heat=el('span','p4-heat'),lvl=num(h.boost)?Math.min(3,Math.max(1,Math.round(h.boost))):1;
    if(h.start<=now&&now<h.end)li.setAttribute('aria-current','time');
    heat.setAttribute('aria-hidden','true');heat.replaceChildren(...[1,2,3].map(k=>el('i',k<=lvl?'on':'')));
    li.append(el('time','',clock(h.start)+'–'+clock(h.end)),el('b','',str(h.planet,30)||'—'),el('span','p4-boost',boost(h.boost)),heat);return li}));
  if(!hours.length)$('p4-hours').append(el('li','','Ближайшие часы не запланированы'));
  $('p4-hours-summary').textContent=all.length?'Все часы плана ('+all.length+')':'Таблица часов';
  $('p4-hours-body').replaceChildren(...all.map(h=>hourRow(h,true)));
  const li=e=>{const n=el('li');n.append(el('span','',str(e.label,80)||'—'),el('time','',date(e.at)));return n};
  $('p4-events').replaceChildren(...ev.slice(0,4).map(li));
  if(!ev.length)$('p4-events').append(el('li','','Событий впереди нет'));
}
function calendar(){
  const now=Date.now(),p=obj(data.plan),a=obj(data.applied),items=[];
  if(num(p.next)&&p.next>now&&p.next!==p.until)items.push([p.next,'Окно выбора · '+(p.focus?'фокус':'базовый ритм')]);
  if(num(p.until)&&p.until>now)items.push([p.until,p.focus?'Конец усиления':'Начало усиления']);
  ahead(arr(p.hours),now,'start').filter(h=>h.start!==p.next&&h.start!==p.until).slice(0,4).forEach(h=>items.push([h.start,'Час · '+(str(h.planet,30)||'—')]));
  ahead(arr(p.events),now).slice(0,4).forEach(e=>items.push([e.at,'Событие · '+(str(e.label,50)||'—')]));
  items.sort((x,y)=>x[0]-y[0]);
  const row=([at,label])=>{const li=el('li');li.append(el('time','',date(at)),el('b','',label));return li};
  $('p4-cal').replaceChildren(...items.slice(0,7).map(row));
  if(!items.length)$('p4-cal').append(el('li','','Ближайших дат нет'));
  // every event of the plan, past and future, as it came
  const every=arr(p.events).map(obj).filter(e=>num(e.at)).sort((x,y)=>x.at-y.at);
  $('p4-events-all').replaceChildren(...every.map(e=>{const li=el('li');li.append(el('span','',(e.at<=now?'Было · ':'')+ (str(e.label,80)||'—')),el('time','',date(e.at)));return li}));
  if(!every.length)$('p4-events-all').append(el('li','','В плане нет событий'));
  $('p4-events-summary').textContent=every.length?'Все события плана ('+every.length+')':'События плана';
  $('p4-fine').textContent=(num(a.at)&&a.at>0?'Последняя волна '+date(a.at):'Волны ещё не применялись')+' · время местное, Минск';
}
function render(){
  if(!data)return;
  status();metrics();tabs();formulas();cloud();thompson();horizon();calendar();
}
function accept(next){
  const c=obj(next.cloud),cp=cloudPrev;
  if(cp&&num(c.at)&&c.at>cp.at&&num(c.ticks)&&num(cp.ticks)){const dt=(c.at-cp.at)/60000;if(dt>0)rate=cp.at>0&&c.size>0?Math.max(0,(c.ticks-cp.ticks)*c.size/dt):null}
  if(c.status==='offline'||c.status==='cached')rate=null;
  if(num(c.at)&&(!cp||c.at>=cp.at))cloudPrev={at:c.at,ticks:c.ticks};
  data=next;failed=false;
}
async function read(){
  if(busy)return;busy=true;
  try{
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000);
    const res=await fetch('/api/p4',{cache:'no-store',signal:ctl.signal});
    clearTimeout(timer);
    if(!res.ok)throw new Error(String(res.status));
    const body=await res.json();
    if(!body||typeof body!=='object')throw new Error('shape');
    accept(body);
  }catch(e){failed=true}
  busy=false;
  if(data)render();else status();
}
$('p4-v-applied').addEventListener('click',()=>{view='applied';render()});
$('p4-v-lab').addEventListener('click',()=>{view='lab';render()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)read()});
setInterval(()=>{if(!document.hidden)read()},PERIOD);
read();
})();
