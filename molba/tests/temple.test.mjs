import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {publicSnapshot, nextResonance, timeSlot} from '../panel/telemetry.mjs';

const fixture = {
  workers: 108, total_events: 400, total_cycles: 2400, events_60s: 15, money_60s: 11,
  focus: {windfall: 3, money_surprise: 4, business_offer: 1, reserve: 2, debt_relief: 1, extra: 12},
  running: true, updated_at: 1000, growth: 'growing', money_weight: 75, learned: 0,
  learned_uses: 0, ceiling: 1080, growth_steps: 1, interval: 120, corpus_size: 96,
  people: {private: true}, journal: ['private'], amount: 10000,
};

test('telemetry discloses only numerical counters and known topics', () => {
  const live = publicSnapshot(fixture,1001000);
  assert.equal(live.status,'live');
  assert.equal(live.money_60s,11);
  assert.equal('people' in live || 'journal' in live || 'amount' in live || 'extra' in live.focus,false);
  assert.equal(publicSnapshot(fixture,1020000).workers,null);
  assert.equal(publicSnapshot({...fixture,running:false},1000000).status,'stopped');
  assert.equal(publicSnapshot({...fixture,money_60s:20},1000000).status,'unavailable');
  assert.equal(publicSnapshot({},1000000).status,'unavailable');
  const richer = {...fixture, running_now:15, resting_now:93, load_pct:55, free_mib:3050, lag_ms:248};
  const snapshot = publicSnapshot(richer,1001000);
  assert.equal(snapshot.running_now+snapshot.resting_now,108);
  for(const k of ['load_pct','free_mib','lag_ms']) assert(!Object.hasOwn(snapshot,k));
  assert(!Object.hasOwn(publicSnapshot({...richer,resting_now:211},1001000),'running_now'));
  assert(!Object.hasOwn(publicSnapshot(richer,1034000),'running_now'));
  assert.equal(timeSlot(nextResonance(61034)),timeSlot(61034)+1);
});

