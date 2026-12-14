import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

// Card logic is checked without a browser or network: a tiny DOM stand-in, a queued fetch
// and manual timers. Nothing here touches the real temple.
const ROOT=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const source=fs.readFileSync(path.join(ROOT,'panel/people.js'),'utf8');
const styles=fs.readFileSync(path.join(ROOT,'panel/people.css'),'utf8');
const NOW=Date.UTC(2026,11,12,14,32,0);
const clans=[
  {name:'Лунный Камень',chief:'Аргир',shamans:[
    {id:'a 0/1',name:'Аргир',chief:true,count:128,lastRiteAt:NOW-600000},
    {id:'a1',name:'Борис',chief:false,count:12,lastRiteAt:NOW-3600000},
    {id:'a2',name:'Вера',chief:false,count:0,lastRiteAt:0}]},
  {name:'Тихая Заводь',chief:'Глеб',shamans:[{id:'b0',name:'Глеб',chief:true,count:3,lastRiteAt:0}]},
];
const snapshot=(extra={})=>({session:100,connected:true,now:NOW,clans,
  city:{revision:7,next:{at:NOW+18000,kind:'wave',ids:['a2']},jobs:[{id:'a 0/1',rite:'Деньги с неба',kind:'rite',since:NOW-12000}]},...extra});
const entry=(ts,extra={})=>({ts,type:'rite',rite:'Добрая весть',text:'Пусть добрая весть приходит вовремя.',source:'corpus',topic:'money_surprise',...extra});
const payload=(id,session=100,recent=[entry(NOW-5000),entry(NOW-60000,{type:'edict',rite:'Совет ковена',source:'model'})])=>
  ({session,now:NOW,person:{id,clan:'Лунный Камень',name:'x',chief:false,count:12,lastRiteAt:NOW-5000,active:null,next:null,recent}});
const OFFLINE='Связь с храмом прервана. Показано последнее известное состояние.';

function makeDocument() {
  const pixels={count:0,fillRect(){pixels.count++},clearRect(){},imageSmoothingEnabled:true};
  class Element {
    constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parentNode=null;this.attrs=Object.create(null);this.events=Object.create(null);this._text='';this._class=new Set();this.style={setProperty(){},removeProperty(){}}}
    get className(){return [...this._class].join(' ')} set className(v){this._class=new Set(String(v).split(/\s+/).filter(Boolean))}
    get id(){return this.attrs.id||''} set id(v){this.attrs.id=String(v)}
    get hidden(){return 'hidden' in this.attrs} set hidden(v){v?this.attrs.hidden='':delete this.attrs.hidden}
    get disabled(){return 'disabled' in this.attrs} set disabled(v){v?this.attrs.disabled='':delete this.attrs.disabled}
    get open(){return 'open' in this.attrs} set open(v){v?this.attrs.open='':delete this.attrs.open}
    setAttribute(n,v){this.attrs[n]=String(v)} getAttribute(n){return n in this.attrs?this.attrs[n]:null}
    removeAttribute(n){delete this.attrs[n]} hasAttribute(n){return n in this.attrs}
    get firstChild(){return this.children[0]||null} get parentElement(){return this.parentNode instanceof Element?this.parentNode:null}
    get isConnected(){for(let n=this;n;n=n.parentNode)if(n===document.body)return true;return false}
    get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
    set textContent(v){for(const c of this.children)c.parentNode=null;this.children=[];this._text=String(v)}
    appendChild(c){if(c.parentNode)c.parentNode.children=c.parentNode.children.filter(x=>x!==c);c.parentNode=this;this.children.push(c);return c}
    addEventListener(t,f){(this.events[t]??=[]).push(f)}
    fire(type,props={}){const e={type,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},...props};for(const f of this.events[type]||[])f(e);return e}
    focus(){document.activeElement=this} getContext(){return pixels}
    showModal(){if(this.open)throw Error('already open');this.attrs.open=''}
    close(){if(!this.open)return;delete this.attrs.open;this.fire('close')}
    click(){this.fire('click')}
  }
  const document={createElement:tag=>new Element(tag),createElementNS:(ns,tag)=>new Element(tag),body:new Element('body')};
  document.activeElement=document.body;
  return {document,pixels,Element};
}
const byClass=(node,name)=>node.children.flatMap(c=>[(c._class||new Set()).has(name)?c:null,...(c.children?byClass(c,name):[])]).filter(Boolean);
const settle=()=>new Promise(done=>setImmediate(done));

