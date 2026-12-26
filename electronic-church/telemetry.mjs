// Explicit counter allowlist. Never serialize personal profiles or ledger entries.
import fs from 'node:fs';

const counts = ['workers', 'total_events', 'total_cycles', 'events_60s', 'corpus_size',
  'money_60s', 'money_weight', 'learned', 'learned_uses', 'ceiling', 'growth_steps', 'interval'];
const topics = ['windfall','business_offer','money_surprise','reserve','debt_relief'];
const numeric = x => Number.isSafeInteger(x) && x >= 0;
export function publicSnapshot(raw, now = Date.now()) {
  if (!raw || typeof raw.running !== 'boolean' || !Number.isFinite(raw.updated_at) ||
      raw.updated_at < 0 || counts.some(k => !numeric(raw[k])) ||
      topics.some(k=>!numeric(raw.focus?.[k])) || raw.money_60s > raw.events_60s ||
      topics.reduce((sum,key)=>sum+raw.focus[key],0) !== raw.money_60s ||
      !['fixed','limit','growing','cooldown','hold'].includes(raw.growth)) {
    return {status: 'unavailable'};
  }
  const age = now / 1000 - raw.updated_at;
  const status = !raw.running ? 'stopped' : age < -2 || age > 15 ? 'stale' : 'live';
  const safe = {status,updated_at:raw.updated_at,growth:raw.growth};
  for (const k of counts) safe[k] = raw[k];
  if(status==='live'&&numeric(raw.running_now)&&numeric(raw.resting_now)&&
    raw.running_now+raw.resting_now===raw.workers){
    safe.running_now=raw.running_now;
    safe.resting_now=raw.resting_now;
  }
  // Old producers have no pairs. Do not infer counts from historical totals.
  const g = raw.gratitude;
  if (g && numeric(g.pairs) && numeric(g.cycles) &&
      g.pairs<=raw.total_events && g.cycles<=raw.total_cycles &&
      g.cycles>=g.pairs && (g.pairs>0 || g.cycles===0)) {
    safe.gratitude={pairs:g.pairs,cycles:g.cycles};
  }
  safe.focus = Object.fromEntries(topics.map(k=>[k,raw.focus[k]]));
  if (status !== 'live') {
    for (const k of ['workers','events_60s','money_60s','focus']) safe[k] = null;
  }
  return safe;
}

export function readSwarm(file) {
  try {
    if (fs.statSync(file).size > 2048) return {status: 'unavailable'};
    return publicSnapshot(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return {status: 'unavailable'};
  }
}

export function timeSlot(ms) { return Math.floor(ms / 3600000); }
export function nextResonance(ms) { return (timeSlot(ms) + 1) * 3600000; }

export function writeJSON(file, obj) {
  const tmp = file + '.new-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj), {mode: 0o600});
  fs.renameSync(tmp, file);
}
