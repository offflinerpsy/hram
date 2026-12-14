(()=>{
'use strict';
// Personal section. Reads GET /api/personal only; renders text, never markup.
const PERIOD=45000,MAX_AGE=180000,$=id=>document.getElementById(id);
const root=$('pn');if(!root)return;
const MINSK='Europe/Minsk';
const TOPIC={windfall:'Деньги с неба',money_surprise:'Нежданные деньги',business_offer:'Деловое предложение',reserve:'Запас',debt_relief:'Облегчение долгов'};
const MODE={focus:'Фокус темы',base:'Базовый ритм'};
const SOURCE={live:'свежие данные',cached:'из кэша',offline:'недоступно'};
const nf=new Intl.NumberFormat('ru-RU'),dtf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,hour:'2-digit',minute:'2-digit'});
const tf=new Intl.DateTimeFormat('ru-RU',{timeZone:MINSK,hour:'2-digit',minute:'2-digit',second:'2-digit'});
const num=v=>typeof v==='number'&&Number.isFinite(v);
const int=v=>num(v)?nf.format(Math.max(0,Math.round(v))):'—';
const clamp=(v,a,b)=>num(v)?Math.min(b,Math.max(a,v)):null;
const text=v=>typeof v==='string'?v.slice(0,160):'—';
const set=(id,value)=>{$(id).textContent=value};
function plural(n,one,few,many){const m10=n%10,m100=n%100;return m10===1&&m100!==11?one:m10>=2&&m10<=4&&(m100<12||m100>14)?few:many}
function span(ms){if(!num(ms)||ms<0)return'—';const s=Math.round(ms/1000),m=Math.floor(s/60),r=s%60;return m?`${m} ${plural(m,'минута','минуты','минут')} ${r?r+' с':''}`:`${s} с`}
function clock(ms,withSeconds){return num(ms)&&ms>0?(withSeconds?tf:dtf).format(new Date(ms)):'—'}
function state(active,offline){
  const tag=$('pn-state');tag.textContent=active?(offline?'Активно · нет связи':'Активно'):offline?'Нет связи':'Неактивно';
  tag.className='tag '+(active?'live':'off');
  root.dataset.active=String(active);
  $('pn-open').disabled=!active;
  if(!active)$('pn-step').hidden=true;
}
function practiceTitle(id){
  const p=Array.isArray(practices)?practices.find(x=>x&&x.id===id):null;  // existing global from the panel build
  return p&&typeof p.title==='string'?p:null;
}
function openInReader(p){
  // Uses the existing library dialog as a read-only switch. Nothing changes if the entry is absent.
  const dialog=$('practice-dialog'),themes=$('themes'),library=$('library');
  if(!dialog||!themes||!library||typeof dialog.showModal!=='function')return false;
  const wasOpen=dialog.open;
  try{
    if(!wasOpen)$('open-practices').click();
    const tab=[...themes.querySelectorAll('button')].find(b=>b.textContent.trim()===p.theme);
    if(tab)tab.click();
    const item=[...library.querySelectorAll('button')].find(b=>b.firstElementChild&&b.firstElementChild.textContent===p.title);
    if(!item)return false;
    item.click();return true;
  }catch{return false}finally{if(!wasOpen&&dialog.open)dialog.close()}
}
let lastFetch=0,data=null,offline=false,busy=false;
function render(){
  const now=Date.now(),fresh=data&&num(data.at)&&now-data.at>=-5000&&now-data.at<MAX_AGE;
  state(!!fresh,offline);
  if(!fresh){
    for(const id of['pn-mode','pn-next-mode','pn-reason','pn-left','pn-next-time','pn-practice','pn-moon','pn-planet','pn-until','pn-number','pn-memory-main','pn-memory-style','pn-days','pn-unique','pn-avoided','pn-score','pn-kp','pn-kp-time','pn-sky-status','pn-slot','pn-ticks','pn-cloud-at','pn-cloud-status','pn-boost','pn-waves','pn-saved','pn-matches','pn-tick-plan','pn-tick-actual','pn-tempo-note'])set(id,'—');
    set('pn-reason',data?'Личный режим неактивен: свежих локальных данных нет.':'Личные данные с этого Mac ещё не получены.');
    return;
  }
  const c=data.calendar||{},m=data.memory||{},s=data.sky||{},cl=data.cloud||{},ap=data.applied||{};
  const until=num(c.until)&&c.until>data.at?c.until:null;
  const mode=MODE[data.mode]||text(data.mode),topic=TOPIC[data.topic]||text(data.topic);
  set('pn-mode',mode);set('pn-reason',text(data.reason).replace(/^час (\S+)/,'Планета часа — $1'));
  set('pn-left',until?'Окно до '+clock(until)+' по Минску · ещё '+span(until-now):'Окно закрывается, ждём новое расписание');
  set('pn-next-mode','Следующее усиление');
  set('pn-next-time',num(c.nextFocus)&&c.nextFocus>now?'С '+clock(c.nextFocus)+' по Минску · через '+span(c.nextFocus-now):'Время уточняется');
  const p=practiceTitle(data.practiceId);
  set('pn-practice',p?p.title:topic);
  set('pn-number',num(c.number)?String(Math.round(clamp(c.number,1,9))):'—');
  set('pn-moon',text(c.moon));set('pn-planet',text(c.planet));set('pn-until',until?clock(until):'—');
  set('pn-memory-main',int(m.choices)+' '+plural(num(m.choices)?m.choices:0,'выбор','выбора','выборов'));
  set('pn-memory-style',text(m.style));set('pn-days',int(m.days)+' '+plural(num(m.days)?m.days:0,'день','дня','дней'));
  set('pn-unique',int(m.unique));
  set('pn-avoided',int(m.avoided));
  set('pn-score',num(m.score)?Math.round(clamp(m.score,0,1)*100)+'%':'—');
  set('pn-kp',num(s.kp)?nf.format(Math.round(s.kp*100)/100):'—');
  set('pn-kp-time',num(s.at)&&s.at>0?clock(s.at,true)+' по Минску':'время неизвестно');
  set('pn-sky-status',SOURCE[s.status]||'нет данных');
  set('pn-slot',cl.status!=='offline'&&num(cl.slot)?String(Math.round(cl.slot)):'—');
  set('pn-ticks',int(cl.ticks)+' '+plural(num(cl.ticks)?cl.ticks:0,'такт','такта','тактов'));
  set('pn-cloud-at',num(cl.at)&&cl.at>0?clock(cl.at,true)+' по Минску':'—');
  set('pn-cloud-status',SOURCE[cl.status]||'нет данных');
  const boost=clamp(data.boost,1,1.3);
  set('pn-boost',boost?'×'+nf.format(Math.round(boost*100)/100):'—');
  set('pn-matches',num(ap.matches)?int(ap.matches):'—');
  // ap.tickSec is the interval the temple actually schedules: shortened while acceleration is active, base otherwise.
  const tick=num(ap.tickSec)&&ap.tickSec>0?ap.tickSec:null;
  // tickSec is rounded to tenths. Read the unrounded baseline from completed intervals.
  const base=!ap.active?tick:num(ap.baseMs)&&ap.baseMs>0&&num(ap.waves)&&ap.waves>0
    ?ap.baseMs/(1000*ap.waves):tick?Math.round(tick*(num(ap.boost)?ap.boost:boost||1)):null;
  const secs=v=>nf.format(Math.round(v*10)/10)+' с';
  set('pn-tick-plan',base?secs(base):'—');
  set('pn-tick-actual',tick?secs(tick):'—');
  set('pn-tempo-note',!tick?'Нет данных о такте':ap.active&&base&&Math.abs(base-tick)>.05?'База '+secs(base)+' · по факту '+secs(tick):ap.active?'Идёт по базовому такту':'Ускорение не активно, такт базовый');
  set('pn-waves',int(ap.waves)+' '+plural(num(ap.waves)?ap.waves:0,'интервал','интервала','интервалов'));
  const sec=num(ap.savedSeconds)?Math.max(0,Math.round(ap.savedSeconds)):null;
  set('pn-saved',sec===null?'—':sec<60?sec+' с':Math.floor(sec/60)+' мин '+(sec%60?sec%60+' с':''));
}
async function refresh(){
  if(busy)return;busy=true;
  try{
    const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),8000);
    const response=await fetch('/api/personal',{cache:'no-store',signal:ctrl.signal});
    clearTimeout(timer);
    const body=await response.json();
    if(!response.ok||!body||body.v!==1||!num(body.at))throw Error('personal');
    if(!data||body.at>=data.at)data=body;
    offline=false;
  }catch{offline=true}
  finally{lastFetch=Date.now();busy=false}
  render();
}
setInterval(()=>{if(document.visibilityState==='visible'&&Date.now()-lastFetch>=PERIOD)refresh()},15000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(Date.now()-lastFetch>=PERIOD)refresh();else render()}});
setInterval(()=>{if(root.dataset.active==='true'&&$('pn-step').hidden)render()},1000);
$('pn-open').onclick=()=>{
  if(!data||!num(data.at)||Date.now()-data.at>=MAX_AGE)return;
  const p=practiceTitle(data.practiceId),step=$('pn-step');
  if(p){
    openInReader(p);
    set('pn-step-action',typeof p.action==='string'?p.action:'—');
    set('pn-step-text',typeof p.text==='string'?p.text:'—');
    step.hidden=!step.hidden;
  }else{step.hidden=true;set('pn-reason','Практика из личного режима отсутствует в этой сборке.')}
};
render();refresh();
})();