function setup(extra={}) {
  const {document,pixels,Element}=makeDocument();
  const timers=new Map(); let serial=0; const fetches=[];
  const fetch=(url,init)=>new Promise((resolve,reject)=>{
    const call={url,init,done:false};
    call.reply=(status,body)=>{call.done=true;resolve({ok:status<400,status,json:async()=>body})};
    init.signal.addEventListener('abort',()=>{call.aborted=true;reject(Object.assign(new Error('aborted'),{name:'AbortError'}))});
    fetches.push(call);
  });
  const createPeople=new Function('document','fetch','setTimeout','clearTimeout','console',source+'\nreturn createPeople;')(document,fetch,
    (fn,ms)=>{timers.set(++serial,{fn,ms});return serial},id=>timers.delete(id),console);
  const drawn=[],moves=[],state={value:snapshot()};
  const api=createPeople({getState:()=>state.value,portrait:(canvas,index,view)=>drawn.push({index,view}),
    follow:index=>moves.push(['follow',index]),showClan:clan=>moves.push(['clan',clan]),...extra});
  const card=()=>document.body.children.find(n=>n.id==='person-dialog');
  const text=name=>byClass(card(),name)[0].textContent;
  return {document,pixels,Element,fetches,timers,drawn,moves,state,api,card,text};
}

