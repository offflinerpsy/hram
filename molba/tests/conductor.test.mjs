import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {makeGuard, makeWaves, checkDeck, readCloud, macSample, configFor, assignReadings} from '../panel/conductor.mjs';

const SQL = fileURLToPath(new URL('../deploy/cloudflare/waves.sql',import.meta.url));
const deck = JSON.parse(execFileSync('python3',['-c',`import json,sqlite3,sys
db=sqlite3.connect(':memory:')
db.row_factory=sqlite3.Row
db.execute(open(sys.argv[1]).read())
print(json.dumps([dict(r) for r in db.execute('SELECT pos,slot,first FROM waves_v2 ORDER BY pos')]))`,SQL]));
const ids = ['affirm','slide','sigil','hoponopono','gratitude','japa','candle','salt','coin',
  'molba-windfall','molba-money_surprise','molba-business_offer','molba-reserve','molba-debt_relief'];
const rites = ids.map((id,slot)=>({id,weight:[3,2,2,2,2,3,2,1,1,16,9,12,10,7][slot],
  phrases:Array(slot<9?2:[7,6,6,7,6][slot-9]).fill('local only')}));
const start=1797104000000;

const stage=process.env.MOLBA_TEST_TEMPLE;
test('staged temple consumes the final cached wave, continues offline and keeps retry backoff across restart',
  {skip:!stage,timeout:35000},async t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'molba-offline-'));
  const home=path.join(temp,'electronic-church');
  const file=name=>path.join(home,name);
  const load=name=>JSON.parse(fs.readFileSync(file(name),'utf8'));
  const save=(name,data)=>fs.writeFileSync(file(name),JSON.stringify(data),{mode:0o600});
  let child;
  async function stop(){
    if(!child || child.exitCode!==null || child.signalCode!==null)return;
    const closed=once(child,'exit');
    child.kill('SIGTERM');
    const [code]=await closed;
    assert.equal(code,0);
  }
  t.after(async()=>{try{await stop()}finally{fs.rmSync(temp,{recursive:true,force:true})}});
  fs.mkdirSync(file('state'),{recursive:true});
  fs.mkdirSync(path.join(temp,'molba','state'),{recursive:true});
  for(const name of ['server.mjs','pulse.mjs','conductor.mjs','city.mjs','telemetry.mjs','learning.mjs','liturgy.json'])
    fs.copyFileSync(path.join(stage,name),file(name));
  // Substitute only the OS reading and the external CLI transport in this temp
  // assembly. No credentials, local service, model or Internet access needed.
  // Optional personal module of a newer stage; older stages do not have it.
  for(const name of ['personal.mjs','personal-practices.json','p4.mjs']) if(fs.existsSync(path.join(stage,name))) fs.copyFileSync(path.join(stage,name),file(name));
  fs.renameSync(file('conductor.mjs'),file('real.mjs'));
  fs.writeFileSync(file('conductor.mjs'),`
    import {appendFileSync} from 'node:fs';
    import * as c from './real.mjs';
    export * from './real.mjs';
    export const makeGuard=options=>c.makeGuard({...options,
      read:async()=>({level:1,available:60,disk:20,free:7,swap:13})});
    export const readCloud=cfg=>c.readCloud(cfg,async()=>{
      appendFileSync('calls','x');
      throw Error('network unavailable');
    });
  `);
  const settings=load('liturgy.json');
  settings.oracle={...settings.oracle,mode:'eco',url:'http://127.0.0.1:1'};
  settings.resonance={...settings.resonance,tickSec:.45,waveSize:4};
  save('liturgy.json',settings);
  save('state/waves.json',{account:'0'.repeat(32),database:'00000000-0000-0000-0000-000000000000'});
  const fetched=Date.now()-30*60000;
  save('state/state.json',{totalRites:284,hourSlot:Math.floor(Date.now()/3600000)+1,
    cloudPlan:{version:2,rows:deck,index:71,fetched,lastTry:fetched,completed:71,participants:284}});
  const slot=http.createServer().listen(0,'127.0.0.1');await once(slot,'listening');
  const port=slot.address().port;
  await new Promise(resolve=>slot.close(resolve));
  const get=async key=>{
    const response=await fetch('http://127.0.0.1:'+port+'/api/'+key,{signal:AbortSignal.timeout(2000)});
    assert(response.ok);
    return response.json();
  };
  async function serve(){
    child=spawn(process.execPath,['server.mjs'],{cwd:home,
      env:{CHURCH_HOST:'127.0.0.1',CHURCH_PORT:String(port)},stdio:'ignore'});
    for(let i=0;i<60;i++){
      assert.equal(child.exitCode,null);
      try{return await get('swarm')}catch(err){if(err.cause?.code!=='ECONNREFUSED')throw err}
      await delay(50);
    }
    assert.fail('No staged temple');
  }
  const first=await serve();
  assert.equal(first.cloud.remaining,1);
  let state;
  for(let i=0;i<170;i++){
    state=await get('state');
    if(state.totalRites>=292)break;
    await delay(100);
  }
  assert.equal(state.totalRites,292);
  const acts=state.feed.filter(e=>e.type==='rite').sort((a,b)=>a.ts-b.ts);
  assert.equal(acts.length,8);
  assert(acts.slice(0,4).every(e=>e.order==='d1'));
  assert(acts.slice(4).every(e=>!e.order && e.source==='corpus'));
  for(const e of acts){
    const {person}=await get('participant?id='+encodeURIComponent(e.actor));
    assert(person.recent.some(a=>a.ts===e.ts && a.order===e.order && a.text===e.text));
  }
  const {oracle,cloud}=await get('swarm');
  assert.equal(oracle.mode,'swap');
  assert.equal(oracle.queue+oracle.failures+oracle.replies,0);
  assert.equal(cloud.mode,'fallback');
  assert.equal(cloud.remaining,0);
  assert.equal(cloud.completed,72);
  assert.equal(cloud.participants,288);
  await stop();
  const resumed=await serve();
  assert.deepEqual(resumed.cloud,cloud);
  assert.equal((await get('state')).totalRites,292);
  await delay(650);
  assert.equal(fs.readFileSync(file('calls'),'utf8'),'x');
});

