import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from '../../scripts/build-personal-rhythm.mjs';
import {dayAt, slot, createPlan, calibrate, cueTimes, timing, guided, reserve, finish, parsePlan, summarize, textId} from '../study/rhythm.mjs';
const start=Date.parse('2026-12-26T21:00:00Z'), day=86400000;
const plan=()=>createPlan(start,()=>.2);
function evening(p,i,delta=0) {
 const t=start+i*day;
 return finish(reserve(p,t,4,5000),i,t+62000,60020,4+delta,guided(p,i)?cueTimes(5000):[]);
}

test('Minsk night rolls over at 04:00, including after midnight on New Year',()=>{
 const t=Date.parse('2027-01-01T01:00:00Z');
 assert.equal(dayAt(t)-dayAt(t-1),1);
 assert.equal(slot(plan(),start+3*3600000),0);
 assert.equal(slot(plan(),start+4*3600000),1);
});
test('seven weekday pairs, one guided and one free per text, balanced first week',()=>{
 for(const v of [0,.2,.5,.999999]){
  const p=createPlan(start,()=>v);
  assert.ok([3,4].includes(p.order.reduce((a,b)=>a+b)));
  for(let i=0;i<7;i++){
   assert.equal(textId(p.start,i),textId(p.start,i+7));
   assert.notEqual(guided(p,i),guided(p,i+7));
  }
 }
});
test('median period and actual frame timing reject invalid inputs and retain misses',()=>{
 assert.equal(calibrate([0,3000,8000,19500]),5000);
 for(const seq of [null,[],[0,0,4000,8000],[0,1500,NaN,3000],[0,1500,3000,24000]])assert.equal(calibrate(seq),null);
 assert.deepEqual(timing(15000,[0,30000,null,45100]),{missing:1,late:1,p95:15000});
 assert.throws(()=>timing(15000,[0,10]));
 assert.throws(()=>timing(15000,[0,13000,33000,null]));
});
test('an interrupted attempt occupies its own slot, cannot duplicate or backfill',()=>{
 const p=reserve(plan(),start,0,4000);
 assert.throws(()=>reserve(p,start+1000,5,4000));
 assert.throws(()=>reserve(plan(),start-day,3,4000));
 assert.throws(()=>reserve(plan(),start+day*14,3,4000));
 assert.throws(()=>reserve(plan(),start,true,4000));
 assert.throws(()=>finish(p,0,start+200000,60000,0,[]));
 assert.equal(summarize(p).mean,null);
 const q=evening(p,7,2);
 assert.equal(summarize(q).pairs.length,0);
 assert.equal(summarize(q).completed,1);
 assert.equal(summarize(q).interrupted,1);
});
test('answer first differences, then paired difference, signs independent of assignment order',()=>{
 let p=plan();
 for(let i=0;i<14;i++)p=evening(p,i,guided(p,i)?1:-2);
 const r=summarize(p);
 assert.equal(r.mean,3);assert.equal(r.pairs.length,7);assert.equal(r.completed,14);
 assert.deepEqual(parsePlan(JSON.stringify(p),start+day*14),p);
 p.days[1]=null;
 assert.equal(summarize(p).pairs.length,6);
 assert.equal(summarize(p).mean,3);
});
test('restore rejects unknown versions, future sessions, bad ratings and cross-day swaps',()=>{
 const p=evening(plan(),0,1);
 for(const mut of [x=>x.version++,x=>x.days[0].after=42,x=>x.days[0].period=0,x=>x.days.reverse(),x=>x.order.fill(1),x=>x.days[0].elapsed=59999]){
  const tmp=structuredClone(p);mut(tmp);
  assert.throws(()=>parsePlan(JSON.stringify(tmp),start+day));
 }
 assert.throws(()=>parsePlan(JSON.stringify(p),start-50));
 assert.throws(()=>parsePlan(' '.repeat(40001),start));
 assert.throws(()=>finish(p,0,start+62500,60000,5,[]));
});
const page=build();
test('portable build embeds catalog and JS once, with network disabled',()=>{
 assert.equal((page.match(/"id":"g\d\d"/g)||[]).length,24);
 assert.equal((page.match(/<script>/g)||[]).length,1);
 assert.match(page,/connect-src 'none'/);assert.doesNotMatch(page,/\bfetch\(|getUserMedia|https?:\/\//);
 assert.equal(page,build());
});
function app(store={},t=start){
 const nodes={},listeners={},callbacks=new Map();
 let ms=0,uid=0;
 const node=()=>({textContent:'',dataset:{},children:[],hidden:false,append(x){this.children.push(x)},
   replaceChildren(){this.children=[]},setAttribute(){},focus(){}});
 for(const [,id] of page.matchAll(/ id="([\w-]+)"/g))nodes[id]=node();
 const document={getElementById:id=>nodes[id],hidden:false,createElement:node,
   addEventListener:(name,fn)=>{listeners[name]=fn}};
 const context=vm.createContext({document,window:{addEventListener:(n,f)=>{listeners[n]=f}},
   localStorage:{setItem:(k,v)=>store[k]=v,getItem:k=>store[k]??null,removeItem:k=>delete store[k]},
   performance:{now:()=>ms},Date:{now:()=>t+ms},
   requestAnimationFrame:f=>(callbacks.set(++uid,f),uid),cancelAnimationFrame:id=>callbacks.delete(id)});
 vm.runInContext(page.split('<script>')[1].split('</script>')[0],context);
 const advance=interval=>{ms+=interval;const list=[...callbacks.values()];callbacks.clear();list.forEach(cb=>cb())};
 const press=(i=0)=>{const b=nodes.controls.children[i];assert.ok(b&&!b.disabled);b.onclick()};
 function begin(){
   press();press();
   for(let j=0;j<3;j++){advance(5000);press()}
   assert.equal(nodes.title.textContent,'Перед минутой');
   nodes.rating.children[4].onclick();press();
   assert.equal(nodes.title.textContent,'Вечерняя минута');
 }
 return {nodes,document,begin,advance,press,listeners};
}
test('standalone script traverses all 14 days on a fake clock, preserves data on reload',()=>{
 const store={};
 for(let i=0;i<14;i++){
   const a=app(store,start+i*day);a.begin();
   for(let j=0;j<60;j++)a.advance(1000);
   assert.equal(a.nodes.title.textContent,'После минуты');
   a.nodes.rating.children[5].onclick();a.press();
   assert.equal(a.nodes.title.textContent,i===13?'Итог двух недель':'Минута завершена');
 }
 const saved=parsePlan(Object.values(store)[0],start+14*day);
 assert.equal(summarize(saved).mean,0);assert.equal(summarize(saved).pairs.length,7);
});
test('hidden page and blocked frame never create an observed score',()=>{
 for(const hide of [true,false]){
   const store={},a=app(store);a.begin();
   if(hide){a.document.hidden=true;a.listeners.visibilitychange()}
   else a.advance(3000);
   assert.equal(a.nodes.title.textContent,'Вечер пропущен');
   assert.equal(summarize(parsePlan(Object.values(store)[0],start+day)).completed,0);
 }
});
test('blocked storage keeps a session in memory and offers an explicit export',()=>{
 const a=app(new Proxy({},{get(){throw Error('disabled')}}));
 assert.equal(a.nodes.volatile.hidden,false);
 a.begin();
 for(let j=0;j<60;j++)a.advance(1000);
 a.nodes.rating.children[0].onclick();a.press();
 assert.equal(a.nodes.title.textContent,'Минута завершена');
 assert.equal(a.nodes.export.disabled,false);
 assert.match(a.nodes.intro.textContent,/JSON/);
});
