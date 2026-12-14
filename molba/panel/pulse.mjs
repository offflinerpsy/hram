// A file-only boundary. HTTP has no means to start work or contact another node.
import fs from 'node:fs';
import path from 'node:path';
import {writeJSON} from './telemetry.mjs';

const uint=(n,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const value=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const fresh=(stamp,now,ttl=22000)=>uint(stamp)&&stamp>0&&now-stamp>=-1000&&now-stamp<=ttl;
const five=(a,max)=>Array.isArray(a)&&a.length===5&&a.every(v=>uint(v,max));
const sum=a=>a.reduce((n,m)=>n+m,0);
const topics=['windfall','money_surprise','business_offer','reserve','debt_relief'];

function read(file){
  try{
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.size>4096)return null;
    return JSON.parse(fs.readFileSync(file,'utf8'));
  }catch{return null}
}

function windowOK(a,at){
  if(!Array.isArray(a)||a.length!==7||!uint(a[0],at)||a[0]%20000)return false;
  for(const i of [1,4]){
    if(!uint(a[i],1e6)||!Number.isFinite(a[i+1])||!Number.isFinite(a[i+2])||
      Math.hypot(a[i+1],a[i+2])>a[i]+.00001)return false;
  }
  return true;
}

function node(d,site,now,ttl){
  const missing={status:'unknown'};
  if(d?.site!==site||d.v!==1||!uint(d.at)||!uint(d.online,1)||!uint(d.started,d.at)||!d.started)return missing;
  if(!fresh(d.at,now,ttl))return {status:'stale',at:d.at};
  if(!d.online)return {status:'stopped',at:d.at};
  const fields=['at','started','workers','busy','rate','money','lag','steps','peerAt',
    'localChanges','peerChanges','cloudChanges','hintAt','readings','cycles','mode','ceiling','lifetime'];
  if(!fields.every(k=>uint(d[k]))||!uint(d.workers,10000)||!d.workers||d.busy>d.workers||
    d.mode>4||d.workers>d.ceiling||d.ceiling>10000||d.readings>d.lifetime||
    !uint(d.rate,1e6)||d.money>d.rate||!five(d.focus,1e6)||sum(d.focus)!==d.money||
    !five(d.weights,7500)||sum(d.weights)!==7500||!value(d.gain,0,1)||
    !Number.isInteger(d.hint)||!value(d.hint,-1,4)||
    !(d.cpu===null||value(d.cpu,0,500))||!(d.mib===null||value(d.mib,0,65536))||
    !Array.isArray(d.windows)||d.windows.length>2||!d.windows.every(w=>windowOK(w,d.at)))return missing;
  return {status:'live',...Object.fromEntries(fields.map(k=>[k,d[k]])),cpu:d.cpu,mib:d.mib,
    gain:d.gain,focus:d.focus,weights:d.weights,hint:fresh(d.hintAt,now,65000)?d.hint:-1};
}

function coherence(a,b,index){
  const na=a[index],nb=b[index];
  if(na<30||nb<30)return null;
  // Each device gets one vote, regardless of how many voices it runs.
  const ax=a[index+1]/na, ay=a[index+2]/na, bx=b[index+1]/nb, by=b[index+2]/nb;
  const bounded=v=>Math.min(1,Math.max(-1,Math.round(v*1e4)/1e4));
  return {strength:bounded(Math.hypot(ax+bx,ay+by)/2),events:na+nb,
    cross:bounded(ax*bx+ay*by),mac:bounded(Math.hypot(ax,ay)),linux:bounded(Math.hypot(bx,by))};
}

export function networkSnapshot(local,reply,now=Date.now()){
  const mac=node(local,1,now,15000);
  const valid=uint(reply?.errorMs,2000)&&uint(reply?.at)&&reply.at<=now+1000;
  const timely=valid&&fresh(reply.at,now);
  let linux=node(valid?reply.data:null,2,now,22000);
  if(!timely&&linux.status==='live')linux={status:'stale',at:linux.at};
  const linked=mac.status==='live'&&linux.status==='live'&&timely&&
    fresh(mac.peerAt,now)&&fresh(linux.peerAt,now)&&
    mac.peerAt>=linux.started&&linux.peerAt>=mac.started;
  let phase=null,reason='link';
  if(linked){
    reason=reply.errorMs>350?'clock':'warming';
    if(reason==='warming'){
      const matches=local.windows.filter(w=>fresh(w[0],now,45000)&&
        w[0]>=Math.max(local.started,reply.data.started)+60000&&
        reply.data.windows.some(r=>r[0]===w[0])).sort((a,b)=>b[0]-a[0]);
      for(const l of matches){
        const other=reply.data.windows.find(w=>w[0]===l[0]);
        const aligned=coherence(l,other,1),control=coherence(l,other,4);
        if(aligned&&control){
          phase={end:l[0],aligned,control,period:4};
          reason='ready';
          break;
        }
      }
    }
  }
  return {mac,linux,linked,phase,reason,clockBound:timely?reply.errorMs:null,
    received:timely?reply.at:null};
}

export function readNetwork(dir,now){
  return networkSnapshot(read(path.join(dir,'pulse.json')),read(path.join(dir,'remote.json')),now);
}

export function makeOrders(saved,dir,now=Date.now){
  const ok=uint(saved?.since,now())&&saved.since>0&&uint(saved.total)&&uint(saved.cloud,saved.total)&&uint(saved.lastTick);
  const current=ok?{since:saved.since,total:saved.total,cloud:saved.cloud,lastTick:saved.lastTick}:
    {since:now(),total:0,cloud:0,lastTick:0};
  function finish({tick,special,size,done,planned,topic}){
    if(special||size!==4||done!==4||!uint(tick)||tick<=current.lastTick)return;
    current.lastTick=tick;
    current.total++;
    if(planned)current.cloud++;
    if(dir){
      try{writeJSON(path.join(dir,'hint.json'),{at:now(),topic:planned?topics.indexOf(topic):-1})}
      catch{ /* Missing or read-only node: the previous hint expires by itself. */ }
    }
  }
  return {finish,snapshot:()=>({...current})};
}

// With the two-device link, an inference may only reuse an already resident model.
export async function warmModel(cfg,readURL=fetch){
  try{
    const res=await readURL((cfg.url||'http://127.0.0.1:11434').replace(/\/$/,'')+'/api/ps',
      {redirect:'error',signal:AbortSignal.timeout(650)});
    if(!res.ok)return false;
    const models=(await res.json()).models;
    return Array.isArray(models)&&models.some(m=>m.name===cfg.model&&Date.parse(m.expires_at)>Date.now()+20000);
  }catch{return false}
}
