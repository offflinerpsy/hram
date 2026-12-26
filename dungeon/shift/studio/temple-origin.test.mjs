import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../game.js',import.meta.url),'utf8');
const start=source.indexOf('const LIVE_DUNGEON_ORIGINS');
const end=source.indexOf('\nfunction createTempleBridge',start);
assert.ok(start>=0&&end>start,'live origin policy exists before bridge');
const policy=source.slice(start,end);
const isLiveDungeonLocation=new Function(policy+'; return isLiveDungeonLocation;')();

test('both exact protected Hram origins enable the live bridge only on /dungeon',()=>{
  for(const origin of ['https://hram.offflinerpsy.workers.dev','https://templatefap.top']){
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon'}),true);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon/'}),true);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/'}),false);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon/other'}),false);
  }
});
test('unapproved origins, insecure scheme and lookalike hosts stay in training mode',()=>{
  for(const origin of ['http://hram.offflinerpsy.workers.dev','https://evil-templatefap.top','https://templatefap.top.evil.test','https://localhost','https://preview.hram.offflinerpsy.workers.dev']){
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon'}),false,origin);
  }
  assert.equal(isLiveDungeonLocation(null),false);
  assert.equal(isLiveDungeonLocation({origin:'https://templatefap.top',pathname:'/dungeon?x=1'}),false);
});
console.log('Temple origin policy: exact-host tests passed');

// Run the actual bridge against an isolated event loop. No host is contacted.
const createTempleBridge = new Function(source+'\nreturn createTempleBridge;')();
const epoch = 1800000000000;
const packet = (at=epoch, cloudAt=at) => ({
  snapshotAt:at, sync:{at,mode:'cloud',cloudAt}, cycles:42, events:3,
  nodes:[{name:'Память · SQLite',at,status:'live'}, {name:'Linux',at:at-99999,status:'live'}]
});
const response = (body, status=200) => ({
  status, headers:{get:()=>'application/json; charset=utf-8'}, json:async()=>body
});
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture(fetch,online=true) {
  const pending=new Map(), calls=[], seen=[];
  let mono=0, wall=epoch, serial=0;
  const win=Object.assign(new EventTarget(),{
    document:new EventTarget(), location:{origin:'https://hram.offflinerpsy.workers.dev',pathname:'/dungeon'},
    navigator:{onLine:online}, AbortController, Date:{now:()=>wall}, performance:{now:()=>mono},
    setTimeout(fn,ms) {pending.set(++serial,{fn,due:mono+ms}); return serial;},
    clearTimeout(id) {pending.delete(id);},
    fetch(url,options) {calls.push({url,...options}); return fetch(calls.length);}
  });
  const bridge=createTempleBridge(win,view=>seen.push(view));
  async function advance(ms) {
    const until=mono+ms;
    while (pending.size) {
      const [id,{fn,due}]=[...pending].sort((a,b)=>a[1].due-b[1].due)[0];
      if (due>until) break;
      pending.delete(id);
      wall+=due-mono; mono=due; void fn(); await settle();
    }
    wall+=until-mono; mono=until;
  }
  return {win,bridge,calls,seen,pending,advance,view:()=>seen.at(-1),rewind:ms=>{wall-=ms;}};
}

test('a repeated snapshot never refreshes its age, including after wall clock rollback',async()=>{
  const data=packet();
  data.nodes.push({name:'MacBook',at:epoch,status:'live'}, {name:'MacBook',at:epoch,status:'live'},
    {name:'Azure · голос',at:epoch+10001,status:'live',detail:'PRIVATE'});
  const f=fixture(()=>response(data));
  await settle();
  const call=f.calls[0];
  assert.deepEqual([call.url,call.method,call.mode,call.credentials,call.redirect,call.cache],
    ['/api/memory','GET','same-origin','same-origin','error','no-store']);
  assert.equal(f.view().nodes.swarmLinux,'live');
  assert.equal(f.view().nodes.swarmMac,'unknown');
  assert.equal(f.view().nodes.voice,'unknown');
  assert.doesNotMatch(JSON.stringify(f.view()),/PRIVATE/);
  await f.advance(1); assert.equal(f.view().nodes.swarmLinux,'live');
  await f.advance(1); assert.equal(f.view().nodes.swarmLinux,'stale');
  f.rewind(70000);
  await f.advance(99998); assert.equal(f.view().mode,'snapshot');
  await f.advance(1); assert.equal(f.view().mode,'stale');
  assert.equal(f.view().nodes.archive,'stale');
  await f.advance(20000); assert.equal(f.view().mode,'stale');
  assert.equal(f.calls.length,5);
  f.bridge.stop(); assert.equal(f.pending.size,0);
});