test('real SQL output, not untrusted text, is the whole contract',()=>{
  assert.deepEqual(checkDeck(deck),deck);
  for(const attempt of [null,{},[],deck.slice(1),[...deck,deck[0]],
      ...[{first:999},{slot:14},{pos:1},{slot:'9'},{text:'private'},{slot:deck[1].slot}].map(patch=>
        [{...deck[0],...patch},...deck.slice(1)])]) assert.throws(()=>checkDeck(attempt));
});

test('Cloudflare call fixes profile, SQL, target and data boundary',async()=>{
  const cfg={account:'0'.repeat(32),database:'a2fd3c14-1869-482a-9301-f257d6231725'};
  let seen=0;
  const cli=async(bin,args,opts)=>{
    seen++;
    assert.equal(bin,'cf');
    assert.deepEqual(args,['d1','query',cfg.database,'--profile','default','--sql',
      'SELECT pos, slot, first FROM waves_v2 ORDER BY pos']);
    assert.deepEqual(Object.keys(opts.env).sort(),['CLOUDFLARE_ACCOUNT_ID','HOME','PATH']);
    assert.equal(opts.env.CLOUDFLARE_ACCOUNT_ID,cfg.account);
    assert(opts.timeout<=12000 && opts.maxBuffer<=65536 && !opts.shell);
    return {stdout:JSON.stringify([{success:true,meta:{rows_written:0,rows_read:1012},results:deck}])};
  };
  assert.deepEqual(await readCloud(cfg,cli),deck);
  for (const patch of [{database:'bad'},{account:'bad'},{query:'DROP VIEW'}])
    await assert.rejects(readCloud({...cfg,...patch},cli));
  assert.equal(seen,1);
  for(const data of ['oops','[]',JSON.stringify([{success:true,meta:{rows_written:1},results:deck}])])
    await assert.rejects(readCloud(cfg,async()=>({stdout:data})));
  assert.equal(configFor('/does/not/exist'),null);
});

test('one non-blocking flight, validate before use, completed waves only, resume safely',async()=>{
  let no=0,release;let now=start;
  const load=async()=>{no++;return new Promise(r=>{release=r})};
  const c=makeWaves({load,now:()=>now});
  const pending=c.refresh(rites);
  assert.equal(c.take(rites),null);
  await c.refresh(rites);
  assert.equal(no,1);
  release(deck);await pending;
  assert.equal(c.stats().mode,'ready');
  assert.equal(c.stats().remaining,72);
  assert.equal(c.take([...rites,{id:'extra',weight:2}]),null);
  assert.equal(c.stats().remaining,72);
  const item=c.take(rites);
  assert.equal(item.rite,rites[deck[0].slot]);assert.equal(item.first,deck[0].first);
  assert.equal(c.stats().completed,0);
  c.finish(item,4,4);c.finish(item,4,4);
  assert.equal(c.stats().completed,1);
  assert.equal(c.stats().participants,4);
  const next=makeWaves({load,now:()=>now,saved:JSON.parse(JSON.stringify(c.save()))});
  assert.equal(next.stats().remaining,71);
  assert.equal(next.stats().completed,1);
  assert.equal(next.take(rites).first,deck[1].first);
  for(let i=2;i<72;i++){
    const row=next.take(rites);assert.equal(row.rite.id,rites[deck[i].slot].id);
    next.finish(row,3,4);
  }
  assert.equal(next.stats().completed,1);
  await next.refresh(rites);assert.equal(no,1);
  now+=21*60000;const fresh=next.refresh(rites);release(deck);await fresh;
  assert.equal(no,2);
  assert.equal(next.stats().remaining,72);
  assert.equal(JSON.stringify(next.stats()).includes('slot'),false);
});

