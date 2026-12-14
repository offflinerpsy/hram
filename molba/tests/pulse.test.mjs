import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {networkSnapshot,readNetwork,makeOrders,warmModel} from '../panel/pulse.mjs';

const end=1800000000000, now=end+2000;
const live=(site,n=100,x=n,y=0)=>({
  site, v:1,at:end+1000,online:1,started:end-80000,peerAt:end,
  workers:200,ceiling:10000,mode:1,lifetime:8000,busy:50,rate:670,money:500,focus:[100,100,100,100,100],
  cpu:.8,mib:25,lag:5,steps:20,weights:[2200,1300,1700,1300,1000],
  gain:.58,hint:2,hintAt:end,windows:[[end,n,x,y,40,0,0]],readings:720,
  cycles:8550,localChanges:100,peerChanges:30,cloudChanges:20,
});
const link=(data=live(2),errorMs=120)=>({data,errorMs,at:now-500});
const pair=(a,b,age=0)=>networkSnapshot(a,link(b),now+age);

test('phase uses equal device weight, opposite and orthogonal cases, no implicit pooling',()=>{
  const a=live(1), b=live(2,10000);
  const x=pair(a,b);
  assert(x.linked);
  assert.equal(x.phase.aligned.strength,1);
  assert.equal(x.phase.aligned.events,10100);
  assert.equal(x.phase.control.strength,0);
  assert.equal(x.phase.aligned.cross,1);
  assert.equal(pair(a,live(2,10000,-10000)).phase.aligned.cross,-1);
  assert.equal(pair(a,live(2,10000,-10000)).phase.aligned.strength,0);
  assert.equal(pair(a,live(2,10000,0,10000)).phase.aligned.strength,.7071);
  assert.equal(pair(a,live(2,10000,0,0)).phase.aligned.strength,.5);
  assert.equal(pair(a,live(2,29)).phase,null);
});
test('freshness, clock, warm-up and exact common time window required',()=>{
  const a=live(1), b=live(2);
  const old=pair(a,b,22500);
  assert(!old.linked);assert(!old.phase);
  assert.deepEqual(old.linux,{status:'stale',at:b.at});
  assert.equal(networkSnapshot(a,link(b,351),now).reason,'clock');
  assert.equal(networkSnapshot(a,link(b,351),now).phase,null);
  assert.equal(pair({...a,started:end-59999},b).phase,null);
  assert.equal(pair({...a,peerAt:0},b).linked,false);
  assert.equal(pair({...a,peerAt:end+5000},b).linked,false);
  assert.equal(pair(a,{...b,windows:[[end-20000,500,0,100,36,1,5]]}).phase,null);
  assert.equal(pair(a,{...b,online:0}).linux.status,'stopped');
  assert.equal(pair(a,{...b,hintAt:now-65500}).linux.hint,-1);
  assert.equal(pair(a,b).linux.hint,2);
  assert.equal(networkSnapshot(null,null).reason,'link');
});
test('keeps nonnumeric, malformed, private and stale fields outside public data',()=>{
  const a=live(1);
  for (const options of [{cpu:'7'}, {money:3}, {focus:[1]}, {windows:[[end,50,36,36,40,0,0]]},
    {workers:10001},{ceiling:199},{mode:8},{lifetime:1}, {lag:NaN},{busy:201},{at:'invalid'}, {gain:2},{weights:[2,3,4,5,6]},
    {site:1},{hintAt:-1},{steps:-1},{started:0},{readings:null}]) {
    const v=pair(a,{...live(2),...options});
    assert.equal(v.linux.status,'unknown',JSON.stringify(options));assert(!v.linked);
  }
  const secret=pair({...a,personal:'private'},{...live(2),id:'private',logs:['private']});
  assert(!JSON.stringify(secret).includes('private'));
  assert.equal(networkSnapshot(a,{...link(),errorMs:-1},now).linux.status,'unknown');
});
test('invalid files and symlinks fail closed',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'map-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.writeFileSync(path.join(dir,'pulse.json'),JSON.stringify(live(1)));
  fs.writeFileSync(path.join(dir,'remote.json'),JSON.stringify(link()));
  assert(readNetwork(dir,now).linked);
  fs.writeFileSync(path.join(dir,'remote.json'),'x'.repeat(5000));
  fs.renameSync(path.join(dir,'pulse.json'),path.join(dir,'private'));
  fs.symlinkSync('private',path.join(dir,'pulse.json'));
  const v=readNetwork(dir,now);
  assert.equal(v.mac.status,'unknown');assert.equal(v.linux.status,'unknown');
});
test('denominator counts exactly completed ordinary waves, survives reload, expires hint',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orders-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const item={tick:203,special:false,size:4,done:4,planned:true,topic:'business_offer'};
  const o=makeOrders({since:end,total:3,cloud:4},dir,()=>now);
  for(const patch of [{size:3},{done:3},{special:true}])o.finish({...item,...patch});
  assert.equal(o.snapshot().total,0);
  assert(!fs.existsSync(path.join(dir,'hint.json')));
  o.finish(item);
  const hint=()=>JSON.parse(fs.readFileSync(path.join(dir,'hint.json')));
  assert.deepEqual(hint(),{at:now,topic:2});
  o.finish(item);
  o.finish({...item,tick:202});
  assert.equal(o.snapshot().total,1);
  o.finish({...item,tick:204,planned:false});
  assert.equal(hint().topic,-1);
  const restored=makeOrders(o.snapshot(),dir,()=>now);
  restored.finish({...item,tick:204});
  assert.deepEqual(restored.snapshot(),{total:2,cloud:1,since:now,lastTick:204});
});
test('Gemma check must not warm a cold model or follow a redirect',async()=>{
  const cfg={model:'wanted',url:'http://127.0.0.1:11434/'};
  const request=(name,expires)=>async(url,init)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/ps');
    assert.equal(init.redirect,'error');
    return {ok:true,json:async()=>({models:[{name,expires_at:new Date(Date.now()+expires).toISOString()}]})};
  };
  assert(await warmModel(cfg,request('wanted',60000)));
  assert(!await warmModel(cfg,request('other',60000)));
  assert(!await warmModel(cfg,request('wanted',500)));
  assert(!await warmModel(cfg,async()=>{throw Error('offline')}));
});
