// Explicit verification only. Staging uses one select on the dedicated D1.
// The --live path reads localhost and the saved numeric plan, no cloud calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {checkDeck, configFor} from '../panel/conductor.mjs';

const live=process.argv[2]==='--live';
const stage=!live&&process.argv[2]==='--stage';
assert(live||stage,'Choose --live or --stage BUILD CONFIG');
const project=path.resolve('..','electronic-church');
const app=stage?path.resolve(process.argv[3]):project;
const config=stage?process.argv[4]:path.join(app,'state/waves.json');
const verified=configFor(config);
assert(verified,'Missing project configuration');
if(stage) assert.notEqual(app,project);
const temp=stage?fs.mkdtempSync(path.join(os.tmpdir(),'cloud-wave-')):null;
const folder=stage?path.join(temp,'electronic-church'):app;
const read=file=>JSON.parse(fs.readFileSync(path.join(folder,file),'utf8'));
const saved=()=>read('state/state.json').cloudPlan;
let port=7788,child;
async function start(){
  const sock=http.createServer().listen(0,'127.0.0.1');await once(sock,'listening');
  port=sock.address().port;
  await new Promise(resolve=>sock.close(resolve));
  child=spawn(process.execPath,['server.mjs'],{cwd:folder,env:{
    HOME:os.homedir(), CHURCH_HOST:'127.0.0.1',CHURCH_PORT:String(port)
  },stdio:'ignore'});
  await until('stage ready',()=>get('state'),5000);
}
async function stop(){
  if(!child||child.exitCode!==null||child.signalCode!==null)return;
  const exited=once(child,'exit');
  child.kill('SIGTERM');
  const [code]=await exited;
  assert.equal(code,0);
}
async function get(endpoint){
  const res=await fetch('http://127.0.0.1:'+port+'/api/'+endpoint,{signal:AbortSignal.timeout(2500)});
  assert(res.ok);
  return res.json();
}
async function until(label,check,ms=65000){
  const end=Date.now()+ms;
  while(Date.now()<end){
    try{
      const value=await check();
      if(value) return value;
    }catch(err){
      if(err.cause?.code!=='ECONNREFUSED')throw err;
    }
    await delay(220);
  }
  throw Error('Timeout: '+label);
}
try{
  if(stage){
    assert(!fs.existsSync(path.join(app,'state')));
    fs.cpSync(app,folder,{recursive:true});
    fs.mkdirSync(path.join(folder,'state'));
    fs.mkdirSync(path.join(temp,'molba','state'),{recursive:true});
    fs.copyFileSync(config,path.join(folder,'state/waves.json'));
    const lit=read('liturgy.json');
    lit.oracle.url='http://127.0.0.1:1';
    lit.oracle.mode='eco';
    lit.resonance.tickSec=6;
    fs.writeFileSync(path.join(folder,'liturgy.json'),JSON.stringify(lit));
    await start();
  }
  const session=(await get('state')).session;
  const stats=await until('cloud plan',async()=>{
    const x=await get('swarm');return x.cloud?.mode==='ready' && x;
  },16000);
  const before=stats.cloud.completed;
  const during=await until('four active participants',async()=>{
    const s=await get('state');
    return s.city.jobs.filter(p=>p.kind==='rite').length===4&&s;
  },90000);
  const ids=during.city.jobs.filter(p=>p.kind==='rite').map(p=>p.id);
  assert.equal(new Set(ids).size,4);
  const after=await until('completed wave',async()=>{
    const ss=await get('swarm');
    if(ss.cloud.completed<=before)return null;
    const state=await get('state');
    const events=state.feed.filter(e=>ids.includes(e.actor)&&e.ts>=during.now&&e.order==='d1');
    return events.length===4&&{state,ss,events};
  },35000);
  const {state,ss,events}=after;
  assert.equal(state.session,session);
  assert.equal(ss.cloud.participants,ss.cloud.completed*4);
  assert(ss.journalOK);
  assert.equal(new Set(events.map(e=>e.actor)).size,4);
  assert.equal(new Set(events.map(e=>e.rite)).size,1);
  for(const event of events){
    assert.equal(event.source,'corpus');
    const p=await get('participant?id='+encodeURIComponent(event.actor));
    assert(p.person.recent.some(e=>e.ts===event.ts&&e.order==='d1'&&e.text===event.text));
  }
  const snapshot=JSON.stringify([ss,state]);
  assert(!snapshot.includes(verified.account)&&!snapshot.includes(verified.database));
  if(stage){
    assert.equal(ss.oracle.replies+ss.oracle.failures+ss.oracle.queue,0);
    await stop();
    const data=saved();checkDeck(data.rows);
    assert.equal(data.index,ss.cloud.completed);
    const assigned=data.rows[data.index-1];
    const lit=read('liturgy.json').rites.filter(r=>r.weight>0);
    const target=lit[assigned.slot];
    assert.equal(events[0].rite,target.name);
    assert.equal(new Set(events.map(e=>e.text)).size,4);
    assert.deepEqual(events.map(e=>e.text).sort(),Array.from({length:4},(_,i)=>
      target.phrases[(assigned.first+i)%target.phrases.length]).sort());
    await start();const resumed=await get('swarm');
    assert.deepEqual(resumed.cloud,ss.cloud);
    assert.equal((await get('state')).totalRites,state.totalRites);
  }else{
    const plan=await until('persisted plan',async()=>{
      const d=saved();
      return d && d.completed>=ss.cloud.completed && d.fetched===ss.cloud.fetched && d;
    },35000);
    checkDeck(plan.rows);
  }
  console.log(JSON.stringify({live,session,mode:ss.oracle.mode,total:state.totalRites,
    completed:ss.cloud.completed,participants:ss.cloud.participants,remaining:ss.cloud.remaining,
    selected:events[0].rite,financial:!!events[0].topic,matchedIds:ids.length,
    confirmedInHistory:true,configPrivate:true,restored:stage,at:state.now}));
} finally {
  if(stage){
    await stop();
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
