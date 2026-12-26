import './setup.mjs';
import {spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import net from 'node:net';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const probe=net.createServer();
await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));
const port=probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const child=spawn(process.execPath,['electronic-church/server.mjs'],{
 cwd:root,env:{...process.env,HRAM_OFFLINE:'1',CHURCH_HOST:'127.0.0.1',CHURCH_PORT:String(port)},stdio:['ignore','pipe','pipe']
});
let log='';
child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);
const url='http://127.0.0.1:'+port;
try{
 let ready=false;
 for(let i=0;i<60;i++){
  if(child.exitCode!==null)throw Error('Server exited: '+log);
  try{const r=await fetch(url+'/api/state');if(r.ok){ready=true;break;}}catch{}
  await wait(100);
 }
 assert(ready,'server readiness');
 const res=await fetch(url),html=await res.text();
 assert.equal(res.status,200);assert(html.includes('sound11'),'top audio player present');
 assert(html.includes('id="thanks-heading"') && html.includes('id="thanks-g24"'));
 const state=await (await fetch(url+'/api/state')).json();
 assert(Number.isSafeInteger(state.cityThanks) && state.cityThanks<=state.totalRites);
 assert.equal(state.temple,'Храм · демо');assert.equal(state.clans.length,10);
 const id=state.clans[0].shamans[0].id;
 const person=await (await fetch(url+'/api/participant?id='+encodeURIComponent(id))).json();
 assert.equal(person.person.id,id);
 assert.equal((await fetch(url+'/api/voice?at=1790000000000')).status,404);
 assert.equal((await fetch(url,{method:'POST'})).status,405);
 console.log('PASS dashboard HTTP, 10 clans, participant lookup, visible player markup, absent audio, read-only API.');
}finally{
 child.kill('SIGTERM');
 await new Promise(resolve=>{if(child.exitCode!==null)resolve();else child.once('exit',resolve);});
}
