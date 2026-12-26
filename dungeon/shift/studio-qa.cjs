'use strict';
// node dungeon/shift/studio-qa.cjs [reviewed.html] [--wav /tmp/rehearsal.wav]
// No package installs or network. Do not run against arbitrary downloads.
// Runs the bundled scripts in a DOM / mono audio test double. Neither a human
// listening test nor proof that a physical device or browser renders correctly.
const fs=require('node:fs'),vm=require('node:vm');
const args=process.argv.slice(2), wi=args.indexOf('--wav');
const wav=wi<0?null:args.splice(wi,2)[1];
if(wi>=0&&!wav)throw Error('Specify a new filename for the rehearsal');
const html=fs.readFileSync(args[0]||__dirname+'/index.html','utf8');
console.log('Bundle SHA-256:',require('node:crypto').createHash('sha256').update(html).digest('hex'));
function check(ok,msg){if(!ok)throw Error(msg);}
const same=(a,b,why)=>check(JSON.stringify(a)===JSON.stringify(b),why);
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
const rate=22050;
const peak=a=>a.reduce((p,n)=>Math.max(p,Math.abs(n)),0);
const scripts=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)];
check(scripts.length&&!/<(?:script|img|audio|video|iframe|source)\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=["'](?!data:)|@import\s|url\(\s*["']?(?:https?:|\/\/)/i.test(html),'Not a self-contained bundle');
const hooks=new WeakMap();
function observe(win,audio){
  const h=hooks.get(win);
  return !h?audio:new Proxy(audio,{get(t,k){
    if(k==='cue'||k==='step')return (...a)=>{h[k].push(JSON.parse(JSON.stringify(a)));return t[k](...a);};
    return t[k];
  }});
}
const src=scripts.map(x=>x[1]).join('\n;\n');
const game=vm.runInNewContext(src+'\n;const original=createShiftAudio;'+
  'createShiftAudio=(win,...args)=>observe(win,original(win,...args));'+
  '({createTempleShift,createShiftAudio:original,startLivingShift})',{observe},
  {filename:'studio.inline.js',timeout:4000});

// Models exactly mono buffer -> gain nodes -> optional shared waveshaper.
// No resampling, hardware routes or device-specific processing.
function rig(block=false){
  const all=[],played=[],samples=[];
  let reject;
  class Param{
    constructor(){this.base=1;this.points=[];}
    set value(n){this.base=n;}
    get value(){return this.points.at(-1)?.v??this.base;}
    setValueAtTime(v,t){this.points.push({v,t});return this;}
    linearRampToValueAtTime(v,t){this.points.push({v,t,ramp:true});return this;}
    cancelScheduledValues(t){this.points=this.points.filter(p=>p.t<t);return this;}
    at(t){
      let last=this.base,when=0;
      for(const p of this.points){
        if(p.t>t)return p.ramp&&p.t>when?last+(p.v-last)*(t-when)/(p.t-when):last;
        last=p.v;when=p.t;
      }
      return last;
    }
  }
  class Node{
    connect(to){this.to=to;return to;}
    disconnect(){this.to=null;}
  }
  class Context{
    constructor(){
      this.currentTime=this.n=0;this.state='suspended';this.sampleRate=rate;
      this.sources=new Set();this.destination=new Node();all.push(this);
    }
    change(s){this.state=s;this.onstatechange?.();}
    async resume(){
      if(block&&!reject)return new Promise((_,r)=>{reject=r;});
      if(this.state==='closed')throw Error('Closed context');
      this.change('running');
    }
    async close(){this.change('closed');this.sources.clear();}
    async suspend(){if(this.state!=='closed')this.change('suspended');}
    createGain(){return Object.assign(new Node(),{gain:new Param()});}
    createWaveShaper(){return Object.assign(new Node(),{curve:null});}
    createBuffer(ch,n,sr){
      check(ch===1&&sr===rate,'Unexpected PCM format');
      const data=new Float32Array(n);
      return {length:n,sampleRate:sr,duration:n/sr,getChannelData:()=>data};
    }
    createBufferSource(){
      const s=Object.assign(new Node(),{
        start:(at=0,offset=0)=>{
          check(!s.started&&s.buffer,'Invalid buffer start');
          s.started=true;s.offset=offset;s.at=Math.max(at,this.currentTime);
          s.end=s.loop?Infinity:s.at+s.buffer.duration-offset;
          this.sources.add(s);played.push(s);
        },
        stop:(t=0)=>{s.end=Math.min(s.end,Math.max(t,this.currentTime));}
      });
      return s;
    }
    advance(n,out){
      if(this.state!=='running')return;
      let curve;
      for(const s of this.sources){
        if(!out)break;
        const gains=[];let node=s.to;
        while(node&&node!==this.destination){
          if(node.gain)gains.push(node.gain);
          else if(node.curve){check(!curve||curve===node.curve,'Multiple shapers');curve=node.curve;}
          else throw Error('Unmodelled audio graph');
          node=node.to;
        }
        if(!node)continue;
        const d=s.buffer.getChannelData(0);
        const off=this.n-Math.round((s.at-s.offset)*rate);
        const start=Math.max(0,Math.round(s.at*rate)-this.n),end=Math.min(n,Math.round(s.end*rate)-this.n);
        for(let i=start;i<end;i++){
          let v=d[(i+off)%d.length];
          for(const g of gains)v*=g.at((this.n+i)/rate);
          out[i]+=v;
        }
      }
      if(curve)for(let i=0;i<n;i++){
        const x=(Math.max(-1,Math.min(1,out[i]))+1)*(curve.length-1)*.5,j=Math.floor(x);
        out[i]=curve[j]+((curve[j+1]??curve[j])-curve[j])*(x-j);
      }
      this.n+=n;this.currentTime=this.n/rate;
      for(const s of [...this.sources])if(s.end<=this.currentTime){this.sources.delete(s);s.onended?.();}
    }
  }
  function advance(seconds,record=false){
    const n=Math.round(seconds*rate),out=record?new Float32Array(n):null;
    for(const c of all)c.advance(n,out);
    if(record){check(Number.isFinite(peak(out)),'Nonfinite PCM');samples.push(out);}
    return out;
  }
  return {all,played,samples,advance,Context,late:()=>reject(Error('delayed resume rejection')),
    live:()=>all.filter(c=>c.state!=='closed'),
    active:()=>all.filter(c=>c.state==='running').flatMap(c=>[...c.sources])};
}

function audioRig(block=false){
  const r=rig(block),states=[];
  const audio=game.createShiftAudio({AudioContext:r.Context,setTimeout:()=>1,clearTimeout(){}},s=>states.push(s));
  return {...r,states,audio};
}
async function graphTest(){
  const r=audioRig(),a=r.audio;
  check(!r.all.length,'Audio started on load');
  await a.enable();await flush();
  check(r.active().every(s=>s.loop),'Unexpected cue on entry');
  for(const bus of ['master','sfx','score','ambience','choir']){
    a.setLevel(bus,1);check(a.getLevels()[bus]===1,'Missing fader '+bus);
  }
  a.scene(game.createTempleShift().view());r.advance(.5);
  const marks=new Set();
  for(const type of ['pass','fail','lock','unlock','bell','evidence','rollback','lesson','recite','alarm']){
    const e={id:'t-'+type,type,minute:45,singers:['aster','beryl','cinder']};
    const k=r.played.length;a.cue(e);const n=r.played.length;
    check(k<n,'No sources: '+type);a.cue(e);check(r.played.length===n,'Repeated event '+type);
    marks.add(JSON.stringify(r.played.slice(k).map(s=>{
      const d=s.buffer.getChannelData(0);check(peak(d)>.0001&&Number.isFinite(peak(d)),'Empty PCM '+type);
      let h=0;for(let i=0;i<d.length;i+=13)h=Math.imul(h^Math.round(32767*d[i]),16777619);
      return [d.length,h];
    })));
    r.advance(8);
  }
  check(marks.size===10,'Identical event signals');
  const surfaces=new Set();
  for(const mat of ['stone','carpet','bridge']){
    const k=r.played.length;a.step(mat,false,0);r.advance(1);
    check(r.played.length>k&&peak(r.played[k].buffer.getChannelData(0))>.0001,'No '+mat+' footsteps');
    surfaces.add(r.played[k].buffer);
  }
  check(surfaces.size===3,'Surface does not affect steps');
  const k=r.played.length;
  for(let i=0;i<100;i++){a.step('stone',i%3===2,2);r.advance(.18);}
  check(r.played.length>k+60,'Most walking sounds absent');
  r.advance(8);
  check(r.active().length<=4&&r.active().every(s=>s.loop),'Footsteps accumulated');
  // Counterfactual: identical mix, same bell and time, only Aster differs.
  // His layer may not leak before the 510 ms response or persist after it.
  function firstBeat(singers){
    a.reset();r.advance(.25);
    a.cue({type:'bell',id:'first',minute:45,singers});
    return r.advance(3.5,true);
  }
  const empty=firstBeat([]),filled=firstBeat(['aster']);
  let answer=0,leak=0;
  for(let i=0;i<empty.length;i++){
    const d=Math.abs(empty[i]-filled[i]);
    if(i/rate<.5||i/rate>2.1)leak=Math.max(leak,d);else answer=Math.max(answer,d);
  }
  check(answer>.02&&leak<.0001,'Missing or mistimed first voice: '+[answer,leak]);
  a.reset();a.scene({...game.createTempleShift().view(),alarm:'critical'});r.advance(.4);
  for(const type of ['lock','alarm','pass','fail','escort','end','evidence','bell','recite'])
    a.cue({type,id:'burst-'+type,minute:45,singers:['aster','beryl','cinder']});
  const db=20*Math.log10(peak(r.advance(3,true)));
  check(db>-64&&db<=-1,'Stress peak '+db+' dBFS');
  a.pause(true);await flush();r.advance(.2);
  check(peak(r.advance(.2,true))<.0001,'Audible tail while paused');
  a.pause(false);await flush();r.advance(.3);
  check(r.active().every(s=>s.loop),'Old cue on resume');
  for(let i=0;i<20;i++){
    a.mute();await flush();r.advance(.2);check(peak(r.advance(.1,true))===0,'Mute left a tail');
    await a.enable();await flush();
    check(r.live().length===1&&r.active().every(s=>s.loop),'Leaked context / cue after toggle '+i);
  }
  a.destroy();await flush();check(!r.live().length,'Leaked context on teardown');
  const race=audioRig(true),pending=race.audio.enable();
  await flush();race.audio.mute();await flush();await race.audio.enable();await flush();race.late();
  await Promise.allSettled([pending]);await flush();
  check(race.states.at(-1)==='running'&&race.live().length===1,'Stale rejection disabled newer audio');
  race.live()[0].change('interrupted');await flush();
  check(race.states.at(-1)!=='running','Interrupted context shown live');race.audio.destroy();
  console.log('PCM: 10 signatures, 3 surfaces, 100 steps, 20 toggles, interruption and late rejection; burst '+db.toFixed(2)+' dBFS');
}

function el(tag='div'){
  const ev=new Map(),nop=()=>{};
  const node={get lastElementChild(){return this.children.at(-1)},dataset:{},attrs:{},style:{setProperty:nop},classList:{toggle:nop,add:nop,remove:nop},
    tagName:tag.toUpperCase(),children:[],textContent:'',open:false,disabled:false,hidden:false,
    addEventListener(k,f){if(!ev.has(k))ev.set(k,new Set());ev.get(k).add(f);},
    removeEventListener(k,f){ev.get(k)?.delete(f);},
    fire(k,x={}){for(const fn of ev.get(k)||[])fn({target:node,preventDefault:nop,...x});},
    click(){check(!node.disabled,'Disabled target');node.fire('click',{detail:0});node.onclick?.({detail:0});},
    showModal(){node.open=true;},close(){node.open=false;node.fire('close');},
    append(...a){node.children.push(...a);},replaceChildren(...a){node.children=a;},
    prepend(...a){node.children=[...a,...node.children.filter(x=>!a.includes(x))];},
    focus:nop,querySelectorAll:()=>[],querySelector:()=>null,
    setAttribute(k,v){node.attrs[k]=String(v);},getAttribute(k){return node.attrs[k]??null;},
    removeAttribute(k){delete node.attrs[k];},
    getContext:()=>paint,getBoundingClientRect:()=>({left:0,top:0,width:480,height:288})};
  const paint=new Proxy({canvas:node,measureText:t=>({width:t.length*6})},{get:(o,k)=>o[k]??nop});
  return node;
}
function mount(mode,store=new Map(),record=false,overrides={}){
  const dom=el('document'),win=el('window'),nodes={},queue=new Map(),r=rig(),observed={cue:[],step:[]};
  hooks.set(win,observed);let frameId=0,ms=0;
  const blank=tag=>Object.assign(el(tag),{ownerDocument:dom});
  for(const m of html.split('<script')[0].matchAll(/<(\w+)\b[^>]*\sid="([^"]+)"[^>]*>/gi)){
    const e=blank(m[1]);e.id=m[2];nodes[m[2]]=e;
    for(const a of m[0].matchAll(/([a-z-]+)="([^"]+)"/g)){
      e.setAttribute(a[1],a[2]);if(a[1]==='value')e.value=a[2];
      if(a[1].startsWith('data-'))e.dataset[a[1].slice(5)]=a[2];
    }
  }
  const get=k=>nodes[k]||null;
  Object.assign(dom,{getElementById:get,createElement:blank,createElementNS:(ns,tag)=>blank(tag),hidden:false});
  Object.assign(win,{document:dom,requestAnimationFrame:f=>{queue.set(++frameId,f);return frameId;},
    cancelAnimationFrame:id=>queue.delete(id),matchMedia:()=>({matches:false}),
    setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v))}});
  if(mode!=='missing')win.AudioContext=r.Context;
  Object.assign(win, overrides);
  const api=game.startLivingShift(dom,win,{intro:true}),choices=get('choices'),dialog=get('talk');
  const choice=(k,v)=>choices.children.find(b=>b.dataset[k]===v);
  function press(action){
    const c=choice('action',action);
    check(c,'Missing '+action+': '+JSON.stringify(choices.children.map(b=>b.dataset)));c.click();
  }
  function close(){if(dialog.open)get('close').click();}
  function frame(){
    const fns=[...queue.values()];queue.clear();ms+=80;
    for(const fn of fns)fn(ms);r.advance(.08,record);
  }
  function move(id){
    if(dialog.open&&dialog.dataset.panel==='station'&&dialog.dataset.scene===id)return;
    close();check(api.walkTo(id),'No route to '+id);
    for(let i=0;i<160&&!dialog.open;i++)frame();
    check(dialog.open&&dialog.dataset.scene===id&&get('walk').dataset.near===id,'Wrong destination '+id+' '+api.view().clock);
  }
  function act(token){
    const [id,action]=token.split('/');move(id);
    const before=api.view(),k=observed.cue.length,rule=before.stations[id].actions.find(x=>x.id===action);
    check(rule,token+' unavailable at '+before.clock);press(action);
    if(rule.confirm){
      const prior=api.save();press('cancel');same(api.view(),before,'Cancelled order changed state');
      check(observed.cue.length===k,'Cancelled order leaked a cue');
      press(action);const yes=choice('confirm',action);check(yes,'No confirmation for '+token);yes.click();
      check(api.save().length===prior.length+1,'Wrong decision count');
    }
    check(api.save().at(-1)?.action===action,'UI did not commit '+token);
    r.advance(.56,record);
  }
  async function enter(){
    const initial=api.save();
    check(!r.all.length,'Context before start');
    check(dialog.dataset.panel==='intro'&&choice('action','start-sound')&&choice('action','start-quiet'),'Missing entry choice');
    press(mode==='quiet'?'start-quiet':'start-sound');await flush();
    same(api.save(),initial,'Entrance changed decisions');
    if(mode==='sound')check(r.live().some(c=>c.state==='running'),'Startup did not play');
    else check(!r.live().length,'Unexpected active context');
    check(!observed.cue.some(([e])=>['bell','recite'].includes(e.type)),'Entry replayed bell or choir');
    r.advance(.3,record);
  }
  return {r,api,win,dom,dialog,act,move,press,close,enter,choice,frame,get,observed,store,cues:()=>observed.cue.map(x=>x[0])};
}
const opening=['guard/report','cell/hear:aster','archive/ledger','altar/echo'];
const clean=[...opening,'chief/clear:aster','cell/hear:beryl','archive/trace','chief/isolate:beryl','quarantine/review',
  'trainer/fit:beryl:pause','trainer/fit:beryl:scope','guard/exam:beryl','chief/release:beryl','cell/hear:cinder',
  'archive/copies','chief/supervise:cinder','trainer/fit:cinder:proof','trainer/fit:cinder:count',
  'guard/exam:cinder','chief/release:cinder','altar/recite','exit/finish'];
