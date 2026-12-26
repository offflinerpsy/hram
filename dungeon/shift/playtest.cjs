'use strict';
// Node 22+, no network, staging, credentials or installed packages for the core suite.
// node dungeon/shift/playtest.cjs [local/bundle.html] [--browser]
// The optional browser suite requires an existing Playwright + Chromium installation.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const file = process.argv.slice(2).find(x => x !== '--browser') || path.join(__dirname, 'index.html');
const html = fs.readFileSync(file, 'utf8');
function must(pass, what) {
  if (!pass) throw new Error(what);
}
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function loadGame(html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  must(scripts.length && scripts.every(s => !/\bsrc\s*=/i.test(s[1])), 'expected an offline, inline bundle');
  const source = scripts.map(s => s[2]).join('\n;\n');
  // Execute only reviewed project builds, never untrusted downloads. No DOM, Node or cloud APIs are injected.
  return vm.runInNewContext(source + '\n;({createTempleShift,createShiftWorld,startLivingShift})',
    Object.create(null), { filename: 'shift.inline.js', timeout: 2500 });
}
const game = loadGame(html);
const stations = ['guard','chief','trainer','cell','quarantine','archive','altar','exit'];
const dist = (a,b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const tile = p => p.x + ',' + p.y;
const moves = [[1,0],[0,1],[-1,0],[0,-1]];
const rect = {left:13.5, top:47, width:353, height:211.8};
const screen = p => [rect.left + rect.width*(p.x+0.5)/30, rect.top + rect.height*(p.y+0.5)/18];

// Input and collisions only. A context double is NOT a visual inspection.
function mapDriver(engine) {
  let at = 0, calls = [];
  const noop = () => {};
  const paint = new Proxy({fillRect:noop,drawImage:noop,measureText:t => ({width:t.length*6})}, {get:(obj,k)=>obj[k] ?? noop});
  const canvas = {width:480,height:288,getBoundingClientRect:()=>rect,getContext:()=>paint};
  canvas.ownerDocument={createElement:()=>({getContext:()=>paint})};
  paint.canvas = canvas;
  let view = engine.view();
  const w = game.createShiftWorld(canvas,{ state:()=>view, near:noop, interact:id=>calls.push(id) });
  const position = () => w.position();
  const refresh = () => { view = engine.view(); w.draw(at += 17); };
  const frame = () => w.draw(at += 80);
  refresh();
  function visit(id, touch=false) {
    const minute = engine.view().minute, before = engine.save(), target = w.stations()[id];
    let previous = position(), travel = 0;
    calls = [];
    must(touch ? w.tap(...screen(target)) : w.walkTo(id), 'route not accepted: ' + id);
    for (let i=0; i<200; i++) {
      const here = position();
      must(dist(previous, here)<=1, 'jumped instead of walking to ' + id);
      travel += dist(previous,here); previous = here;
      if (calls.length) break;
      frame();
    }
    must(same(calls,[id]) && position().near===id && dist(position(),target)===1,
      'interaction not adjacent to ' + id + ': ' + JSON.stringify({target,position:position(),calls}));
    frame();
    must(same(calls,[id]),'interaction repeated: '+id);
    must(minute===engine.view().minute && same(before,engine.save()),'travel spent a turn: '+id);
    return travel;
  }
  return { w, position, visit, refresh, frame, calls:()=>calls.slice() };
}

function shellChecks(markup) {
  const ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  must(new Set(ids).size===ids.length,'duplicate shell id');
  for(const m of markup.matchAll(/(?:aria-labelledby|aria-describedby)="([^"]+)"/g))
    must(m[1].split(/\s+/).every(k=>ids.includes(k)),'missing label reference: '+m[1]);
  for(const m of markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g))
    must(/\baria-label="[^"]+"/.test(m[0]) || m[1].replace(/<[^>]*>/g,'').trim(),'unnamed button');
  for(const m of markup.matchAll(/<use\b[^>]*\bhref="#([^"]+)"/g)) must(ids.includes(m[1]),'missing symbol: '+m[1]);
  must(/<canvas\b[^>]*\btabindex="0"/.test(markup) && /<dialog\b[^>]*\baria-labelledby=/.test(markup),
    'map not keyboard focusable or dialogue unnamed');
}