test('plain script: one global, no HTML sinks, CSS scoped to the card',()=>{
  const context=vm.createContext({}); const before=Object.keys(context);
  vm.runInContext(source,context);
  assert.deepEqual(Object.keys(context).filter(key=>!before.includes(key)),['createPeople']);
  for(const bad of [/\.(innerHTML|outerHTML)\s*/,/insertAdjacentHTML|document\.write|\beval\(|new Function|import\(/,/<\/script|<\/style|https:\/\//i])
    assert.equal(bad.test(source),false,String(bad));
  let depth=0,buf=''; const stack=[];
  for(let i=0;i<styles.length;i++){
    if(styles.startsWith('/*',i)){const end=styles.indexOf('*/',i+2);assert(end>0,'comment closed');i=end+1;continue}
    const ch=styles[i];
    if(ch==='{'){
      const lead=buf.trim();buf='';
      if(lead.startsWith('@')){stack.push(lead.slice(1).split(/[\s(]/)[0]);if(stack.at(-1)==='keyframes')assert.match(lead.split(/\s+/)[1],/^person-/)}
      else if(stack.at(-1)==='keyframes')stack.push('frames');
      else{for(const one of lead.split(','))assert.match(one.trim(),/(^|[\s>+~(])#person-dialog(?![\w-])/,one);stack.push('style')}
      depth++;
    } else if(ch==='}'){assert(depth>0);depth--;stack.pop();buf=''}
    else if(ch===';'){if(stack.at(-1)==='style')assert.match(buf.trim(),/^-?[a-z-]+\s*:\s*\S/,buf);buf=''}
    else buf+=ch;
  }
  assert.equal(depth,0);
  assert.match(styles,/\.person-body\{[^}]*overflow:auto/);
  assert.match(styles,/100svh/);
});

test('open: real duty, totals, one encoded request, entries as text newest first',async()=>{
  const t=setup(); const box=(t.api.open(0),t.card());
  assert(box&&box.open&&box.parentNode===t.document.body);
  assert.equal(box.attrs['aria-labelledby'],'person-title-1');
  assert.equal(t.document.activeElement,byClass(box,'person-title')[0]);
  assert.equal(t.text('person-title'),'Аргир');
  assert.equal(byClass(box,'person-eyebrow')[0].textContent,'Вождь ковена');
  assert.match(t.text('person-clan'),/^Ковен «Лунный Камень» · 3 служител/);
  assert.equal(box.attrs['data-state'],'work');
  assert.equal(t.text('person-state'),'В работе');
  assert.equal(t.text('person-now-title'),'«Деньги с неба»');
  assert.match(t.text('person-now-time'),/ · уже 12 секунд$/);
  assert.equal(t.text('person-value'),'128');
  assert.equal(t.drawn.at(-1).index,0); assert.equal(t.drawn.at(-1).view.status,'work');
  assert.equal(t.fetches.length,1);
  assert.equal(t.fetches[0].url,'/api/participant?id=a%200%2F1');
  assert.equal(t.fetches[0].init.method,undefined,'GET by default, same origin');
  assert.equal(t.text('person-note'),'Записи загружаются…');
  t.fetches[0].reply(200,payload('a 0/1')); await settle();
  const items=byClass(box,'person-entry');
  assert.equal(items.length,2);
  assert.equal(byClass(items[0],'person-kind')[0].textContent,'Мольба');
  assert.equal(byClass(items[0],'person-text')[0].textContent,'Пусть добрая весть приходит вовремя.');
  assert.equal(byClass(items[1],'person-kind')[0].textContent,'Указ вождя');
  assert.equal(byClass(items[1],'person-meta')[0].textContent,'Текст написан моделью храма');
  assert.equal(items[1].children[1].textContent,'Совет ковена');
  assert.equal(byClass(box,'person-note')[0].hidden,true);
  assert.equal(t.text('person-count'),'· 2');
  assert.equal(t.text('person-summary'),'Шаман ковена «Лунный Камень». Сейчас: В работе. «Деньги с неба». Обрядов: 128.'.replace('Шаман','Вождь').replace('Обрядов:','Обрядов и указов:'));
});

test('update is cheap: no refetch per tick or per revision; count or session refetches',async()=>{
  const t=setup(); t.api.open(1); t.fetches[0].reply(200,payload('a1')); await settle();
  for(let i=0;i<20;i++){t.state.value=snapshot({now:NOW+i*1000,city:{...snapshot().city,revision:99+i}});t.api.update()}
  assert.equal(t.fetches.length,1);
  assert.match(t.text('person-now-time'),/час назад$/);
  const grown=clans.map(c=>({...c,shamans:c.shamans.map(p=>p.id==='a1'?{...p,count:13}:p)}));
  t.state.value=snapshot({clans:grown}); t.api.update();
  assert.equal(t.fetches.length,2);
  t.fetches[1].reply(200,payload('a1')); await settle();
  t.state.value=snapshot({session:101}); t.api.update();
  assert.equal(t.fetches.length,3);
  t.api.close();
  assert.equal(t.fetches[2].aborted,true);
  assert.equal(t.timers.size,0);
});

test('late, foreign and old-session answers never replace the open person',async()=>{
  const t=setup(); t.api.open(1); t.api.open(2);
  assert.equal(t.fetches[0].aborted,true);
  t.fetches[0].reply(200,payload('a1')); await settle();
  assert.equal(t.text('person-title'),'Вера');
  assert.equal(byClass(t.card(),'person-entry').length,0);
  t.fetches[1].reply(200,payload('someone-else')); await settle();
  assert.match(t.text('person-note'),/Не удалось получить записи/);
  assert.equal(byClass(t.card(),'person-retry')[0].hidden,false);
  byClass(t.card(),'person-retry')[0].click();
  assert.equal(t.fetches.length,3);
  t.fetches[2].reply(200,payload('a2',99)); await settle();      // ответ от прошлой сессии храма
  assert.match(t.text('person-note'),/Не удалось получить записи/);
});

test('waiting, preparing, unknown and offline are told apart; nothing is invented',()=>{
  const t=setup(); t.api.open(1);
  assert.equal(t.card().attrs['data-state'],'wait');
  assert.equal(t.text('person-now-title'),'Ждёт своей очереди в обряде');
  assert.match(t.text('person-now-time'),/^последний обряд был .* · час назад$/);
  assert.equal(byClass(t.card(),'person-total')[0].textContent,'Обрядов за всё время12');
  t.api.open(2);
  assert.equal(t.text('person-state'),'Готовится');
  assert.equal(t.text('person-now-title'),'Готовится к волне обрядов');
  assert.match(t.text('person-now-time'),/ · через 18 секунд$/);
  assert.equal(byClass(t.card(),'person-total')[1].textContent,'Последний обряд—ещё не было');
  t.state.value=snapshot({connected:false}); t.api.update();
  assert.equal(t.fetches.length,2);                                 // offline: the flying request is dropped, no new one
  assert.equal(t.fetches[1].aborted,true);
  assert.equal(t.text('person-banner'),OFFLINE);
  assert.match(t.text('person-note'),/Нет связи с храмом/);
  byClass(t.card(),'person-retry')[0].click();
  assert.equal(t.fetches.length,3);                                 // a person may still ask again
  t.state.value=snapshot({city:{}}); t.api.update();
  assert.equal(t.text('person-state'),'Неизвестно');
  assert.equal(t.text('person-now-title'),'Нет сведений о занятии');
});

test('failure backs off, manual retry is immediate, empty history is named honestly',async()=>{
  const t=setup(); t.api.open(10);
  t.fetches[0].reply(503,{}); await settle();
  t.state.value=snapshot({now:NOW+1000}); t.api.update();
  assert.equal(t.fetches.length,1);                                 // not before the 2 s pause
  t.state.value=snapshot({now:NOW+2000}); t.api.update();
  assert.equal(t.fetches.length,2);
  assert.equal(t.timers.size,1,'timeout armed');
  t.fetches[1].reply(200,payload('b0',100,[])); await settle();
  assert.equal(t.timers.size,0);
  assert.match(t.text('person-note'),/^Записей пока нет\. Храм не сохранил/);
  assert.equal(byClass(t.card(),'person-retry')[0].hidden,true);
  t.api.open(2); t.fetches[2].reply(200,payload('a2',100,[])); await settle();
  assert.match(t.text('person-note'),/^Записей пока нет\. Сюда попадут/);
});

test('history rechecks after a failed refresh and backs off even without an initial cache',async()=>{
  for(const cached of [true,false]){
    const t=setup(); t.api.open(1);
    if(cached){
      t.fetches.at(-1).reply(200,payload('a1')); await settle();
      t.state.value.now+=61000;t.api.update();
    }
    for(const delay of [2000,4000,8000]){
      const prior=t.fetches.length;
      t.fetches.at(-1).reply(503,{});await settle();
      assert.equal(byClass(t.card(),'person-entry').length,cached?2:0);
      t.state.value.now+=delay-1;t.api.update();assert.equal(t.fetches.length,prior);
      t.state.value.now+=1;t.api.update();assert.equal(t.fetches.length,prior+1);
    }
    t.fetches.at(-1).reply(200,payload('a1'));await settle();
    assert.equal(t.text('person-count'),'· 2');
  }
});

test('retained count without a timestamp does not say the resident never worked',()=>{
  const t=setup();t.api.open(10);
  assert.doesNotMatch(t.text('person-now-time'),/ещё не было/);
  assert.match(t.text('person-now-time'),/время/i);
});

test('markup in public data stays literal text',async()=>{
  const t=setup();
  const evil=clans.map(c=>({...c,shamans:c.shamans.map(p=>p.id==='a1'?{...p,name:'<img src=x onerror=1>'}:p)}));
  t.state.value=snapshot({clans:evil}); t.api.open(1);
  t.fetches[0].reply(200,payload('a1',100,[entry(NOW-1000,{text:'<b>жирно</b>'})])); await settle();
  assert.equal(t.text('person-title'),'<img src=x onerror=1>');
  assert.equal(t.text('person-text'),'<b>жирно</b>');
  assert.equal(byClass(t.card(),'img').length+byClass(t.card(),'b').length,0);
});

test('close by Escape or button aborts, restores focus; reopen reuses cache, slow refresh',async()=>{
  const t=setup();
  const trigger=new t.Element('button'); t.document.body.appendChild(trigger); trigger.focus();
  t.api.open(1); t.api.close();
  assert.equal(t.card().open,false);
  assert.equal(t.document.activeElement,trigger);
  assert.equal(t.api.open(1),true);
  assert.equal(t.fetches.length,2);                                 // the first request was aborted by close
  t.fetches[1].reply(200,payload('a1')); await settle();
  t.card().fire('cancel');                                          // Escape
  assert.equal(t.card().open,false);
  assert.equal(t.document.activeElement,trigger);
  t.api.open(1);
  assert.equal(t.fetches.length,2);                                 // same key: no second download
  assert.equal(byClass(t.card(),'person-entry').length,2);
  t.state.value=snapshot({now:NOW+61000}); t.api.update();
  assert.equal(t.fetches.length,3);                                 // quiet refresh after a minute
  assert.equal(byClass(t.card(),'person-entry').length,2);          // old entries stay while refreshing
  t.fetches[2].reply(200,payload('a1',100,[entry(NOW-1000)])); await settle();
  assert.equal(byClass(t.card(),'person-entry').length,1);
  byClass(t.card(),'person-close')[0].click();
  assert.equal(t.card().open,false);
});

test('neighbours stay inside the coven; map and coven actions close the card first',()=>{
  const t=setup(); t.api.open(1);
  const [prev,next]=byClass(t.card(),'person-step');
  assert.equal(prev.attrs['aria-label'],'Предыдущий служитель: Аргир');
  assert.equal(next.attrs['aria-label'],'Следующий служитель: Вера');
  t.card().fire('keydown',{key:'ArrowRight'});
  assert.equal(t.text('person-title'),'Вера');
  assert.equal(next.disabled,true);
  t.card().fire('keydown',{key:'ArrowLeft',altKey:true});
  assert.equal(t.text('person-title'),'Вера');
  byClass(t.card(),'person-btn-gold')[0].click();
  assert.deepEqual(t.moves,[['follow',2]]);
  assert.equal(t.card().open,false);
  assert.equal(t.api.open(13),false);
  assert.equal(t.api.open(10),true);
  assert.equal(byClass(t.card(),'person-nav')[0].hidden,true);
  byClass(t.card(),'person-btn')[1].click();
  assert.deepEqual(t.moves,[['follow',2],['clan',1]]);
  assert.equal(t.card().open,false);
  assert.notEqual(t.document.activeElement,t.card());
});

test('missing portrait falls back to a drawn silhouette; a vanished person is reported',()=>{
  const t=setup({portrait:null}); t.api.open(10);
  assert(t.pixels.count>10);
  assert.equal(t.drawn.length,0);
  t.state.value=snapshot({clans:[clans[0]]}); t.api.update();
  assert.equal(t.text('person-banner'),'Этот служитель больше не в списке храма.');
  assert.equal(t.card().attrs['data-state'],'unknown');
  assert.equal(byClass(t.card(),'person-entry').length,0);
});

test('optional hooks may be absent: card still opens, renders and closes',()=>{
  const t=setup({follow:undefined,showClan:undefined,portrait:undefined});
  assert.equal(t.api.open(1),true);
  assert.equal(byClass(t.card(),'person-btn').length,0);
  assert.equal(t.text('person-title'),'Борис');
  t.api.update(); t.api.close();
  assert.equal(t.card().open,false);
  const bare=new Function('document','fetch','setTimeout','clearTimeout','console',source+'\nreturn createPeople;')(
    makeDocument().document,()=>Promise.reject(Error('no network')),()=>0,()=>{},console)();
  assert.equal(bare.open(0),false);           // no state provider: nothing to show, nothing thrown
  assert.doesNotThrow(()=>{bare.update();bare.close()});
});