const bRoute=['guard/report','cell/hear:beryl','archive/trace'];
const trap=[...bRoute,'chief/restrict:beryl','trainer/fit:beryl:scope','trainer/fit:beryl:solo',
  'guard/exam:beryl','trainer/undo:beryl','trainer/fit:beryl:pause','guard/exam:beryl','chief/release:beryl'];
const beryl=v=>v.cases.find(b=>b.id==='beryl');
function rulesTest(){
  function trace(path){
    const engine=game.createTempleShift(),states=[];
    for(const token of path){
      const [s,a]=token.split('/');
      check(engine.act(s,a,{approve:true}).ok,'Illegal trace '+token);states.push(engine.view());
      same(game.createTempleShift('ru',engine.save()).view(),engine.view(),'Replay differs at '+token);
    }
    return {states,engine};
  }
  const unproven=trace(['guard/report','cell/hear:aster','chief/hold:aster','cell/hear:beryl','altar/echo','archive/ledger']).engine;
  const innocent=unproven.view().cases.find(b=>b.id==='aster');
  check(innocent.stage==='review'&&innocent.station==='cell'&&innocent.version===1,'Expired hold taught or transferred Aster');
  const quarantine=[...bRoute,'chief/isolate:beryl'];
  const entered=trace(quarantine).engine,original=beryl(entered.view());
  check(original.order&&original.left===15&&!entered.view().doors.quarantine&&entered.view().patrol.busy,
    '20 minute quarantine did not reserve guard');
  for(let i=0;i<3;i++)check(entered.act('guard','wait').ok,'Cannot wait for expiry');
  const after=beryl(entered.view());
  check(!after.order&&entered.view().doors.quarantine&&!after.verified&&after.version===original.version,
    'Expiry altered clearance/training or failed to unlock');
  const reviewed=trace([...quarantine,'chief/appeal:beryl']).engine;
  while(reviewed.view().minute<45)check(reviewed.act('guard','wait').ok,'No way to reach bell');
  check(reviewed.view().events.strike,'Appeal left ghost protection on untrained Beryl');
  const trial=trace(trap).states.map(beryl),bad=trial[6],rollback=trial[7],pass=trial[9];
  check(bad.passed===8&&bad.controlPassed<8&&bad.control.some(x=>!x.ok&&x.actual!==x.expected)
    &&!bad.verified,'Perfect practice hid a control failure');
  const invalid=trace(trap.slice(0,7)).engine,before=invalid.view();
  check(!invalid.act('chief','release:beryl',{approve:true}).ok,'Failed control authorized');
  same(before,invalid.view(),'Denied release changed state');
  check(rollback.version>bad.version&&!rollback.control.length&&!rollback.verified,'Rollback kept old exam');
  check(pass.verified&&pass.controlPassed===8&&trial[10].stage==='released','Recovery not achievable');
  console.log('20-minute expiry, appeal → recurrence; Beryl practice 8, control '+bad.controlPassed+' → 8 after rollback, correction and re-test');
}

