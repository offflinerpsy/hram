// A cloud response can select an existing slot and a phrase offset, never supply
// text, execute commands, cause an inference, change clocks or address a person.
import {execFile} from 'node:child_process';
import {readFileSync, statfsSync, lstatSync} from 'node:fs';
import {freemem, homedir} from 'node:os';
import {promisify} from 'node:util';

const run = promisify(execFile);
const minute = 60_000;
const diskGiB = () => {
  const f = statfsSync(homedir());
  return f.bavail * f.bsize / 2**30;
};

export async function macSample(exec = run) {
  const opts = {timeout:1800, maxBuffer:8192};
  const [level,usage] = (await exec('/usr/sbin/sysctl',
    ['-n','kern.memorystatus_vm_pressure_level','vm.swapusage'],opts)).stdout.trim().split('\n');
  const free = (await exec('/usr/bin/memory_pressure',['-Q'],opts)).stdout.match(/(\d{1,3})%\s*$/);
  const swap = usage?.match(/\bused\s*=\s*(\d+(?:\.\d+)?)M\b/);
  if (!/^[124]$/.test(level) || !free || !swap) throw Error('Unreadable memory pressure');
  return {level:Number(level), available:Number(free[1]), disk:diskGiB(),
    free:freemem()/2**30, swap:Number(swap[1])/1024};
}

// Start cold and require several consecutive minutes of normal readings. Never
// stop the shared Ollama server or unload a model used by another application.
export function makeGuard({read=macSample, now=Date.now, previous=0}={}) {
  let sampled=0, healthySince=null, reason='unknown', critical=true;
  let lastStart=Number.isSafeInteger(previous) && previous>0 && previous<=now()?previous:0;
  const stale = () => !sampled || now()-sampled>75_000 || now()<sampled;
  async function check() {
    let s;
    try { s=await read(); } catch { s=null; }
    if (stale()) healthySince=null;
    sampled=now();
    const valid=[1,2,4].includes(s?.level) && Number.isInteger(s.available)
      && s.available>=0 && s.available<=100 && [s.disk,s.free,s.swap].every(v=>Number.isFinite(v) && v>=0);
    critical=!valid || s.level===4 || s.disk<2 || s.available<10;
    // A cold load needed ~4 GiB, even with normal pressure and 45% available.
    // Leave a further 2 GiB for the desktop. Reject large existing swap debts.
    reason=!valid?'unknown':s.level!==1 || s.available<35 || s.disk<8?'pressure':
      s.swap>4?'swap':s.free<6?'reserve':'normal';
    if(reason==='normal') healthySince ??= sampled;
    else healthySince=null;
  }
  function state() {
    const mode=stale()?'unknown':reason!=='normal'?reason:
      now()-healthySince<5*minute?'warming':lastStart && now()-lastStart<15*minute?'rest':'ready';
    return {mode,critical:critical||stale()};
  }
  function claim() {
    if(state().mode!=='ready' || now()-sampled>3000) return false;
    lastStart=now();
    return true;
  }
  return {check,state,claim,lastStart:()=>lastStart};
}

// Personal histories stay local. Keep the four assigned phrases, search only
// their 24 permutations and preserve the original order on equal scores.
export function assignReadings(lines,first,histories) {
  const base=Array.from({length:4},(_,i)=>(first+i)%lines.length);
  const recent=histories.map(list=>new Set(list.slice(0,6)));
  const repeats=(group)=>group.reduce((n,x,i)=>n+Number(recent[i].has(lines[x])),0);
  const original=repeats(base);
  let best=original, indexes=base;
  function visit(part,remaining) {
    if(!best)return;
    if(!remaining.length){
      const score=repeats(part);
      if(score<best){indexes=part;best=score}
      return;
    }
    for(const i of remaining)visit([...part,i],remaining.filter(x=>x!==i));
  }
  if(lines.length>=4)visit([],base);
  return {indexes,avoided:original-best};
}

const slots=['affirm','slide','sigil','hoponopono','gratitude','japa','candle','salt','coin',
  'molba-windfall','molba-money_surprise','molba-business_offer','molba-reserve','molba-debt_relief'];
const weights=[3,2,2,2,2,3,2,1,1,16,9,12,10,7];
const lengths=[2,2,2,2,2,2,2,2,2,7,6,6,7,6];
const count = x=>Number.isSafeInteger(x) && x>=0;
const SIZE=72;
const validConfig = cfg => cfg && Object.keys(cfg).sort().join()==='account,database'
  && typeof cfg.account==='string' && /^[0-9a-f]{32}$/.test(cfg.account)
  && typeof cfg.database==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(cfg.database);

export function configFor(file) {
  try {
    const stat=lstatSync(file);
    if(!stat.isFile() || stat.size>512 || (stat.mode & 0o022)) return null;
    const cfg=JSON.parse(readFileSync(file,'utf8'));
    return validConfig(cfg)?cfg:null;
  } catch {return null}
}