function geometryChecks() {
  const engine = game.createTempleShift(), m = mapDriver(engine), {w,position} = m;
  const start = position(), marks = w.stations();
  must(start.near==='guard','initial prompt is not the guard');
  for (const id of stations) must(marks[id] && engine.view().stations[id], 'missing station: '+id);
  for (const [x,y] of [[1,1],[0,0],[0,2],[0.5,0],[NaN,1],[1,0]]) {
    must(!w.step(x,y) && tile(position())===tile(start), 'invalid motion or walked through guard');
  }
  must(!w.tap(-100,-100) && !w.tap(Infinity,100) && !m.calls().length, 'outside tap issued interaction');
  for (const p of [{x:-1,y:8},{x:0,y:9},marks.guard,{x:1.2,y:7}]) {
    must(!w.restore(p) && tile(position())===tile(start), 'invalid restore changed position');
  }
  const floor = new Set(), queue = [start], seen = new Set([tile(start)]);
  const approaches = new Set(), blocked = new Set();
  for (let y=0;y<18;y++) for (let x=0;x<30;x++) {
    if (w.restore({x,y})) floor.add(x+','+y);
  }
  for (const p of queue) {
    must(w.restore(p), 'legal tile cannot restore');
    if (position().near) approaches.add(position().near);
    for (const [dx,dy] of moves) {
      w.restore(p);
      const dest = (p.x+dx)+','+(p.y+dy);
      const moved = w.step(dx,dy);
      must(!!moved===floor.has(dest) && tile(position())===(moved?dest:tile(p)), 'inconsistent wall: '+dest);
      if (!moved) blocked.add(dest);
      else if (!seen.has(dest)) { seen.add(dest); queue.push(position()); }
    }
  }
  must(floor.size===seen.size && stations.every(s=>approaches.has(s)), 'disconnected floor or inaccessible NPC');
  must(m.calls().length===0 && engine.save().length===0, 'a walk issued a decision');
  w.reset(); m.refresh();
  must(w.walkTo('archive'), 'no route to archive');
  w.stop(); const stopped = tile(position());
  for (let i=0;i<8;i++) m.frame();
  must(stopped===tile(position()) && !m.calls().length, 'stopped route kept walking');
  let longest = 0, detour = false;
  for (const id of stations) {
    const direct = dist(position(),marks[id])-1;
    const length = m.visit(id,true);
    longest = Math.max(longest,length);
    detour ||= length>direct;
  }
  must(detour, 'all destinations effectively on one unobstructed floor');
  console.log('Map: connected floor',seen.size,'blocked neighbors',blocked.size,'longest tested tap path',longest);
}

const clean = [
  'guard/report','cell/hear:aster','archive/ledger','altar/echo','chief/clear:aster',
  'cell/hear:beryl','archive/trace','chief/isolate:beryl','quarantine/review',
  'trainer/fit:beryl:pause','trainer/fit:beryl:scope','guard/exam:beryl','chief/release:beryl',
  'cell/hear:cinder','archive/copies','chief/supervise:cinder','trainer/fit:cinder:proof',
  'trainer/fit:cinder:count','guard/exam:cinder','chief/release:cinder','altar/recite','exit/finish'
];
const getCase = (v,id) => v.cases.find(b=>b.id===id);
const available = (v,station,action) => v.stations[station].actions.find(a=>a.id===action);
function denied(e,s,a,approve=true) {
  const before = JSON.stringify([e.save(),e.view()]);
  const result = e.act(s,a,{approve});
  must(result && result.ok===false && JSON.stringify([e.save(),e.view()])===before,
    'invalid order changed play: '+JSON.stringify([s,a,approve]));
}

