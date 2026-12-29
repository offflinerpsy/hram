import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {gzipSync} from 'node:zlib';
import vm from 'node:vm';
import {createChoir as app} from '../../electronic-church/learning.mjs';
import {createChoir as panel} from '../panel/learning.mjs';
import {parseKp,parseKpTime,gapsBetween,tick as pulse} from '../deploy/cloudflare/personal/clock.mjs';
import {forecastError,plan,tick} from '../deploy/cloudflare/focus20/worker.mjs';

test('explicitly declining to save cannot win the reserve score', t=>{
  const temp=mkdtempSync(join(tmpdir(),'hram-intent-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  for(const [i,create] of [app,panel].entries()){
    const choir=create({file:join(temp,i+'.json'),model:'fixture'});
    const ask=text=>choir.observe(choir.plan('reserve','Я берегу часть заработка и понемногу собираю спокойный денежный запас.'),text);
    const line='хочу накопить денежный запас на случай перемен. Утро светит в окно.';
    assert.match(ask('Я не '+line).reason,/отрицание/);
    assert.equal(ask('Я '+line).accepted,true);
    assert.equal(ask('Я не хочу тратить сбережения, пока за окном кружится первый снег.').accepted,true);
  }
});
test('Kp rejects coerced and invalid calendar values, accepts a measured zero',async()=>{
  const t='2026-12-13T08:00:00';
  for (const value of [false,true,[],[1],' ','0x02',10]) assert.equal(parseKp(JSON.stringify([[t,value]]),Date.parse(t+'Z')),null);
  assert.equal(parseKp(JSON.stringify([[t,'0.0']]),Date.parse(t+'Z')).kp,0);
  assert.ok(Number.isNaN(parseKpTime('2026-02-30T08:00:00')));
  assert.equal(gapsBetween(100,101),0);
  const DB={prepare:()=>({first:()=>null,bind:()=>({run:()=>({meta:{changes:0}})})})};
  assert.equal((await pulse({DB,fetch:()=>{throw Error('offline')}},Date.parse(t+'Z'))).ran,false);
});
test('live focus and on-demand fallback agree over a complete rotation',()=>{
  const src=readFileSync(new URL('../deploy/cloudflare/focus20/dashboard.js',import.meta.url),'utf8');
  const fallback=vm.runInNewContext(src.slice(0,src.indexOf('var __defProp'))+'\nplan');
  const counts=Array.from({length:6},()=>new Map());
  for(let i=0;i<2187;i++){
    const a=plan(i);
    assert.equal(JSON.stringify(a),JSON.stringify(fallback(i)));
    a.forEach(([,line],k)=>counts[k].set(line,(counts[k].get(line)||0)+1));
  }
  for(const m of counts) assert.deepEqual([...m.values()],[729,729,729]);
});
test('forecast uses two source clocks, drops resets, gaps and pre-migration observations',()=>{
  const mac={at:100000,rate:60,started:1,readings:10},linux={...mac,rate:120};
  const prev={mac,linux},next={mac:{...mac,at:160000,readings:70},linux:{...linux,at:155000,readings:120}};
  assert.equal(forecastError(prev,next),0);
  assert.equal(forecastError({},next),null);
  for(const change of [{at:100000},{started:2},{readings:9},{at:260000}]){
    assert.equal(forecastError(prev,{...next,mac:{...next.mac,...change}}),null);
  }
});
test('bad or disconnected swarm data cannot stop the six-theme plan',async()=>{
  const at=1797168000000;
  let encoded='not-gzip', result;
  const db={prepare:sql=>({
    all:()=>({results:[]}),
    first:()=>sql.includes('current')?{at,body:encoded}:{body:'invalid'},
    bind:(...args)=>args
  }),batch:items=>{result=JSON.parse(items[0][2])}};
  await tick(db,at);
  assert.equal(result.sample,null);
  assert.equal(result.lines.length,6);
  const node={status:'live',started:at-3000,at,rate:100,readings:500};
  for(const linked of [false,true]){
    encoded=gzipSync(JSON.stringify({status:'live',network:{mac:node,linux:node,linked}})).toString('base64');
    await tick(db,at);
    assert.equal(result.sample?.rate,linked?200:undefined);
    assert.equal(result.error,null);
  }
});
test('city follows the Minsk hour across midnight; support avoids financial turns',()=>{
  const src=readFileSync(new URL('../../electronic-church/server.mjs',import.meta.url),'utf8');
  const hours=src.slice(src.indexOf('const minskHour'),src.indexOf('async function tick()'));
  const weighted=src.slice(src.indexOf('function weightedRites'),src.indexOf('async function performRite'));
  const DateMock=class extends Date {constructor(){super('2026-12-25T21:15:00Z')}};
  const {supportiveReading,weightedRites}=vm.runInNewContext(hours+weighted+'\n({supportiveReading,weightedRites})',
    {Date:DateMock,liturgy:{rites:[{hour:23,window:1},{hour:3,window:0}]}});
  assert.equal(weightedRites().length,1);
  assert.equal(weightedRites()[0].hour,23);
  for(let i=1;i<=20;i++){
    assert.equal(supportiveReading(new DateMock(),i).name,'Отдых');
    assert.equal(Boolean(supportiveReading(new Date('2026-12-26T09:00:00Z'),i)), i%5!==0);
  }
});

test('direct, repeated and reversed intent cannot enter either choir or P4', async t=>{
  const temp=mkdtempSync(join(tmpdir(),'hram-polarity-'));
  t.after(()=>rmSync(temp,{recursive:true,force:true}));
  const cases=[
    ['reserve','Я больше не откладываю деньги в резерв и спокойно встречаю утро'],
    ['debt_relief','Я не погашаю долги и с надеждой встречаю новое утро'],
    ['debt_relief','Я хочу, чтобы мои долги росли с каждым новым днём'],
    ['reserve','Я не хочу тратить сбережения, но не хочу пополнять резерв']
  ];
  for(const [i,create] of [app,panel].entries()){
    const choir=create({file:join(temp,i+'.json'),model:'fixture'});
    const {safeText}=await import(i?'../panel/p4.mjs':'../../electronic-church/p4.mjs');
    for(const [topic,text] of cases){
      const result=choir.observe(choir.plan(topic,'Я берегу свои сбережения и спокойно встречаю утро.'),text);
      assert.match(result.reason,/отрицание/);
      assert.equal(safeText(text),false);
    }
    assert.equal(safeText('Я не хочу тратить сбережения, пока за окном кружится первый снег.'),true);
  }
});
