(()=>{
'use strict';
// «Память Храма». One fetch of GET /api/memory every 20 s while the tab is visible. Text nodes only.
const PERIOD=20000,MAX_AGE=100000,TIMEOUT=6000,MINSK='Europe/Minsk',RECENT_LIMIT=80;
const root=document.getElementById('memory');if(!root)return;
const $=id=>document.getElementById(id);
const STATUS={live:'Активно',cached:'Кэш',offline:'Нет данных'};
const NODE={live:'в работе',stale:'устарел',unknown:'неизвестно'};
const SOURCE={cloud:'облако',local:'локально'};
const nf=new Intl.NumberFormat('ru-RU');
const dtf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const df=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,day:'numeric',month:'short'});
const num=v=>typeof v==='number'&&Number.isFinite(v);
const int=v=>num(v)?nf.format(Math.max(0,Math.round(v))):'—';
const str=(v,n)=>typeof v==='string'?v.slice(0,n||240):'';
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const arr=v=>Array.isArray(v)?v:[];
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined&&txt!==null)n.textContent=String(txt);return n}
function date(ms,withTime){return num(ms)&&ms>0?(withTime===false?df:dtf).format(new Date(ms)):'—'}
function dayLabel(day){return /^\d{4}-\d{2}-\d{2}$/.test(day)?df.format(new Date(day+'T12:00:00Z')):str(day,10)||'—'}
function plural(n,one,few,many){const m10=n%10,m100=n%100;return m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<12||m100>14)?few:many}
function bar(cls,value,max){const b=el('div','p6-bar '+cls),i=el('i');i.style.setProperty('--p6-w',Math.round((num(value)?Math.max(0,value):0)/max*100)+'%');b.append(i);b.setAttribute('aria-hidden','true');return b}
function bars(list,max,format){const m=Math.max(1,...list.map(x=>num(x.count)?x.count:0));return list.map(x=>{const li=el('li'),head=el('span');head.append(el('b','',str(x.name,60)),el('em','',format(x)));li.append(head,bar('p6-b-picks',x.count,m));return li})}

let data=null,failed=false,busy=false,inited=false,query='',source='',readFilter='',theme='';