function play(trace) {
  const e = game.createTempleShift('ru'), m = mapDriver(e), snapshots = [e.view()];
  for (const item of trace) {
    const [s,a] = item.split('/'), old=e.view(), info=available(old,s,a);
    must(info,'not offered: '+item+' at '+old.clock+' '+old.goal);
    m.visit(s);
    denied(e,s==='exit'?'cell':'exit',a);
    if (info.confirm) for (const value of [false,1,'true',{},[]]) denied(e,s,a,value);
    must(e.act(s,a,{approve:true}).ok,'valid action denied: '+item);
    m.refresh();
    const v=e.view(), saved=e.save();
    must(v.minute>=old.minute && saved.length===snapshots.length,'lost order or clock moved backwards: '+item);
    must(same(v,game.createTempleShift('ru',saved).view()),'save/replay differs after '+item);
    for (const b of v.cases) {
      if (!['released','singing'].includes(b.stage)) denied(e,'altar','recite:'+b.id);
      if (['review','isolated','restricted','training','supervised'].includes(b.stage))
        denied(e,'chief','release:'+b.id);
    }
    snapshots.push(v);
  }
  return {e, snapshots, last:e.view()};
}

function gateChecks(before,locked,reviewed) {
  let state=before;
  const driver={view:()=>state,save:()=>[]};
  const m=mapDriver(driver), w=m.w;
  must(before.doors.quarantine && w.restore({x:24,y:6}), 'shortcut unexpectedly blocked');
  m.visit('chief');
  const start=w.actors().guard;
  state={...locked,paused:true}; m.refresh();
  must(!locked.doors.quarantine && !w.restore({x:24,y:6}) && !w.restore({x:25,y:6}), 'closed gate passable');
  must(dist(start,w.actors().guard)===0, 'dialog teleported escort instead of pausing');
  state=locked; m.refresh();
  const guardPost=w.stations().quarantine;
  let last=start, intermediate=false;
  for(let i=0; i<90; i++) {
    m.frame(); const now=w.actors().guard;
    must(dist(last,now)<=1,'NPC teleported across corridor');
    intermediate ||= dist(now,start)>0 && dist(now,guardPost)>2;
    last = now;
    if(dist(now,guardPost)<=2 && !now.moving)break;
  }
  must(intermediate && dist(last,guardPost)<=2, 'escort not visible on the way to isolation');
  m.visit('cell'); m.visit('quarantine');
  state=reviewed; m.refresh();
  must(reviewed.doors.quarantine && w.restore({x:24,y:6}) && w.restore({x:25,y:6}), 'review did not reopen shortcut');
  must(w.actors().chief.station===reviewed.npcs.chief,'chief ignored bell after review');
  // Restore takes place before the first draw, not after. Check the current snapshot.
  const cold=game.createShiftWorld({getContext:()=>({})},{state:()=>locked});
  must(!cold.restore({x:25,y:6}), 'cold restore placed player in sealed passage');
}

function patrolChecks() {
  const m=mapDriver(game.createTempleShift()), w=m.w;
  const home=w.actors().guard;
  for(let i=0;i<90;i++){
    m.frame();
    const g=w.actors().guard;
    if (dist(home,g)>=1 && !g.moving) break;
  }
  const patrol=w.actors().guard;
  must(dist(home,patrol)>0 && w.tap(...screen(patrol)),'patrol never left or did not accept intercept');
  for(let i=0;i<120&&!m.calls().length;i++)m.frame();
  must(same(m.calls(),['guard']) && dist(m.position(),w.actors().guard)===1 && !m.position().viaBell,
    'contact opened remotely or did not intercept guard');
  w.leave();
  for(let i=0;i<90;i++){
    m.frame();
    if(dist(w.actors().guard,m.position())>1)break;
  }
  must(dist(w.actors().guard,m.position())>1 && !w.use(),'conversation stayed available after guard moved');
}