function match(rites) {
  const active=rites.filter(r=>(r.weight??1)>0);
  if(active.length!==slots.length) return null;
  const rows=slots.map(id=>active.find(r=>r.id===id));
  return rows.every((r,i)=>r && r.weight===weights[i] && r.hour==null &&
    Array.isArray(r.phrases) && r.phrases.length===lengths[i])?rows:null;
}

export function checkDeck(rows) {
  if(!Array.isArray(rows)||rows.length!==SIZE) throw Error('Incomplete plan');
  const bySlot=slots.map(()=>[]), prior=[];
  for(const [i,row] of rows.entries()) {
    if(!row || Object.keys(row).sort().join()!=='first,pos,slot' || row.pos!==i ||
       !count(row.slot) || row.slot>=slots.length || !count(row.first) ||
       row.first>=lengths[row.slot] || (i%4===3)!==(row.slot<9)) throw Error('Bad slot');
    const {slot,first}=row;
    if(prior[slot]!=null && (prior[slot]+1)%lengths[slot]!==first) throw Error('Bad rotation');
    prior[slot]=first;
    bySlot[slot].push(Math.floor(i/4));
  }
  for(const [i,groups] of bySlot.entries()) {
    if(groups.length!==weights[i]) throw Error('Bad weights');
    if(i>=9 && groups.some((g,k)=>{
      const gap=(groups[k+1]??groups[0]+18)-g;
      return gap<1 || gap>3;
    })) throw Error('Bad spacing');
  }
  return rows;
}

export async function readCloud(config,exec=run) {
  if(!validConfig(config)) throw Error('No cloud configuration');
  const sql='SELECT pos, slot, first FROM waves_v2 ORDER BY pos';
  const {stdout}=await exec('cf',
    ['d1','query',config.database,'--profile','default','--sql',sql],{
      cwd:'/', timeout:12000, maxBuffer:65536,
      env:{HOME:homedir(),PATH:process.env.PATH,CLOUDFLARE_ACCOUNT_ID:config.account}
    });
  const data=JSON.parse(stdout);
  if(!Array.isArray(data)||data.length!==1 || data[0]?.success!==true ||
     data[0].meta?.rows_written!==0 || !count(data[0].meta.rows_read) || data[0].meta.rows_read>4096)
    throw Error('Not a read-only result');
  return checkDeck(data[0].results);
}

// Only the existing temple loop can ask for another plan. The browser, SSE
// clients and health checks are passive. A broken connection never blocks a wave.
export function makeWaves({load, now=Date.now, saved}={}) {
  let rows=[], index=0, busy=false, paused=false, compatible=true;
  let lastTry=0, fetched=0, lastUsed=0, completed=0, participants=0, failed=false;
  const pending=new WeakSet();
  if(load && saved?.version===2) {
    const validTime=x=>count(x) && x<=now()?x:0;
    lastTry=validTime(saved.lastTry);
    lastUsed=validTime(saved.lastUsed);
    failed=saved.failed===true;
    if(count(saved.completed)&&count(saved.participants)&&saved.participants===saved.completed*4) {
      completed=saved.completed;
      participants=saved.participants;
    }
    if(saved.rows?.length && count(saved.index) && saved.index<=SIZE) {
      try {
        rows=checkDeck(saved.rows);
        index=saved.index;
        fetched=validTime(saved.fetched);
      } catch {failed=true}
    }
  }
  const remaining=()=>fetched && now()>=fetched && now()-fetched<120*minute ? rows.length-index:0;
  function stats() {
    const left=remaining();
    const mode=!load?'off':!compatible?'changed':busy?'loading':left?'ready':
      paused?'paused':failed?'fallback':'waiting';
    return {mode,remaining:left,completed,participants,fetched,lastUsed};
  }
  async function refresh(rites,critical=false) {
    if(!load || busy) return;
    paused=critical;
    compatible=!!match(rites);
    if(!compatible || paused || remaining() || (lastTry && now()-lastTry<20*minute)) return;
    busy=true;
    lastTry=now();
    try {
      rows=checkDeck(await load());
      index=0;
      fetched=now();
      failed=false;
    } catch {
      failed=true;
    } finally {busy=false}
  }
  function take(rites) {
    if(!load || !remaining()) return null;
    const active=match(rites);
    compatible=!!active;
    if(!active) return null;
    const {slot,first}=rows[index++];
    const task={rite:active[slot],first};
    pending.add(task);
    return task;
  }
  function finish(task,done,expected) {
    if(!task || !pending.delete(task) || expected!==4 || done!==expected) return;
    completed++;
    participants+=done;
    lastUsed=now();
  }
  function save() {
    return load?{version:2,rows,index,lastTry,fetched,lastUsed,completed,participants,failed}:undefined;
  }
  return {refresh,stats,take,finish,save};
}