test('offline immediately removes the snapshot, reconnect and page restore discard late responses',async()=>{
  let release;
  const f=fixture(i=>i===2?new Promise(res=>{release=res;}):response(packet(epoch+i)),false);
  assert.equal(f.calls.length,0);
  const network=async online=>{
    f.win.navigator.onLine=online;
    f.win.dispatchEvent(new Event(online?'online':'offline'));await settle();
  };
  await network(true); assert.equal(f.view().mode,'snapshot');
  await network(false); assert.equal(f.view().mode,'unavailable');
  assert.equal(f.view().cycles,null);
  await f.advance(60000); assert.equal(f.calls.length,1);
  await network(true);
  f.win.document.hidden=true; f.win.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.calls[1].signal.aborted,true);
  assert.equal(f.view().mode,'unavailable');
  f.win.document.hidden=false; f.win.document.dispatchEvent(new Event('visibilitychange'));await settle();
  assert.equal(f.view().snapshotAt,epoch+3);
  release(response(packet(epoch+4)));await settle();
  assert.equal(f.view().snapshotAt,epoch+3);
  await network(false);
  f.win.dispatchEvent(new Event('pagehide'));
  f.win.navigator.onLine=true; // Connection changed while the page was frozen.
  f.win.dispatchEvent(new Event('pageshow'));await settle();
  assert.equal(f.view().snapshotAt,epoch+4);
  f.bridge.stop(); await network(false); await network(true);
  assert.equal(f.calls.length,4); assert.equal(f.pending.size,0);
});

test('unresponsive fetch and body cannot stall polling beyond the 8 s deadline',async()=>{
  for (const stage of ['headers','body']) {
    const stuck=new Promise(()=>{});
    const f=fixture(i=>i===2?(stage==='headers'?stuck:response(stuck)):response(packet(epoch+i)));
    await settle(); await f.advance(37999);
    assert.equal(f.view().mode,'snapshot');
    await f.advance(1);
    assert.equal(f.calls[1].signal.aborted,true);
    assert.equal(f.view().mode,'unavailable');
    await f.advance(30000);
    assert.equal(f.view().snapshotAt,epoch+3);
    f.bridge.stop(); assert.equal(f.pending.size,0);
  }
});

test('bad API envelopes, access failures and older rows clear prior values until valid recovery',async()=>{
  let reply=response(packet());
  const f=fixture(()=>reply);
  await settle();
  for (const bad of [
    response(packet(),403), {...response(packet()),redirected:true},
    {...response(packet()),headers:{get:()=>'text/html'}},
    response(packet(epoch-1)), response(packet(epoch+1,epoch)),
    response({...packet(),nodes:[]}), response({...packet(),sync:{...packet().sync,mode:'local'}})
  ]) {
    reply=bad; await f.bridge.refresh();
    assert.equal(f.view().mode,'unavailable'); assert.equal(f.view().events,null);
    assert.ok(Object.values(f.view().nodes).every(v=>v==='unknown'));
  }
  reply=response({...packet(epoch+1),cycles:-1,events:null});
  await f.bridge.refresh();
  assert.equal(f.view().mode,'snapshot'); assert.equal(f.view().cycles,null);
  assert.equal(f.view().events,null);
  f.bridge.stop();
});