const stage = process.env.MOLBA_TEST_TEMPLE;
test('staged service: real SSE, single counter, gated learning, migration, no commands', {
  skip: !stage, timeout: 18000
}, async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'molba-qa-'));
  const dir = path.join(temp,'electronic-church');
  const state = path.join(temp,'molba','state');
  fs.mkdirSync(state,{recursive:true});
  const collection=path.join(temp,'molba','src','molba');
  fs.mkdirSync(collection,{recursive:true});
  fs.copyFileSync(new URL('../src/molba/gratitude.json',import.meta.url),path.join(collection,'gratitude.json'));
  fs.mkdirSync(path.join(dir,'public'),{recursive:true});
  fs.mkdirSync(path.join(dir,'state'),{recursive:true});
  for (const name of ['server.mjs','pulse.mjs','telemetry.mjs','learning.mjs','city.mjs','conductor.mjs']) fs.copyFileSync(path.join(stage,name),path.join(dir,name));
  // Optional personal module of a newer stage; older stages do not have it.
  for (const name of ['personal.mjs','personal-practices.json','p4.mjs']) if (fs.existsSync(path.join(stage,name))) fs.copyFileSync(path.join(stage,name),path.join(dir,name));
  fs.writeFileSync(path.join(dir,'public','index.html'),'<title>Test</title>');
  fs.writeFileSync(path.join(state,'swarm.json'),JSON.stringify({...fixture,updated_at:Date.now()/1e3}));
  let modelDown = false;
  const generated = [];
  const model = http.createServer(async (req,res) => {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    generated.push(JSON.parse(Buffer.concat(chunks).toString()));
    if (modelDown) res.statusCode = 503;
    res.end(JSON.stringify({response:'Пусть в моих ладонях легко остаётся достаток, как золото в лучах утренней зари.'}));
  });
  model.listen(0,'127.0.0.1');
  await once(model,'listening');
  const slot=http.createServer().listen(0,'127.0.0.1');
  await once(slot,'listening');
  const port=slot.address().port;
  await new Promise(done=>slot.close(done));
  const url='http://127.0.0.1:'+port;
  const config=JSON.parse(fs.readFileSync(path.join(stage,'liturgy.json')));
  const total=config.rites.reduce((s,r)=>s+(r.weight??1),0);
  const financial=config.rites.filter(r=>r.origin==='molba-v1');
  assert.equal(financial.reduce((s,r)=>s+r.weight,0)/total,.75);
  config.rites=financial.filter(r=>r.topic==='windfall');
  config.oracle.mode='continuous'; // local stub exercises inference, independent of host pressure
  config.oracle.url='http://127.0.0.1:'+model.address().port;
  config.resonance={tickSec:.28,waveSize:4};
  fs.writeFileSync(path.join(dir,'liturgy.json'),JSON.stringify(config));
  fs.writeFileSync(path.join(dir,'state','state.json'),JSON.stringify({totalRites:1000,edicts:3,startedAt:500}));
  let child; let stderr='';
  async function stop() {
    if (child && child.exitCode===null && child.signalCode===null) {
      const done=once(child,'exit');
      child.kill('SIGTERM');
      await done;
    }
  }
  t.after(async()=>{await stop(); model.closeAllConnections();model.close();fs.rmSync(temp,{recursive:true,force:true});});
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{cwd:dir,env:{CHURCH_HOST:'127.0.0.1',CHURCH_PORT:String(port)}});
    child.stderr.on('data',chunk=>{stderr+=chunk});
    for(let i=0;i<80;i++){
      if(child.exitCode!==null) throw Error(stderr);
      try{return await (await fetch(url+'/api/state')).json()} catch { await delay(45); }
    }
    throw Error('start timeout: '+stderr);
  }
  const legacy={type:'system',text:'Сохранённая запись',ts:501};
  fs.writeFileSync(path.join(dir,'state','last-feed.json'),JSON.stringify({startedAt:500,totalRites:1000,feed:[legacy],tick:31}));
  const base=await start();
  assert.equal(base.totalRites,1000);
  assert.deepEqual(base.feed[0],legacy);
  assert.equal(base.tick,31);
  assert.equal(base.clans.length,10);
  assert.equal(base.city.next.ids.length,4);
  assert.equal(new Set(base.clans.flatMap(c=>c.shamans.map(p=>p.id))).size,100);
  assert.equal((await fetch(url+'/api/participant?id=not-a-person')).status,404);
  assert.equal((await fetch(url+'/api/swarm',{method:'POST'})).status,405);
  assert.equal((await fetch(url+'/state/state.json')).status,404);
  const signal=AbortSignal.timeout(5000);
  const stream=await fetch(url+'/api/stream',{signal});
  const reader=stream.body.getReader();
  const decoder=new TextDecoder();
  let all='';
  while(!all.match(/id: [^\n]+\ndata: [^\n]+\n\n/)) all+=decoder.decode((await reader.read()).value);
  await reader.cancel();
  const event=JSON.parse(all.match(/id: [^\n]+\ndata: ([^\n]+)/)[1]);
  assert.equal(event.type,'rite');
  assert(all.includes('event: city'));
  assert(base.city.next.ids.includes(event.actor));
  const key=url+'/api/participant?id='+encodeURIComponent(event.actor);
  const p=(await (await fetch(key)).json()).person;
  assert.equal(p.name,event.shaman);
  assert.equal(p.recent[0].text,event.text);
  assert.equal(p.count,1);
  assert.equal(event.counters.totalRites,1001);
  await delay(1350);
  const swarm=await (await fetch(url+'/api/swarm')).json();
  assert.equal(swarm.status,'live');
  assert(swarm.choir.attempts>=3);
  assert(generated.length>=3);
  for(const query of generated.filter(item=>item.prompt.includes('лёгкий заработок'))){
    assert.equal(query.options.temperature,0.72);
    assert.equal(query.options.num_predict,140);
    assert.equal(query.model,'gemma4:e4b-it-qat');
    assert.equal(query.think,false);
  }
  assert(generated.some(item=>item.prompt.includes('лёгкий заработок')));
  assert.equal(swarm.choir.retained,1);
  assert(swarm.choir.rejected>0);
  const chosen=JSON.parse(fs.readFileSync(path.join(state,'choir-accepted.json')));
  assert.equal(chosen.length,1);
  assert(!JSON.stringify(swarm).includes(chosen[0].text));
  const last=await (await fetch(url+'/api/state')).json();
  assert(!JSON.stringify(last).includes(chosen[0].text));
  assert.equal(last.totalRites,1000+last.feed.filter(e=>e.type==='rite').length);
  await stop();
  const disk=JSON.parse(fs.readFileSync(path.join(dir,'state','state.json')));
  const journal=fs.readFileSync(path.join(dir,'state','chronicle.log'),'utf8');
  assert.equal(journal.split('[rite]').length-1,disk.totalRites-1000);
  assert(!journal.includes(chosen[0].text));
  assert.equal(Object.values(disk.byShaman).reduce((a,b)=>a+b,0),disk.totalRites-1000);
  const previous=JSON.parse(fs.readFileSync(path.join(dir,'state','choir-model.json')));
  modelDown=true;
  const restored=await start();
  assert(restored.totalRites>=last.totalRites && restored.feed.length>=last.feed.length);
  assert.equal(restored.startedAt,500);
  const saved=(await (await fetch(key)).json()).person;
  assert.equal(saved.recent[0].ts,event.ts);
  assert.equal(saved.lastRiteAt,p.lastRiteAt);
  assert(restored.session>base.session);
  assert((await (await fetch(url+'/api/swarm')).json()).choir.attempts>=swarm.choir.attempts);
  await delay(740);
  const fallback=await (await fetch(url+'/api/swarm')).json();
  assert.equal(fallback.choir.attempts,previous.attempts);
  assert(fallback.oracle.failures>0);
  const after=await (await fetch(url+'/api/state')).json();
  assert(after.totalRites>restored.totalRites);
  assert.equal(after.feed.at(-1).source,'corpus');
  assert.equal(after.feed.at(-1).review,undefined);
  assert.equal(stderr,'');
});
