(()=>{
'use strict';
// «Редактор формул». Reads GET /api/p5 every 10 s while the tab is visible. Text nodes only, never markup.
const PERIOD=10000,MAX_AGE=180000,MINSK='Europe/Minsk';
const root=document.getElementById('p5');if(!root)return;
const $=id=>document.getElementById(id);
const TOPICS=['windfall','money_surprise','business_offer','reserve','debt_relief'];
const TOPIC={windfall:'Везение',money_surprise:'Достаток',business_offer:'Свобода выбора',reserve:'Запас',debt_relief:'Свобода от долгов'};
const CHOICE={A:'Судья выбрал A — прежняя редакция',B:'Судья выбрал B — новая редакция',tie:'Судья: ничья'};
const STATUS={live:'Активно',cached:'Кэш',offline:'Нет данных'};
const HOSTS=['arxiv.org','doi.org','europepmc.org','openalex.org','api.openalex.org'];
const dtf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const num=v=>typeof v==='number'&&Number.isFinite(v);
const int=v=>num(v)?new Intl.NumberFormat('ru-RU').format(Math.max(0,Math.round(v))):'—';
const share=(a,b)=>num(a)&&num(b)&&b>0?Math.round(a/b*100)+'%':'—';
const str=(v,n)=>typeof v==='string'?v.slice(0,n||200):'';
const obj=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const arr=v=>Array.isArray(v)?v:[];
function plural(n,one,few,many){const m10=n%10,m100=n%100;return m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<12||m100>14)?few:many}
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined&&txt!==null)n.textContent=String(txt);return n}
function date(ms){return num(ms)&&ms>0?dtf.format(new Date(ms)):'—'}
// Only https on the five allowed science hosts; anything else stays plain text.
function link(url){
  try{const u=new URL(str(url,300));return u.protocol==='https:'&&HOSTS.includes(u.hostname)&&!u.username&&!u.password?u.href:null}catch(e){return null}
}
let data=null,failed=false,topic='windfall',busy=false,inited=false;
function status(){
  const fresh=!!(data&&num(data.at)&&Date.now()-data.at<MAX_AGE);
  const st=fresh?(failed?'cached':'live'):data?'cached':'offline';
  root.dataset.status=st;$('p5-state').textContent=STATUS[st]+(data&&num(data.at)?' · '+date(data.at):'');
}
function metrics(){
  const c=obj(data.cloud),l=obj(data.local);
  const put=(id,v,noteId,note)=>{$(id).textContent=v;$(noteId).textContent=note};
  put('p5-m-compared',int(c.compared),'p5-m-compared-note',num(c.agreed)?'Согласий '+int(c.agreed)+' · '+share(c.agreed,c.compared):'—');
  put('p5-m-wins',int(c.wins),'p5-m-wins-note',share(c.wins,c.compared)+' сравнений');
  put('p5-m-kept',int(c.kept),'p5-m-kept-note',num(c.level)?'Уровень '+int(c.level)+' из 3':'—');
  put('p5-m-read',int(l.read),'p5-m-read-note','Из '+int(l.selected)+' '+plural(l.selected,'выбора','выборов','выборов')+' · новых '+int(l.unique)+(num(l.round)?' · раунд '+int(l.round):''));
}
function last(){
  const x=obj(obj(data.cloud).last),before=str(x.before,400),after=str(x.after,400),has=before||after;
  const choice=x.choice==='A'||x.choice==='B'||x.choice==='tie'?x.choice:'none';
  root.dataset.choice=choice;
  $('p5-last-topic').textContent=TOPICS.includes(x.topic)?TOPIC[x.topic]:'—';
  $('p5-verdict').textContent=CHOICE[choice]||(has?'Судья: выбор не указан':'Пока нет сравнённой пары');
  $('p5-before').textContent=before||'—';$('p5-after').textContent=after||'—';
  $('p5-last-reason').textContent=has?(str(x.reason,240)||'Причина не указана'):'Редактор ещё не сравнивал редакции.';
}
function tabs(){
  const box=$('p5-tabs');
  if(!inited){box.replaceChildren(...TOPICS.map(t=>{const b=el('button','',TOPIC[t]);b.type='button';b.dataset.p5Topic=t;b.setAttribute('role','tab');b.addEventListener('click',()=>{topic=t;render()});return b}));inited=true}
  [...box.children].forEach(b=>{const on=b.dataset.p5Topic===topic;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});
}
function history(){
  const all=arr(obj(data.cloud).ideas).map(obj).filter(x=>x.topic===topic&&str(x.text)).sort((a,b)=>(num(b.at)?b.at:0)-(num(a.at)?a.at:0));
  const row=x=>{const li=el('li');li.append(el('p','',str(x.text,300)),el('time','',date(x.at)),el('em','',str(x.method,30)||'метод не указан'));return li};
  $('p5-ideas').replaceChildren(...all.slice(0,8).map(row));
  if(!all.length)$('p5-ideas').append(el('p','','Новых фраз по теме «'+TOPIC[topic]+'» ещё нет.'));
  $('p5-ideas-all').replaceChildren(...all.map(row));
  $('p5-ideas-summary').textContent=all.length?'Вся история темы ('+all.length+')':'История темы';
  $('p5-hist-note').textContent=all.length?all.length+' '+plural(all.length,'фраза','фразы','фраз')+' · новые по мере появления':'—';
}
function judge(){
  const c=obj(data.cloud);
  $('p5-judge').replaceChildren(...[['Модель',str(c.model,40)||'—'],['В очереди из облака',int(obj(data.local).queued)],['Прочитано из облака за 90 мин',int(obj(data.local).heard)],['Метод',str(c.method,40)||'—'],['Запусков',int(c.runs)],['Вызовов',int(c.calls)]].map(([k,v])=>[el('dt','',k),el('dd','',v)]).flat());
  const arms=arr(c.arms).map(obj).filter(x=>str(x.name)).slice(0,5),max=Math.max(1,...arms.map(x=>num(x.wins)?x.wins:0));
  $('p5-arms').replaceChildren(...arms.map(x=>{const r=el('div','p5-strategy'),head=el('span'),bar=el('div','p5-bar'),i=el('i');
    head.append(el('b','',str(x.name,40)),el('em','',int(x.wins)+' из '+int(x.n)));
    i.style.setProperty('--p5-w',Math.round((num(x.wins)?x.wins:0)/max*100)+'%');bar.append(i);r.append(head,bar);return r}));
  if(!arms.length)$('p5-arms').append(el('p5-strategy','','Данных о методах ещё нет.'));
}
function research(){
  const c=obj(data.cloud),papers=arr(c.papers).map(obj).filter(x=>str(x.title));
  $('p5-papers').replaceChildren(...papers.map(x=>{
    const li=el('li'),safe=link(x.url),title=el(safe?'a':'span','',str(x.title,160)),meta=el('small','',[num(x.year)?String(x.year):'',str(x.method,40)].filter(Boolean).join(' · ')||(safe?'ссылка':'только название'));
    if(safe){title.href=safe;title.target='_blank';title.rel='noopener noreferrer'}
    li.append(title,meta);return li}));
  if(!papers.length)$('p5-papers').append(el('li','','Ссылок на исследования пока нет.'));
  $('p5-papers-summary').textContent=papers.length?'Ссылки ('+papers.length+')':'Ссылки';
  $('p5-research-at').textContent=num(c.researchAt)?'Источники проверены '+date(c.researchAt):'Исходные работы ещё не отмечены';
}
function render(){
  if(!data)return;
  status();metrics();last();tabs();history();judge();research();
}
async function read(){
  if(busy)return;busy=true;
  try{
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000);
    const res=await fetch('/api/p5',{cache:'no-store',signal:ctl.signal});
    clearTimeout(timer);
    if(!res.ok)throw new Error(String(res.status));
    const body=await res.json();
    if(!body||typeof body!=='object')throw new Error('shape');
    data=body;failed=false;
  }catch(e){failed=true}
  busy=false;
  if(data)render();else status();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)read()});
setInterval(()=>{if(!document.hidden)read()},PERIOD);
read();
})();
