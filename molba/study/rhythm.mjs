// Offline N-of-1 pilot. A unit is one evening, never an engine event or tap.
export const minute = 60000;
export const duration = 14;
const dayMs = 86400000;
const int = (v, lo, hi) => Number.isSafeInteger(v) && lo <= v && v <= hi;
const score = v => int(v, 0, 10);
export const dayAt = t => Math.floor((t - 3600000) / dayMs); // 04:00 Minsk, UTC+03
export const textId = (start, i) => (start + (i % 7)) % 24;
export const guided = (plan, i) => plan.order[i % 7] === (i < 7 ? 1 : 0);
export const slot = (plan, t) => dayAt(t) - plan.start;

export function createPlan(t, random = Math.random) {
  // Shuffle three or four guided sessions in week one. Invert every matched weekday.
  const order = [0,0,0,1,1,1,Number(random() < .5)];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[j],order[i]] = [order[i],order[j]];
  }
  return {version:1, start:dayAt(t), order, days:Array(duration).fill(null)};
}

export function calibrate(taps) {
  if (!Array.isArray(taps) || taps.length !== 4 || !taps.every(Number.isFinite)) return null;
  const gaps = taps.slice(1).map((t,i) => Math.round(t - taps[i]));
  if (!gaps.every(t => int(t,1500,20000))) return null;
  return gaps.sort((a,b) => a-b)[1];
}

// Timestamps describe browser callbacks. They cannot establish visibility or attention.
export function cueTimes(period) {
  if (!int(period,1500,20000)) throw Error('period');
  return Array.from({length:Math.ceil(minute / period)}, (_,i) => period*i);
}
export function timing(period, frames) {
  const targets = cueTimes(period);
  if (frames.length !== targets.length) throw Error('length');
  const delays = [];
  frames.forEach((t,i) => {
    if (t === null) return;
    if (!int(t,targets[i],minute-1)) throw Error('frame');
    delays.push(t-targets[i]);
  });
  delays.sort((a,b) => a-b);
  return {missing:targets.length-delays.length,
    late:delays.filter(t=>t>=period).length,
    p95:delays.length ? delays[Math.ceil(.95*delays.length)-1] : null};
}

export function reserve(plan, t, before, period) {
  const i = slot(plan,t);
  if (!int(i,0,13) || plan.days[i] !== null || !score(before) || !int(period,1500,20000))
    throw Error('unavailable');
  const days=plan.days.slice();
  days[i]={status:'interrupted', t, before, period};
  return {...plan,days};
}

export function finish(plan, i, t, elapsed, after, frames) {
  const item=plan.days[i];
  if (!item || item.status !== 'interrupted' || !score(after) ||
      !int(elapsed,minute,minute+2000) || !int(t-item.t,minute-2000,minute+120000))
    throw Error('expired');
  if (guided(plan,i)) timing(item.period,frames);
  else if (frames.length!==0) throw Error('unexpected cue');
  const days=plan.days.slice();
  days[i]={...item,status:'complete',after,frames,elapsed,submitted:t};
  return {...plan,days};
}

export function parsePlan(s, now) {
  if (typeof s !== 'string' || s.length > 40000) throw Error('size');
  const p=JSON.parse(s);
  if (p?.version!==1 || !int(p.start,19000,dayAt(now)) ||
      !Array.isArray(p.order) || p.order.length!==7 || !p.order.every(n=>n===0||n===1) ||
      ![3,4].includes(p.order.reduce((a,b)=>a+b)) || !Array.isArray(p.days) || p.days.length!==duration)
    throw Error('plan');
  let clean={version:1,start:p.start,order:p.order,days:Array(duration).fill(null)};
  p.days.forEach((r,i)=>{
    if(r===null)return;
    if(!int(r.t,0,now+2000) || slot(p,r.t)!==i)throw Error('date');
    clean=reserve(clean,r.t,r.before,r.period);
    if(r.status==='complete'){
      if(!Array.isArray(r.frames)||!int(r.submitted,0,now+2000))throw Error('incomplete');
      clean=finish(clean,i,r.submitted,r.elapsed,r.after,r.frames);
    } else if(r.status!=='interrupted')throw Error('status');
  });
  return clean;
}

export function summarize(plan) {
  const pairs=[];
  for(let i=0;i<7;i++){
    const a=plan.days[i],b=plan.days[i+7];
    if(a?.status!=='complete' || b?.status!=='complete')continue;
    const [cue,free]=guided(plan,i)?[a,b]:[b,a];
    const value=(cue.after-cue.before)-(free.after-free.before);
    const quality=timing(cue.period,cue.frames);
    pairs.push({i,value,quality});
  }
  const n=pairs.length;
  return {pairs,mean:n?pairs.reduce((s,p)=>s+p.value,0)/n:null,
    completed:plan.days.filter(x=>x?.status==='complete').length,
    interrupted:plan.days.filter(x=>x?.status==='interrupted').length};
}