function storyChecks() {
  const empty = game.createTempleShift('ru');
  for(const bad of [null,0,true,{},['guard'],'constructor','toString','__proto__']) {
    denied(empty,bad,'report');
    denied(empty,'guard',bad);
  }
  denied(empty,'altar','recite');
  denied(empty,'exit','finish');
  const branch=play(clean);
  function after(item) {
    const i=clean.indexOf(item);
    must(i>=0,'unknown checkpoint: '+item);
    return branch.snapshots[i+1];
  }
  gateChecks(after('archive/trace'),after('chief/isolate:beryl'),after('quarantine/review'));
  const conflict=play(clean.slice(0,3));
  denied(conflict.e,'chief','clear:aster');
  denied(conflict.e,'chief','isolate:aster');
  denied(conflict.e,'guard','report');
  const innocent=getCase(after('chief/clear:aster'),'aster');
  must(innocent.stage==='released' && innocent.version===getCase(empty.view(),'aster').version,
    'exoneration changed a correctly working script');
  const isolation=after('chief/isolate:beryl');
  must(isolation.npcs.guard==='quarantine' && after('quarantine/review').npcs.guard!=='quarantine',
    'guard never changed post or returned from review');
  for(const id of ['beryl','cinder']){
    const checked=getCase(after('guard/exam:'+id),id);
    must(checked.stage==='cleared' && checked.control.length && checked.control.every(c=>c.ok) &&
      checked.passed>checked.baseline && checked.passed===checked.total,
    'not enough independent passing evidence: '+id);
    const training = new Set(checked.evidence.map(x=>x.input));
    // Independent truth table for every combination of the four learned input flags.
    for (let mask=0; mask<16; mask++) {
      const flags=[0,1,2,3].map(bit=>(mask>>bit)&1);
      for(const [i,k] of ['pause','scope','proof','count'].entries()) {
        const vector=[1,...flags], w=checked.weights[k];
        must(w.length===5 && (w.reduce((sum,n,index)=>sum+n*vector[index],0)>0)===Boolean(flags[i]),
          'unexpected fitted gate: '+id+'/'+k+' mask '+mask);
      }
    }
    must(checked.control.length===8 && checked.control.every(c=>!training.has(c.input) && c.actual===c.expected)
      && checked.controlPassed>checked.controlBaseline && !same(checked.weights,
        getCase(after(id==='beryl'?'archive/trace':'archive/copies'),id).weights),
      'held-out tasks reused practice inputs or weights stayed unchanged: '+id);
  }
  must(branch.last.ended && branch.last.ending==='complete' && branch.last.clock==='23:05' && branch.last.debrief,'missing complete outcome');
  const verses=branch.last.cases.map(b=>b.prayer);
  must(branch.last.choir.performed && branch.last.choir.ready===3 && verses.length===3 &&
    new Set(verses).size===3 && branch.last.cases.every(b=>b.stage==='singing' && b.verified && b.prayer.trim()) &&
    branch.last.choir.text===verses.join(' ') && branch.last.debrief.includes(branch.last.choir.text) &&
    branch.last.choir.text.includes('Алексей'),'missing final service');
  denied(branch.e,'exit','finish'); denied(branch.e,'altar','recite');
  const early=play(['guard/report','exit/finish']).last;
  must(early.ended && early.ending==='handover' && early.clock==='21:05' && !early.choir.performed && early.debrief!==branch.last.debrief,
    'premature handover identical to full shift');
  const failTrace=[...clean.slice(0,clean.indexOf('trainer/fit:beryl:scope')),'guard/exam:beryl'];
  const fail=play(failTrace), failed=getCase(fail.last,'beryl');
  must(failed.control.some(c=>!c.ok && Object.hasOwn(c,'actual') && Object.hasOwn(c,'expected')),
    'missing counterexample after wrong answer');
  denied(fail.e,'chief','release:beryl');
  const recovered=play([...failTrace,'trainer/fit:beryl:scope','guard/exam:beryl','chief/release:beryl']).last;
  must(getCase(recovered,'beryl').stage==='released','failed examination is a soft lock');
  const delayed=game.createTempleShift();
  must(delayed.act('guard','report').ok,'report');
  for (let t=0; t<45 && delayed.view().minute<45; t++) {
    must(delayed.act('guard','wait').ok,'cannot wait until incident');
  }
  must(delayed.view().alarm==='critical' && delayed.view().events.strike,'missed incident');
  denied(delayed,'chief','release:beryl');
  denied(delayed,'archive','reset');
  must(delayed.act('cell','hear:beryl').ok && delayed.act('archive','trace').ok,'cannot investigate alarm');
  must(delayed.act('archive','reset',{approve:true}).ok,'incident unrecoverable');
  const source=branch.e.save();
  const changed=JSON.parse(JSON.stringify(source));
  changed[1].action='release:beryl';
  let invalid;
  try { invalid=game.createTempleShift('ru',changed); } catch { /* rejected whole fabricated replay */ }
  must(!invalid || !(invalid.view().ending==='complete' || invalid.save().length===source.length),
    'forged order replay accepted');
  console.log('Story:',branch.last.ending,branch.last.clock,'vs',early.ending,early.clock,'; failed Beryl exam recovered');
}