function status(){
  const fresh=!!(data&&num(data.at)&&Date.now()-data.at<MAX_AGE);
  const st=fresh?(failed?'cached':'live'):data?'cached':'offline';
  root.dataset.status=st;
  $('p6-state').textContent=STATUS[st]+(data&&num(data.at)?' · '+date(data.at):'');
  return st;
}
function summary(){
  const s=obj(data.sync),days=arr(data.days).map(obj);
  const reads=days.reduce((a,d)=>a+(num(d.read)?d.read:0),0),cloud=days.reduce((a,d)=>a+(num(d.cloud)?d.cloud:0),0);
  $('p6-m-choices').textContent=int(data.choices);
  $('p6-m-choices-note').textContent='Из них отклонено '+int(data.avoided);
  $('p6-m-read').textContent=int(reads);
  $('p6-m-read-note').textContent='Формул из облака за те же дни '+int(cloud);
  $('p6-m-variants').textContent=int(data.variants);
  $('p6-m-variants-note').textContent='С '+date(data.since,false);
  $('p6-m-archive').textContent=int(data.archive);
  $('p6-m-archive-note').textContent='Событий '+int(data.events)+' · циклов '+int(data.cycles);
  const mode=s.mode==='cloud'?'Синхронизация: облако':s.mode==='local'?'Синхронизация: локально':'Синхронизация: —';
  const age=Date.now()-(num(data.at)?data.at:0);
  $('p6-sync').textContent=mode+(num(s.cloudAt)?' · облако на '+date(s.cloudAt):'')+(fresh(age)?'':' · данные старше 100 с');
  function fresh(a){return a<=MAX_AGE}
}
function themesSelect(list){
  const sel=$('p6-f-theme'),names=list.map(x=>str(x.name,60)).filter(Boolean),current=theme;
  const all=[...new Set(names)];
  sel.replaceChildren(...['',...all].map(n=>{const o=el('option','',n||'Все темы');o.value=n;return o}));
  theme=all.includes(current)?current:'';sel.value=theme;
}
function filters(){
  const group=(id,items,current,apply)=>{const box=$(id);
    box.replaceChildren(...items.map(([value,label])=>{const b=el('button','',label);b.type='button';b.dataset.p6Value=value;b.setAttribute('aria-pressed',String(value===current));b.addEventListener('click',()=>apply(value));return b}))};
  group('p6-f-source',[['','Все источники'],['cloud','Облако'],['local','Локально']],source,v=>{source=v;render()});
  group('p6-f-read',[['','Любое чтение'],['yes','Прочитано'],['no','Не прочитано']],readFilter,v=>{readFilter=v;render()});
  themesSelect(arr(data.themes).map(obj));
}
function recent(){
  const q=query.trim().toLowerCase();
  const list=arr(data.recent).map(obj).filter(x=>str(x.text)).filter(x=>!q||x.text.toLowerCase().includes(q))
    .filter(x=>!source||x.source===source).filter(x=>!theme||x.theme===theme)
    .filter(x=>!readFilter||(readFilter==='yes')===(x.read===true)).slice(0,RECENT_LIMIT);
  $('p6-recent').replaceChildren(...list.map(x=>{const li=el('li'),meta=el('div','p6-meta');
    meta.append(el('span','',date(x.at)),el('span','p6-pill',SOURCE[x.source]||'источник неизвестен'),el('span','p6-pill'+(x.read===true?' read':''),x.read===true?'прочитано':x.read===false?'не прочитано':'чтение неизвестно'));
    if(str(x.theme,60))meta.append(el('span','',str(x.theme,60)));
    li.append(el('p','',str(x.text,400)),meta);return li}));
  if(!list.length)$('p6-recent').append(el('p','p6-empty',arr(data.recent).length?'По этим условиям текстов нет.':'Текстов в памяти пока нет.'));
  const total=arr(data.recent).length;
  $('p6-recent-note').textContent=total?('Показано '+list.length+' из '+Math.min(total,RECENT_LIMIT)+(total>RECENT_LIMIT?' (всего '+int(total)+')':'')):'—';
}
function days(){
  const list=arr(data.days).map(obj).filter(x=>str(x.day,10)).sort((a,b)=>a.day<b.day?1:-1).slice(0,14);
  const max=Math.max(1,...list.map(d=>Math.max(num(d.picks)?d.picks:0,num(d.cloud)?d.cloud:0,num(d.read)?d.read:0)));
  $('p6-days').replaceChildren(...list.map(d=>{const li=el('li');
    li.append(el('time','',dayLabel(d.day)),bar('p6-b-picks',d.picks,max),bar('p6-b-cloud',d.cloud,max),bar('p6-b-read',d.read,max));return li}));
  if(!list.length)$('p6-days').append(el('p','p6-empty','Истории по дням пока нет.'));
  $('p6-days-note').textContent=list.length?'Дни по Минску · '+list.length+' из 14 · полоски слева направо: выборы, формулы из облака, чтения':'—';
}
function nodes(){
  const list=arr(data.nodes).map(obj).filter(x=>str(x.name)).slice(0,12),now=Date.now();
  $('p6-nodes').replaceChildren(...list.map(x=>{const li=el('li','p6-node'),st=x.status==='live'||x.status==='stale'||x.status==='unknown'?x.status:'unknown';
    li.dataset.status=st;const body=el('div');body.append(el('b','',str(x.name,80)),el('small','',(str(x.detail,200)||'без описания')+' · '+NODE[st]));
    li.append(el('span','p6-dot'),body,el('time','',date(x.at)));return li}));
  if(!list.length)$('p6-nodes').append(el('p','p6-empty','Узлы пока не описаны.'));
  return now;
}
function counts(){
  const themes=arr(data.themes).map(obj).filter(x=>str(x.name)).slice(0,8),strat=arr(data.strategies).map(obj).filter(x=>str(x.name)).slice(0,6);
  $('p6-themes').replaceChildren(...bars(themes,1,x=>int(x.count)));
  if(!themes.length)$('p6-themes').append(el('p','p6-empty','Тем пока нет.'));
  $('p6-strategies').replaceChildren(...bars(strat,1,x=>int(x.wins)+' из '+int(x.n)));
  if(!strat.length)$('p6-strategies').append(el('p','p6-empty','Стратегий пока нет.'));
  $('p6-extra').replaceChildren(...[['События',data.events],['Циклы',data.cycles],['Отклонено',data.avoided]].map(([k,v])=>{const d=el('div');d.append(el('dt','',k),el('dd','',int(v)));return d}));
}
function milestones(){
  const list=arr(data.milestones).map(obj).filter(x=>str(x.name)).slice(0,8);
  $('p6-milestones').replaceChildren(...list.map(x=>{const li=el('li');li.append(el('b','',str(x.name,80)),el('small','',str(x.detail,240)||'без описания'));return li}));
  if(!list.length)$('p6-milestones').append(el('p','p6-empty','Этапы пока не отмечены.'));
}
function render(){
  if(!data)return;
  status();summary();filters();recent();days();nodes();counts();milestones();
}
async function read(){
  if(busy)return;busy=true;
  try{
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),TIMEOUT);
    const res=await fetch('/api/memory',{cache:'no-store',signal:ctl.signal});
    clearTimeout(timer);
    if(!res.ok)throw new Error(String(res.status));
    const body=await res.json();
    if(!body||typeof body!=='object')throw new Error('shape');
    data=body;failed=false;
  }catch(e){failed=true}
  busy=false;
  if(data)render();else status();
}
$('p6-q').addEventListener('input',e=>{query=str(e.target.value,80);render()});
$('p6-f-theme').addEventListener('change',e=>{theme=str(e.target.value,60);render()});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)read()});
setInterval(()=>{if(!document.hidden)read()},PERIOD);
read();
})();