test('no cloud while disabled, critically low or invalid. Failures leave local engine available',async()=>{
  let now=start,calls=0;
  const offline=makeWaves({now:()=>now});
  await offline.refresh(rites);assert.equal(offline.stats().mode,'off');
  const c=makeWaves({load:async()=>{calls++; if(calls===1)throw Error('private');return calls===2?[]:deck},now:()=>now});
  await c.refresh(rites,true);assert.equal(calls,0);
  await c.refresh(rites.slice(1));assert.equal(calls,0);
  await c.refresh(rites);assert.equal(c.stats().mode,'fallback');
  assert.equal(c.take(rites),null);assert(!JSON.stringify(c.stats()).includes('private'));
  await c.refresh(rites);assert.equal(calls,1);
  now+=21*60000;await c.refresh(rites);assert.equal(c.take(rites),null);
  now+=21*60000;await c.refresh(rites);assert.equal(c.stats().remaining,72);
  now+=3*3600000;assert.equal(c.take(rites),null);
});

test('model admission needs sustained headroom and stays single, stale samples fail closed',async()=>{
  let now=start;
  let sample={level:2,available:45,disk:16,free:8,swap:1};
  const g=makeGuard({now:()=>now,read:async()=>sample});
  assert(!g.claim());await g.check();assert.equal(g.state().mode,'pressure');
  assert(!g.claim());
  sample.level=1;
  for(let i=0;i<10;i++){now+=30000;await g.check();assert(!g.claim())}
  now+=30000;await g.check();
  await g.check();assert(g.claim());assert(!g.claim());assert.equal(g.state().mode,'rest');
  for(let i=0;i<29;i++){now+=30000;await g.check();assert(!g.claim())}
  now+=30000;await g.check();assert(g.claim());
  now+=100000;assert(!g.claim());await g.check();assert.equal(g.state().mode,'warming');
  for(const s of [{level:4,available:70,disk:55},{level:1,available:20,disk:20},{level:1,available:80,disk:3},null,{}]){
    now+=30000;sample=s;await g.check();assert(!g.claim());assert(['unknown','pressure'].includes(g.state().mode));
  }
  const err=makeGuard({read:async()=>{throw Error()}});await err.check();assert(!err.claim());
});

test('pressure sampler uses read-only queries and fails closed on unexpected stdout',async()=>{
  const runner=async(bin,args)=>{
    if(bin.includes('sysctl')){assert.deepEqual(args,['-n','kern.memorystatus_vm_pressure_level','vm.swapusage']);return {stdout:'2\ntotal = 14336.00M used = 12779.75M free = 1556.25M (encrypted)\n'}}
    assert.deepEqual(args,['-Q']);return {stdout:'System-wide memory free percentage: 21%\n'}
  };
  const x=await macSample(runner);
  assert.equal(x.level,2);assert.equal(x.available,21);assert(x.disk>=0);assert(x.free>=0);assert.equal(x.swap,12779.75/1024);
  await assert.rejects(macSample(async()=>({stdout:'unexpected'})));
});

test('observed pre-spike reading is rejected even with 45% available and green pressure',async()=>{
  let now=start;
  const sample={level:1,disk:30,available:45,free:7,swap:12779.75/1024};
  const g=makeGuard({now:()=>now,read:async()=>({...sample})});
  for(let i=0;i<14;i++){now+=30000;await g.check();assert.equal(g.state().mode,'swap');assert(!g.claim())}
  assert.equal(g.state().critical,false,'light queries are still allowed');
  sample.swap=2;sample.free=5;
  for(let i=0;i<14;i++){now+=30000;await g.check();assert.equal(g.state().mode,'reserve');assert(!g.claim())}
  sample.free=7;
  for(let i=0;i<11;i++){now+=30000;await g.check()}
  assert.equal(g.state().mode,'ready');
  now+=24_000;assert.equal(g.claim(),false,'never use an intermission reading directly');
  sample.swap=9;await g.check();assert(!g.claim());
  sample.swap=2;
  for(let i=0;i<11;i++){now+=30000;await g.check()}
  assert(g.claim());
  const next=makeGuard({now:()=>now,read:async()=>sample,previous:g.lastStart()});
  for(let i=0;i<12;i++){now+=30000;await next.check()}
  assert.equal(next.state().mode,'rest');assert(!next.claim());
});

test('participants adapt to their own last six readings while preserving the exact four texts',()=>{
  const lines=['а','б','в','г','д','е'];
  const assignment=assignReadings(lines,4,[['д'],['е'],['а'],['б']]);
  assert.deepEqual(assignment.indexes.slice().sort(),[0,1,4,5]);
  assert.equal(assignment.avoided,4);
  const stable=assignReadings(lines,4,[[],[],[],[]]);
  assert.deepEqual(stable,{indexes:[4,5,0,1],avoided:0});
  const same=assignReadings(lines,0,Array(4).fill(lines.slice(0,4)));
  assert.deepEqual(same,{indexes:[0,1,2,3],avoided:0});
  const prior=assignReadings(lines,0,[['д','д','д','д','д','д','а'],[],[],[]]);
  assert.deepEqual(prior,{indexes:[0,1,2,3],avoided:0});
});