function branchChecks() {
  const delegated=play([
    'guard/report','cell/hear:aster','guard/fetch:ledger','altar/echo','cell/hear:beryl','chief/clear:aster'
  ]);
  const sent=delegated.snapshots[3], returned=delegated.snapshots[5];
  must(sent.npcs.guard==='archive' && sent.patrol.busy && !available(sent,'archive','ledger') &&
    !sent.cases[0].source && returned.cases[0].source && !returned.patrol.busy,
    'guard errand not a real alternative to fetching both clues');
  const partial=play([...clean.slice(0,5),'exit/finish']).last;
  must(partial.ending==='partial' && partial.clock==='21:25' && partial.choir.ready===1 && !partial.choir.performed,'partial outcome');
  const late=play(['guard/report','chief/hold:aster','chief/appeal:aster',...clean.slice(1,-2),
    'archive/reset','archive/reconcile','altar/recite','exit/finish']);
  must(late.last.ending==='late' && late.last.clock==='23:25' && late.last.choir.performed && late.last.events.restored && late.last.events.strike &&
    late.last.events.duplicate && late.last.events.reconciled && late.last.events.reset,
    'appeal/incident history absent from late ending');
  const quick=play(['guard/report','cell/hear:beryl','archive/trace','chief/isolate:beryl','quarantine/review']);
  must(quick.last.npcs.chief==='quarantine','no early review transfer');
  const muted=play(['guard/report','cell/hear:beryl','archive/trace','chief/restrict:beryl',
    'trainer/fit:beryl:silence','guard/exam:beryl','trainer/undo:beryl']);
  const bad=getCase(muted.snapshots[6],'beryl'), undone=getCase(muted.last,'beryl');
  must(bad.control.length && !bad.control.some(x=>x.ok) && undone.version>bad.version &&
    !undone.control.length && same(undone.weights,getCase(muted.snapshots[4],'beryl').weights),
    'muting passed, or undo did not invalidate the old test and restore weights');
  denied(muted.e,'chief','release:beryl');
  const midnight=game.createTempleShift();
  midnight.act('guard','report');
  for (let i=0;i<35;i++) must(midnight.act('guard','wait').ok,'wait blocked before deadline');
  const last=midnight.view();
  must(last.ended && last.reason==='timeout' && last.minute===180 && !last.choir.performed,
    'midnight failed to hand over unresolved cases');
  console.log('Other endings:',partial.ending,partial.clock,late.last.ending,late.last.clock,'; midnight automatic');
}

