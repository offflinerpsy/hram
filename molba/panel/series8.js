(()=>{
'use strict';
// «5 минут»: an optional five-minute visual series. Read a full Cloudflare sequence or fall back to «Память»
// (hram:memory → detail.recent). No request, no sound, no storage, text nodes only.
if(document.getElementById('series8'))return;
const TOTAL=300000,STEP=18750,LIMIT=16;
const DURATION=TOTAL/STEP;
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className='s8-'+cls;if(txt!==undefined)n.textContent=String(txt);return n};
const nf=new Intl.NumberFormat('ru-RU');
const clock=ms=>{const s=Math.max(0,Math.ceil(ms/1000));return nf.format(floor(s/60))+':'+String(s%60).padStart(2,'0')};
const floor=Math.floor;
const style=document.createElement('style');
style.textContent=[
'.s8-open{display:inline-flex;align-items:center;gap:6px;margin-left:8px;min-height:42px;padding:4px 12px;border-radius:999px;border:1px solid var(--rule,#eec98530);background:transparent;color:var(--gold,#ffda96);font:13px/1.2 system-ui,sans-serif;cursor:pointer}',
'.s8-open:focus-visible,.s8-btn:focus-visible{outline:2px solid var(--gold,#ffda96);outline-offset:2px}',
'#series-dialog8{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:rgba(8,13,25,.96);color:var(--text,#f6ecd6)}',
'#series-dialog8::backdrop{background:#080d19}',
'.s8-stage{position:relative;box-sizing:border-box;display:grid;place-items:center;gap:clamp(16px,3vh,28px);width:100%;min-height:100%;padding:clamp(16px,5vw,40px) clamp(16px,6vw,48px);text-align:center;background:radial-gradient(ellipse at 50% 42%,#16233c 0%,#0b1220 55%,#080d19 100%)}',
'.s8-ring{position:relative;width:clamp(220px,min(62vw,52vh),380px);height:clamp(220px,min(62vw,52vh),380px);flex:none}',
'.s8-ring svg{display:block;width:100%;height:100%;transform:rotate(-90deg)}',
'.s8-track{fill:none;stroke:#1b2740;stroke-width:6}',
'.s8-bar{fill:none;stroke:var(--gold,#ffda96);stroke-width:6;stroke-linecap:round;transition:stroke-dashoffset 1s linear}',
'.s8-core{position:absolute;inset:0;display:grid;place-content:center;gap:4px}',
'.s8-count{font:400 clamp(40px,9vw,72px)/1 Georgia,"Times New Roman",serif;color:var(--gold,#ffda96);font-variant-numeric:tabular-nums}',
'.s8-part{font:12px/1.4 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:var(--sand,#d2b581)}',
'.s8-phrase{max-width:34em;margin:0;min-height:3.2em;font:italic clamp(18px,2.6vw,26px)/1.5 Georgia,"Times New Roman",serif;color:var(--text,#f6ecd6);text-wrap:balance;overflow-wrap:anywhere}',
'.s8-topic{font:13px/1.4 system-ui,sans-serif;color:var(--faint,#a7b3c7)}',
'.s8-controls{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}',
'.s8-btn{min-height:40px;padding:8px 18px;border-radius:999px;border:1px solid var(--rule,#eec98530);background:#ffffff06;color:var(--text,#f6ecd6);font:14px/1.2 system-ui,sans-serif;cursor:pointer}',
'.s8-btn.s8-primary{background:#1c2a44;border-color:#7a6236;color:var(--gold,#ffda96)}',
'.s8-open[disabled]{opacity:.55}.s8-open{margin:12px auto 0;display:flex}.s8-open:before{content:"▶";font-size:10px}.s8-stage{align-content:center}#series-dialog8[open]{overflow:auto}@media(max-height:520px){.s8-ring{width:136px;height:136px}.s8-stage{gap:9px;padding:16px}.s8-phrase{min-height:auto}.s8-count{font-size:32px}}',
'.s8-paused .s8-bar{animation:none}',
'.s8-empty{font:14px/1.5 system-ui,sans-serif;color:var(--faint,#a7b3c7)}'
].join('\n');
document.head.appendChild(style);
const open=el('button','open','5 минут');open.id='series8';open.type='button';open.setAttribute('aria-haspopup','dialog');
const dialog=el('dialog');dialog.id='series-dialog8';dialog.setAttribute('aria-label','Пять минут');
const stage=el('div','stage'),ring=el('div','ring'),core=el('div','core'),count=el('div','count','5:00'),part=el('div','part',''),
  phrase=el('p','phrase'),topic=el('div','topic'),controls=el('div','controls'),pause=el('button','btn s8-primary','Пауза'),exit=el('button','btn','Выход');
const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg'),track=document.createElementNS(NS,'circle'),bar=document.createElementNS(NS,'circle');
for(const c of [track,bar]){c.setAttribute('cx','50');c.setAttribute('cy','50');c.setAttribute('r','45')}
track.setAttribute('class','s8-track');bar.setAttribute('class','s8-bar');svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('aria-hidden','true');
svg.append(track,bar);ring.append(svg,core);core.append(count,part);
pause.type='button';pause.id='series8-pause';exit.type='button';exit.id='series8-exit';
controls.append(pause,exit);stage.append(ring,phrase,topic,controls);dialog.append(stage);
const CIRC=2*Math.PI*45;bar.setAttribute('stroke-dasharray',CIRC.toFixed(2));bar.setAttribute('stroke-dashoffset','0');
const reading=document.getElementById('reading');
if(!reading)return;
reading.querySelector('.buttons').insertAdjacentElement('afterend',open);document.body.append(dialog);
let pool=[],nextPool=[],source='',activeSource='',timer=null,started=0,elapsed=0,paused=false,tick=null;
const labels={windfall:'Удача',money_surprise:'Достаток',business_offer:'Свобода выбора',reserve:'Резерв',debt_relief:'Свобода от долгов'};
const left=()=>Math.max(0,TOTAL-elapsed);
const gain=document.getElementById('gain8');
let expires=0,fallback=[];
function remember(m){
  const s=m?.series8;
  const map=x=>({text:x.text.trim().slice(0,200),name:x.topic});
  const valid=x=>typeof x?.text==='string'&&x.text.trim().length>0;
  const seen=new Set();
  const list=(m?.recent||[]).filter(valid).map(map);
  fallback=list.filter(x=>!seen.has(x.text)&&seen.add(x.text)).slice(0,LIMIT);
  const fresh=s?.sequence?.length===LIMIT&&s.sequence.every(valid)&&Date.now()-s.at<=200000;
  expires=fresh?s.at+200000:0;
  nextPool=fresh?s.sequence.map(map):fallback;
  source=fresh?'Cloudflare':'Моя память';
  open.disabled=!nextPool.length;
  gain.hidden=!fresh;
  if(fresh)gain.textContent='Штраф за повторы и сходство фраз · '+s.base.toFixed(2).replace('.',',')+' после 8 192 серий → '+s.loss.toFixed(2).replace('.',',')+' после 262 144. Меньше — лучше.';
}
open.disabled=true;
function show(){
  if(!pool.length){phrase.textContent='';topic.textContent='Фразы появятся, когда память Храма наполнится.';return}
  const item=pool[tick%pool.length];
  phrase.textContent=item.text;topic.textContent=activeSource+' · '+(labels[item.name]||'Моя формула');
}
function draw(){
  const done=Math.min(1,elapsed/TOTAL),nth=floor(elapsed/STEP);
  count.textContent=clock(left());
  part.textContent=Math.min(DURATION,nth+1)+' / '+DURATION+' · '+floor(elapsed/60000+1)+' мин';
  bar.setAttribute('stroke-dashoffset',(CIRC*done).toFixed(2));
}
function stop(){if(timer){clearTimeout(timer);timer=null}}
function loop(){
  timer=null;
  const now=Date.now();elapsed=Math.min(TOTAL,elapsed+now-started);started=now;
  if(elapsed>=TOTAL){draw();pause.textContent='Готово';pause.disabled=true;dialog.close();return}
  const nth=floor(elapsed/STEP);
  if(nth!==tick){tick=nth;show()}
  draw();
  timer=setTimeout(loop,Math.max(200,1000-((elapsed%1000))));
}
function setPaused(value){
  if(value===paused)return;
  if(!value){if(elapsed>=TOTAL)return;started=Date.now();paused=false;loop()}
  else{stop();paused=true}
  pause.textContent=paused?'Продолжить':'Пауза';
  stage.classList.toggle('s8-paused',paused);
}
document.addEventListener('hram:memory',e=>{remember(e.detail)});
open.addEventListener('click',()=>{
  if(typeof dialog.showModal!=='function')return;
  if(expires&&Date.now()>expires){nextPool=fallback;source='Моя память'}
  if(!nextPool.length)return;
  if(document.getElementById('breathe')?.hidden===false)document.getElementById('rhythm').click();
  pool=nextPool.slice();activeSource=source;
  stop();elapsed=0;tick=-1;
  pause.disabled=false;paused=false;stage.classList.remove('s8-paused');pause.textContent='Пауза';
  started=Date.now();loop();
  dialog.showModal();
});
pause.addEventListener('click',()=>setPaused(!paused));
exit.addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{stop();paused=true;stage.classList.add('s8-paused')});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!paused&&dialog.open)setPaused(true)});
})();