async function runUI(path,mode='quiet',record=false){
  const d=mount(mode,new Map(),record),m=game.createTempleShift(),route=[];
  await d.enter();
  for(const token of path){
    d.act(token);
    const [station,action]=token.split('/');
    check(m.act(station,action,{approve:true}).ok,'Invalid scenario '+token);
    same(d.api.view(),m.view(),'Controller diverged at '+token);
    same(d.api.save(),m.save(),'History diverged at '+token);
    const {x,y}=d.api.position();route.push({x,y,clock:d.api.view().clock});
  }
  if(mode!=='sound')check(!d.r.played.length,'Unexpected audio in '+mode);
  return {d,trace:{route,saved:d.api.save(),final:d.api.view()}};
}
async function uiTest(){
  const head=await runUI(clean,'sound'),{d}=head;
  check(head.trace.final.ending==='complete','Incomplete final shift');
  const events=d.cues(),types=events.map(e=>e.type);
  check(events.every(e=>e.id&&e.caption&&e.place&&e.serial&&e.shiftId&&Number.isInteger(e.minute))&&
    new Set(events.map(e=>e.id)).size===events.length,'Missing or repeated event identity');
  for(const type of ['lock','unlock','bell','pass','evidence','lesson','recite'])
    check(types.includes(type),'No committed '+type);
  check(types.filter(t=>t==='bell').length===2&&types.filter(t=>t==='recite').length===1,
    'Unexpected bell or choir count');
  check(d.observed.step.some(x=>!x[1])&&d.observed.step.some(x=>x[1]),'Missing hero or guard steps');
  const saved=d.api.save(),prior=[...d.store];
  d.press('replay');
  let reachedFinal=false;
  for(let i=0;i<2800&&!d.dialog.open;i++){
    d.frame();
    if (!d.dialog.open && !reachedFinal && d.get('walk').dataset.ended==='true') {
      same(d.api.view(),head.trace.final,'Replayed orders did not reproduce the final state');
      reachedFinal=true;
    }
  }
  check(reachedFinal,'Replay returned to the original debrief before the last decision');
  check(d.dialog.open&&d.dialog.dataset.panel==='debrief','Replay did not return to results');
  same(d.api.save(),saved,'Replay overwrote decisions');same([...d.store],prior,'Replay overwrote save');
  check(!d.cues().slice(events.length).some(e=>['bell','recite'].includes(e.type)),'Repeated bell or choir');
  d.api.destroy();
  for(const mode of ['quiet','missing']){
    const other=await runUI(clean,mode);
    same(head.trace,other.trace,'Sound changed verdict, route, time or weights: '+mode);
    other.d.api.destroy();
  }
  const trial=await runUI(trap,'sound',!!wav);
  const t=trial.d.cues().map(x=>x.type);
  check(t.includes('fail')&&t.includes('rollback')&&t.indexOf('pass')>t.indexOf('fail'),'Missing fail → rollback → pass');
  trial.d.r.advance(1.5,!!wav);trial.d.api.destroy();
  const wait=Array(4).fill('guard/wait');
  const early=await runUI([...opening,'chief/clear:aster',...wait],'sound',!!wav);
  const missed=await runUI([...opening,'guard/wait',...wait],'sound',!!wav);
  const first=early.d.cues(),second=missed.d.cues();
  const bells=events=>events.filter(e=>e.type==='bell');
  for(const run of [early,missed]){
    const e=bells(run.d.cues());
    check(run.trace.final.clock==='21:45'&&e.length===1&&e[0].minute===45,'Missing or repeated 21:45');
    run.d.r.advance(3.5,!!wav);
  }
  check(!early.trace.final.events.gap&&missed.trace.final.events.gap,'No visible first-bell contrast');
  check(bells(first)[0].singers.includes('aster')&&!bells(second)[0].singers.includes('aster'),'No first-voice contrast');
  const shared=arr=>arr.filter(e=>e.serial<=opening.length);
  same(shared(first),shared(second),'Different cue for the same evidence');
  early.d.api.destroy();missed.d.api.destroy();
  const late=await runUI(['guard/report',...Array(35).fill('guard/wait')],'sound');
  same(bells(late.d.cues()).map(e=>e.minute),[45,90,135,180],'Midnight bell sequence');
  check(late.trace.final.events.meal&&!late.trace.final.choir.performed,'Missing meal or unearned choir');
  late.d.api.destroy();
  const locked=await runUI([...bRoute,'chief/isolate:beryl'],'sound');
  const snapshot=locked.d.api.save();locked.d.api.destroy();
  const restored=mount('sound',locked.d.store);await restored.enter();
  check(!restored.api.view().doors.quarantine,'Reload reopened shortcut');
  same(restored.api.save(),snapshot,'Reload lost quarantine');
  restored.api.pause();await flush();restored.r.advance(.2);
  check(peak(restored.r.advance(.3,true))===0,'Pause did not go quiet');
  for(const bus of ['master','ambience','sfx','score','choir']){
    const input=restored.get('mix-'+bus);input.value='32';input.fire('input');
    check(input.getAttribute('aria-valuetext')==='32%','Fader '+bus+' did not update');
  }
  restored.api.resume();await flush();
  restored.dom.hidden=true;restored.dom.fire('visibilitychange');await flush();restored.r.advance(.2);
  check(peak(restored.r.advance(.3,true))===0,'Hidden tab still playing');
  restored.win.fire('pagehide');restored.dom.hidden=false;restored.win.fire('pageshow');
  restored.dom.fire('visibilitychange');await flush();
  check(!restored.cues().length&&restored.r.active().every(s=>s.loop),'Stale cue on return');
  restored.api.destroy();
  // Two tabs loaded before either one issued an order. Simulate a delayed
  // storage event so the pre-write read must also detect the other tab.
  const sharedStore=new Map(), firstTab=mount('quiet',sharedStore), secondTab=mount('quiet',sharedStore);
  await firstTab.enter(); await secondTab.enter();
  firstTab.act('guard/report'); firstTab.act('cell/hear:aster');
  const current=sharedStore.get('hram.warden.shift.v1');
  secondTab.act('guard/report');
  check(secondTab.get('save').dataset.error==='1' && sharedStore.get('hram.warden.shift.v1')===current,
    'Stale tab overwrote more recent decisions');
  firstTab.api.destroy();secondTab.api.destroy();
  const damaged=new Map([['hram.warden.shift.v1','{"forged":true}']]);
  const reset=mount('quiet',damaged);await reset.enter();
  check(!reset.api.save().length&&reset.api.view().minute===0&&reset.get('save').dataset.error==='1',
    'Damaged save restored capabilities or silently disappeared');
  reset.act('guard/report');check(damaged.get('hram.warden.shift.v1')==='{"forged":true}','Damaged save overwritten');
  reset.api.destroy();
  console.log('UI double: same 22-action path sound/quiet/missing; exam failure and rollback; both first bells; midnight; restore, full replay, two tabs and visibility');
  if(wav)writeWav([early.d.r.samples,missed.d.r.samples,trial.d.r.samples]);
}
function writeWav(groups){
  const clips=[];
  for(const [i,group] of groups.entries()){
    if(i)clips.push(new Float32Array(rate));
    console.log('Rehearsal '+['Aster','Gap','Control'][i]+': '+(clips.reduce((n,a)=>n+a.length,0)/rate).toFixed(2)+' s');
    // Align both first bells (7.94 s into each 12 s window). Keep the
    // correction arc intact. Only soften the artificial edit points.
    const n=Math.min((i===2?25:12)*rate,group.reduce((n,a)=>n+a.length,0));
    const excerpt=new Float32Array(n);
    let rest=n;
    for(let j=group.length-1;j>=0&&rest;j--){
      const chunk=group[j],used=Math.min(rest,chunk.length);
      rest-=used;excerpt.set(chunk.subarray(chunk.length-used),rest);
    }
    const fade=Math.min(Math.floor(rate*.03),Math.floor(n/2));
    for(let k=0;k<fade;k++){excerpt[k]*=k/fade;excerpt[n-1-k]*=k/fade;}
    clips.push(excerpt);
  }
  const n=clips.reduce((n,a)=>n+a.length,0),bytes=n*2;
  const f=Buffer.alloc(44+bytes);
  f.write('RIFF');f.writeUInt32LE(36+bytes,4);f.write('WAVEfmt ',8);
  f.writeUInt32LE(16,16);f.writeUInt16LE(1,20);f.writeUInt16LE(1,22);
  f.writeUInt32LE(rate,24);f.writeUInt32LE(rate*2,28);
  f.writeUInt16LE(2,32);f.writeUInt16LE(16,34);f.write('data',36);f.writeUInt32LE(bytes,40);
  let j=44,p=0;
  for(const a of clips)for(const x of a){p=Math.max(p,Math.abs(x));check(p<=1,'Rehearsal clip');f.writeInt16LE(Math.round(x*32767),j);j+=2;}
  check(p>.001,'Empty recording');fs.writeFileSync(wav,f,{flag:'wx'});
  console.log('Simulated mono signal (not a hardware capture): '+(n/rate).toFixed(2)+' s, '+(20*Math.log10(p)).toFixed(2)+' dBFS');
}
async function templeViewTest() {
  let calls=0, city=0, denied=false;
  function source(origin) {
    const at=1800000000000;
    return {location:{origin,pathname:'/dungeon/',assign(p){check(p==='/','bad city URL');city++}},
      Date,performance:{now:()=>0},AbortController,
      fetch:async (url,init)=>{
        ++calls;
        check(url==='/api/memory'&&init.method==='GET'&&init.redirect==='error'&&init.mode==='same-origin','unexpected network');
        return {status:denied?403:200,headers:{get:()=>'application/json; charset=utf-8'},
          json:async()=>({snapshotAt:at,sync:{at,mode:'cloud',cloudAt:at+6000},cycles:784,events:233,
            nodes:[{name:'Память · SQLite',status:'live',at},{name:'Azure · голос',status:'live',at,detail:'PRIVATE'}],
            identity:{name:'PRIVATE'}})};
      }};
  }
  for (const origin of ['null','https://templatefap.top.example','https://hram-studio-shift.offflinerpsy.chatgpt.site']) {
    const t=mount('quiet', new Map(), false, source(origin));
    check(t.get('speech').textContent.includes('без связи с Храмом')&&!t.choice('action','temple-home'),'demo disclosure');
    await t.enter();t.api.pause();check(!t.choice('action','observation'),'mock live control in demo');
    t.api.destroy();
  }
  check(!calls,'offline fetch');
  const t=mount('quiet',new Map(),false,source('https://templatefap.top'));
  const copy=()=>t.get('choices').children.flatMap(x=>x.children.map(y=>y.textContent)).join(' ');
  const initial=t.api.save();
  await flush();
  check(calls===1&&t.get('speaker').textContent==='Дозор Храма','no initial temple view');
  check(copy().includes('784')&&copy().includes('233')&&!copy().includes('PRIVATE'),'redaction');
  check(copy().includes('Azure · голос: свежие данные')&&copy().includes('Azure · смысл: нет данных'),'receipt display');
  check(!t.r.all.length,'unexpected audio');
  t.press('temple-home');check(city===1,'city URL');
  t.close();check(t.choice('action','start-quiet')&&t.choice('action','start-sound'),'escape skipped training choice');
  t.press('observe-intro');t.dialog.close();check(t.choice('action','start-quiet'),'native close skipped choice');
  t.press('observe-intro');t.press('practice');await t.enter();same(t.api.save(),initial,'view altered decisions');
  t.api.pause();t.press('observation');check(copy().includes('784'),'observation not accessible');
  t.dom.hidden=true;t.dom.fire('visibilitychange');check(!copy().includes('784'),'stale retained on hide');
  denied=true;t.dom.hidden=false;t.dom.fire('visibilitychange');await flush();
  check(copy().includes('Нет подтверждённого')&&!copy().includes('784'),'access failure');
  denied=false;t.win.fire('pageshow');await flush();check(copy().includes('784'),'restore');
  t.press('practice');same(t.api.save(),initial,'return altered decisions');
  t.get('journal').click();t.press('observation');check(copy().includes('784'),'journal link');
  t.press('practice');for (const token of clean) t.act(token);
  check(t.api.view().ending==='complete'&&t.api.view().clock==='23:05','training broken');
  check(!JSON.stringify([...t.store]).includes('PRIVATE'),'persistent leak');
  const n=calls;t.api.destroy();t.win.fire('pageshow');await flush();check(n===calls,'late fetch');
}
async function main(){
  await templeViewTest();
  rulesTest();await graphTest();await uiTest();
  console.log('Not certified by this test: browser rendering, human listening, mobile or hardware output.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