// Reproducible mixed legal paths, including late decisions and recovery.
// Never use labels to select an action. A locale change must preserve all orders.
function propertyChecks() {
  const seed=48271, trials=128;
  let rng=seed, steps=0, rejected=0;
  const random=()=>((rng=Math.imul(1664525,rng)+1013904223>>>0)/4294967296);
  const outcomes={complete:0,late:0,partial:0,handover:0};
  for (let i=0;i<trials;i++) {
    const engine=game.createTempleShift();
    let v=engine.view();
    while (!v.ended) {
      const at='trial '+i+' '+v.clock;
      const suggested=available(v,v.nextStation,v.nextAction);
      must(suggested,'unavailable next action at '+at);
      const choices=Object.values(v.stations).flatMap(room=>room.actions
        .filter(a=>a.id!=='finish' || v.minute>=175)
        .map(a=>[room.id,a]));
      const [id,action]=!choices.length || random()<(i%5)/4 ?
        [v.nextStation,suggested] : choices[Math.floor(random()*choices.length)];
      if (action.confirm) {
        must(!engine.act(id,action.id,{approve:'true'}).ok,'non-boolean confirmation at '+at);
        rejected++;
      }
      must(engine.act(id,action.id,{approve:true}).ok,'legal action refused at '+at);
      const next=engine.view();
      steps++;
      must(next.minute===v.minute+action.cost && next.minute<=180 &&
        (next.ended || next.minute>v.minute),'bad clock at '+at);
      const isolated=getCase(next,'beryl').order==='isolated';
      must(next.doors.quarantine===!isolated && (!isolated ||
        next.patrol.busy && next.patrol.station==='quarantine'),'guard or door at '+at);
      must(!next.patrol.busy || !next.stations.guard.actions.some(a=>/^(exam|fetch):/.test(a.id)),
        'guard double-booked at '+at);
      must(next.cases.every(b=>!['released','singing'].includes(b.stage) ||
        (b.verified && b.proven && b.controlPassed===8 && b.passed===8)), 'unverified release at '+at);
      must(next.minute<90 || next.events.meal,'missing meal at '+at);
      v=next;
    }
    must(Object.hasOwn(outcomes,v.ending) && !v.patrol.busy &&
      v.cases.every(b=>!b.order && b.access==='closed'),'unfinished handover trial '+i);
    outcomes[v.ending]++;
    const history=engine.save(), en=game.createTempleShift('en',history);
    must(en.view().ending===v.ending && en.view().minute===v.minute && same(en.save(),history) &&
      same(en.setLocale('ru'),v),'save/locale replay trial '+i);
  }
  must(Object.values(outcomes).every(n=>n>0),'mixed paths missed an ending');
  console.log('Seed',seed,trials,'replays',steps,'steps',rejected,'rejected confirmations',outcomes);
}

// Optional, fail-fast real-browser checks. No HTTP server, live pages, or model calls.
async function browserChecks() {
  let chromium;
  try { chromium = require('playwright').chromium; } catch { chromium = require('playwright-core').chromium; }
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || undefined});
  const home='https://shift.invalid/dungeon/shift/index.html', key='hram.warden.shift.v1';
  try {
    for (const [width,height] of [[1366,768],[1440,900],[390,844],[320,568]]) {
      const phone=width<500, errors=[];
      const ctx=await browser.newContext({viewport:{width,height},hasTouch:phone,isMobile:phone,
        reducedMotion:phone?'reduce':'no-preference',serviceWorkers:'block'});
      await ctx.route('**/*', r=>{
        if (r.request().url()===home && r.request().resourceType()==='document' && r.request().method()==='GET')
          return r.fulfill({contentType:'text/html; charset=utf-8',body:html,headers:{
            'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"}});
        if(r.request().url()==='https://shift.invalid/favicon.ico') return r.fulfill({status:204});
        errors.push('unexpected request: '+r.request().resourceType()); return r.abort();
      });
      const p=await ctx.newPage();
      p.setDefaultTimeout(9500);
      p.on('pageerror',e=>errors.push(e.message));
      p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
      p.on('dialog',d=>{errors.push('native prompt');d.dismiss().catch(()=>{})});
      const el = s=>p.locator(s), map=el('#walk'), dialog=el('#talk[open]');
      // Distinct player intents, not a synthetic double-tap on a newly replaced button.
      let lastHit = 0;
      const hit = async loc=>{
        const cooldown=340-(Date.now()-lastHit);
        if (cooldown>0) await p.waitForTimeout(cooldown);
        if(phone) await loc.tap(); else await loc.click();
        lastHit = Date.now();
      };
      const raw = ()=>p.evaluate(k=>localStorage.getItem(k),key);
      const history = async()=>JSON.parse((await raw()) || '{}').history ?? [];
      const capture = async name=>{
        if(process.env.SHIFT_SHOTS)await p.screenshot({path:path.join(process.env.SHIFT_SHOTS,width+'-'+name+'.png'),fullPage:true});
      };
      const close = async()=>{
        if(await dialog.isVisible()) phone ? await hit(el('#close')) : await p.keyboard.press('Escape');
        await dialog.waitFor({state:'hidden'});
      };
      const check = async()=>{
        const overflow=await p.evaluate(()=>{
          const page=document.documentElement, dlg=document.querySelector('#talk[open]');
          return [page.scrollWidth-page.clientWidth, dlg?dlg.scrollWidth-dlg.clientWidth:0];
        });
        must(overflow.every(x=>x<=1),'horizontal clipping: '+JSON.stringify(overflow));
        if(await dialog.isVisible()) must(await dialog.evaluate(d=>d.contains(document.activeElement)), 'dialog lost focus');
      };
      const enter = async(cold=false) => {
        const intro=el('#talk[open][data-panel="intro"]');
        await map.waitFor();
        await intro.waitFor();
        const sound=el('#choices [data-action="start-sound"]'),quiet=el('#choices [data-action="start-quiet"]');
        must(await sound.isVisible()&&await quiet.isVisible(),'missing equal audio/silent entrances');
        const before=await el('#clock').textContent();
        await check();
        if(cold)await capture('intro');
        const listen=cold && !phone;
        await hit(listen ? sound : quiet);
        await intro.waitFor({state:'hidden'});
        await el('#sound[aria-pressed="'+listen+'"]').waitFor();
        must(await el('#clock').textContent()===before,'entering spent a turn');
      };
      try {
        await p.goto(home);
        await enter(true);
        const metrics = await map.evaluate(c=>{
          const box=c.getBoundingClientRect();
          return {width:box.width,height:box.height,left:box.left,right:box.right,
            colors:new Set(new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer)).size};
        });
        must(metrics.width>=235 && metrics.height>120 && metrics.colors>12 && metrics.left>=-1 && metrics.right<=width+1,
          'unexpected canvas: '+JSON.stringify(metrics));
        await check(); await capture('start');
        const time = await el('#clock').textContent();
        if(phone){
          await hit(el('[data-step="left"]'));
          must(await map.getAttribute('data-x')==='14','d-pad failed');
          await map.scrollIntoViewIfNeeded(); const box=await map.boundingBox();
          await p.touchscreen.tap(box.x+box.width*16.5/30,box.y+box.height*9.5/18);
        } else {
          await map.focus();
          await p.keyboard.press('ArrowRight');
          must(await map.getAttribute('data-x')==='15','stepped through guard');
          await p.keyboard.press('e');
        }
        await dialog.waitFor(); await check();
        if(!phone) {
          await hit(el('#dialogSound'));
          await el('#sound[aria-pressed="false"]').waitFor();
          must(await dialog.isVisible(),'dialog mute dismissed an order');
        }
        await close();
        must(time===await el('#clock').textContent() && !(await history()).length,'walk spent turn');
        if(!phone)must(await map.evaluate(c=>c===document.activeElement),'keyboard focus not restored');
        await hit(el('#routes'));
        await hit(el('#choices [data-route="archive"]'));
        await el('#walk[data-moving="true"]').waitFor();
        must(await el('#use').isDisabled(),'departed post still usable');
        await p.keyboard.press('e');
        must(!await dialog.isVisible(),'triggered stale post en route');
        await hit(el('#routes'));
        await el('#talk[open][data-panel="routes"]').waitFor();
        await close();
        await el('#talk[open][data-scene="archive"]').waitFor();
        must(await map.getAttribute('data-near')==='archive' && !(await history()).length,'route did not resume');
        await close();

        const replay=game.createTempleShift('ru');
        const trace=width===320?['guard/report','exit/finish']:clean;
        for (const [i,item] of trace.entries()) {
          const [s,a]=item.split('/'), rule=available(replay.view(),s,a);
          if(await map.getAttribute('data-near')===s) await hit(el('#use'));
          else {
            await hit(el('#routes'));
            await hit(el('#choices [data-route="'+s+'"]'));
          }
          const button=el('#choices [data-station="'+s+'"][data-action="'+a+'"]');
          await button.waitFor();
          must(await map.getAttribute('data-near')===s,'remote action offered: '+item);
          await check();
          await hit(button);
          if(rule.confirm) {
            const yes=el('#choices [data-confirm="'+a+'"]');
            await yes.waitFor();
            must((await history()).length===i,'pre-confirm action: '+item);
            await hit(el('#choices [data-action="cancel"]'));
            must((await history()).length===i,'cancel committed: '+item);
            await hit(button); await hit(yes);
          }
          must(replay.act(s,a,{approve:true}).ok && same(await history(),replay.save()), 'UI diverged: '+item);
          await check();
          if(['chief/isolate:beryl','guard/exam:cinder','altar/recite','exit/finish'].includes(item)) await capture('step-'+i);
          if(item==='chief/isolate:beryl'){
            await p.reload(); await enter();
            must(same(await history(),replay.save()) && await map.getAttribute('data-near')===s,'lost shift on reload');
          } else if(i<trace.length-1) await close();
        }
        const prior=await raw();
        await hit(el('#choices [data-action="replay"]'));
        await el('#walk[data-replay="true"]').waitFor();
        await p.keyboard.press('Escape');
        await dialog.waitFor();
        must(await raw()===prior,'replay rewrote history');
        await hit(el('#choices [data-action="restart"]'));
        await hit(el('#choices [data-action="cancel"]'));
        must(await raw()===prior,'reset cancel lost decisions');
        await p.evaluate(k=>localStorage.setItem(k,'broken-save'),key);
        await p.reload(); await enter(); await el('#save[data-error="1"]').waitFor();
        await hit(el('#use')); await hit(el('#choices [data-action="report"]')); await close();
        must(await raw()==='broken-save','corrupted history silently replaced');
        await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('unavailable')}}));
        await p.reload(); await enter(); await el('#save[data-error="1"]').waitFor();
        await hit(el('#use')); await hit(el('#choices [data-action="report"]'));
        must(await el('#clock').textContent()!==time,'cannot play without storage');
        must(!errors.length,errors.join('; '));
        console.log('Browser:',width,height,trace.length,'verified actions');
      } catch (e) {
        await capture('failure').catch(()=>{});
        throw new Error(width+'px: '+e.message+' '+errors.join('; '),{cause:e});
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); }
}

shellChecks(html);
geometryChecks();
patrolChecks();
storyChecks();
branchChecks();
propertyChecks();
if (process.argv.includes('--browser')) browserChecks().catch(e=>{console.error(e);process.exitCode=1});
else console.log('No browser requested. DOM, focus, drawing quality and touch layout not certified.');
