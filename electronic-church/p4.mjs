// P4 over P3. Read-only consumer of state/p4.json and nodeDir/p4-events.jsonl is the
// only file ever written (after a finished wave). Everything under `applied` was
// really scheduled, read or elapsed. No names, no personal data, no HTML handling:
// strings are plain UTF-8 text and are refused when they carry markup or addresses.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { hooks, FRESH_MS as P3_FRESH_MS } from './personal.mjs';

export const VERSION = 1;
export const FRESH_MS = 180_000;
export const MIN_TICK_MS = 8_000;      // P4 focus floor; P3 keeps its own 18 s
export const BASE_TICK_MS = 24_000;    // last baseline when nothing was scheduled yet
export const DUPLICATE_MS = 60_000;    // one lab id is read at most once a minute
export const MAX_BYTES = 262_144;
export const LOG_NAME = 'p4-events.jsonl';
export const LOG_LIMIT = 512 * 1024;
export const TOPICS = ['windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief'];
const SOURCES = ['local', 'cloud', 'hybrid'];
const MAX_FILE_MS = 2 ** 8 * 365.25 * 24 * 3600 * 1000;

const isInt = v => Number.isSafeInteger(v);
const isMs = v => isInt(v) && v >= 0 && v <= MAX_FILE_MS;
const count = (v, max = 1e12) => isInt(v) && v >= 0 && v <= max;
const exactKeys = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
// Russian words, optionally with a time, a decimal or a semicolon: never markup,
// addresses, Latin letters, quotes or control characters.
const words = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max &&
  !/[A-Za-z@<>\\_"'`^~|[\]{}]/.test(v) && !/\/{2}|\/\S|https?|www|\.\S+\.\S+/i.test(v) && !/\d{5,}/.test(v) &&
  !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\ufeff]/.test(v);
// Standalone entry points share these rules. test_audit_direction checks parity.
const invertedGoal = new RegExp(
  '(?:^| )не (?:(?:хочу|желаю|буду|планирую|собираюсь) (?:[а-я]+ ){0,2})?(?:накоп(?:ить|лю)|коп(?:ить|лю|им)|откл(?:адыва(?:ть|ю|ем)|ожу)|сбер(?:егать|егаю|егаем|ечь|егу)|пополн(?:ять|яю|яем|ить|ю)|погаш(?:ать|аю|аем|у)|погасить|выплачива(?:ть|ю|ем)|зарабатыва(?:ть|ю|ем)|получа(?:ть|ю|ем))(?: |$)' +
  '|(?:^| )(?:мой |мои |наши? )?(?:долг|долги|долговая нагрузка) (?:снова |только |все )?(?:растет|растут|росли|рос|росла|увеличива(?:ется|ются|лись|лся)|удваива(?:ется|ются))(?: |$)' +
  '|(?:^| )(?:я )?(?:наращиваю|увеличиваю|умножаю|коплю) (?:свои |новые )?долги(?: |$)', 'u');
function reversedGoal(text) {
  const plain = text.toLowerCase().replaceAll('ё', 'е').replace(/[^а-я]+/gu, ' ').trim();
  return invertedGoal.test(plain);
}

// A lab text: readable sentence, no markup or control characters, no address or phone-like digits.
export const safeText = v => typeof v === 'string' && v.trim().length >= 12 && v.length <= 400 && !reversedGoal(v) &&
  !/[A-Za-z@<>\\_"'`^~|[\]{}]/.test(v) && !/\/{2}|\/\S|https?|www|\.\S+\.\S+/i.test(v) && !/\d{3,}/.test(v) &&
  !/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\u202a-\u202e\ufeff]/.test(v);
const hasKeys = (o, keys) => !!o && typeof o === 'object' && !Array.isArray(o) && keys.every(k => Object.hasOwn(o, k));
const isBoost = v => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 3;

/** Strict allowlist validation. Returns a copy holding only the known keys, or null. */
export function validateP4(raw, now = Date.now()) {
  if (!exactKeys(raw, ['v', 'at', 'cloud', 'plan', 'lab'])) return null;
  if (raw.v !== VERSION || !isMs(raw.at)) return null;
  const c = raw.cloud;
  if (!hasKeys(c, ['at', 'ticks', 'size', 'counts', 'best', 'aiCalls', 'aiOk']) || !isMs(c.at) ||
      !count(c.ticks) || !count(c.size) || !count(c.aiCalls) || !count(c.aiOk) ||
      !Array.isArray(c.counts) || c.counts.length !== 5 || !c.counts.every(n => count(n)) ||
      !isInt(c.best) || c.best < 0 || c.best > 4) return null;
  const cloud = { at: c.at, ticks: c.ticks, size: c.size, counts: [...c.counts], best: c.best, aiCalls: c.aiCalls, aiOk: c.aiOk };
  if (Object.hasOwn(c, 'coherence')) {
    if (typeof c.coherence !== 'number' || !Number.isFinite(c.coherence) || c.coherence < 0 || c.coherence > 1) return null;
    cloud.coherence = c.coherence;
  }
  if (Object.hasOwn(c, 'status')) {
    if (!['live', 'cached', 'offline'].includes(c.status)) return null;
    cloud.status = c.status;
  }
  const p = raw.plan;
  if (!hasKeys(p, ['at', 'until', 'focus', 'boost', 'next', 'reason', 'events', 'hours']) ||
      !isMs(p.at) || !isMs(p.until) || !isMs(p.next) || typeof p.focus !== 'boolean' ||
      !isBoost(p.boost) || !words(p.reason, 160)) return null;
  if (!Array.isArray(p.events) || p.events.length > 60) return null;
  const events = [];
  for (const e of p.events) {
    if (!hasKeys(e, ['at', 'label']) || !isMs(e.at) || !words(e.label, 80)) return null;
    events.push({ at: e.at, label: e.label });
  }
  if (!Array.isArray(p.hours) || p.hours.length > 48) return null;
  const hours = [];  // start and end are epoch milliseconds
  for (const h of p.hours) {
    if (!hasKeys(h, ['start', 'end', 'boost', 'planet']) || !isMs(h.start) || !isMs(h.end) || !isBoost(h.boost) || !words(h.planet, 40)) return null;
    hours.push({ start: h.start, end: h.end, boost: h.boost, planet: h.planet });
  }
  const l = raw.lab;
  if (!hasKeys(l, ['at', 'choices', 'created', 'accepted', 'used', 'unique', 'round', 'strategies', 'picks']) ||
      !isMs(l.at) || !['choices', 'created', 'accepted', 'used', 'unique', 'round'].every(k => count(l[k]))) return null;
  if (!Array.isArray(l.strategies) || l.strategies.length > 30) return null;
  const strategies = [];
  for (const s of l.strategies) {
    if (!hasKeys(s, ['name', 'trials', 'mean']) || !words(s.name, 60) || !count(s.trials) ||
        typeof s.mean !== 'number' || !Number.isFinite(s.mean)) return null;
    strategies.push({ name: s.name, trials: s.trials, mean: s.mean });
  }
  if (!Array.isArray(l.picks) || l.picks.length > 500) return null;
  const picks = [];
  for (const k of l.picks) {
    if (!hasKeys(k, ['id', 'topic', 'text', 'arm', 'score', 'source']) ||
        typeof k.id !== 'string' || !ID.test(k.id) || !TOPICS.includes(k.topic) || !safeText(k.text) ||
        !words(k.arm, 40) || typeof k.score !== 'number' || !Number.isFinite(k.score) || !SOURCES.includes(k.source)) return null;
    picks.push({ id: k.id, topic: k.topic, text: k.text, arm: k.arm, score: k.score, source: k.source });
  }
  return { v: VERSION, at: raw.at, cloud,
    plan: { at: p.at, until: p.until, focus: p.focus, boost: p.boost, next: p.next, reason: p.reason, events, hours },
    lab: { at: l.at, choices: l.choices, created: l.created, accepted: l.accepted, used: l.used, unique: l.unique,
      round: l.round, strategies, picks } };
}

export const freshP4 = (now, p) => now - p.at < FRESH_MS && now - p.at >= -60_000;

export function readP4(dir, now = Date.now()) {
  const file = path.join(dir, 'p4.json');
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_BYTES) return { status: 'invalid', p4: null };
    const p4 = validateP4(JSON.parse(fs.readFileSync(file, 'utf8')), now);
    return { status: p4 ? (freshP4(now, p4) ? 'active' : 'inactive') : 'invalid', p4 };
  } catch (e) {
    return { status: e.code === 'ENOENT' ? 'missing' : 'invalid', p4: null };
  }
}

export function createP4({ nodeDir, personal = null, now = () => Date.now() }) {
  const state = { waves: 0, completed: 0, matched: 0, at: 0, waitMs: 0, baseMs: BASE_TICK_MS, policy: 'base', throttled: false };
  let lastText = null;
  let cursor = 0;               // rotating first slot, so the lab reading moves around the wave
  const used = new Map();       // lab id -> time of last use
  const file = path.join(nodeDir, LOG_NAME);
  const read = () => readP4(nodeDir, now());

  /** Only the input snapshot is swapped. Critical keeps the P3 safe base untouched. */
  hooks.snapshot = (snap, critical) => {
    if (critical) { state.policy = 'base'; state.throttled = true; return snap; }
    state.throttled = false;
    const r = read();
    const plan = r.p4?.plan;
    if (r.status === 'active' && plan.until > now()) {
      // P4 tempo applies in the background (focus=false) as well; mode is only the P3 switch.
      state.policy = plan.focus ? 'focus' : 'normal';
      return { status: 'active', personal: { ...(snap?.personal ?? {}), at: r.p4.at, mode: 'focus',
        boost: plan.boost, floorMs: MIN_TICK_MS, calendar: { ...(snap?.personal?.calendar ?? {}), until: plan.until } } };
    }
    state.policy = 'fallback';
    return snap;
  };
  // Compatibility for the P3 page: only mode, boost, until and nextFocus change.
  hooks.view = reading => {
    const r = read();
    const p = reading?.personal;
    if (r.status !== 'active' || !p || r.p4.plan.until <= now()) return null;
    return { ...p, mode: r.p4.plan.focus ? 'focus' : 'base', boost: r.p4.plan.boost, reason: r.p4.plan.reason,
      calendar: { ...p.calendar, until: r.p4.plan.until, nextFocus: r.p4.plan.next } };
  };

  return {
    read,
    applied: () => ({ at: state.at, waves: state.waves, completed: state.completed, matched: state.matched,
      waitMs: state.waitMs, baseMs: state.baseMs, policy: state.policy, throttled: state.throttled,
      tickSec: personal?.tickSec?.() ?? (state.waitMs ? Math.round(state.waitMs / 100) / 10 : Math.round(BASE_TICK_MS / 100) / 10),
      lastText: lastText?.text ?? '' }),
    tickSec: () => personal?.tickSec?.() ?? (state.waitMs ? Math.round(state.waitMs / 100) / 10 : Math.round(BASE_TICK_MS / 100) / 10),
    /** One lab text for a real four-reading financial wave, never on the P3 selected position. */
    choose(rite, assignment, size, wanted = null) {
      const r = read();
      if (r.status !== 'active' || rite?.origin !== 'molba-v1' || size !== 4 || !Array.isArray(rite.phrases)) return null;
      const len = rite.phrases.length;
      if (len < 4 || !assignment || !Array.isArray(assignment.indexes) || assignment.indexes.length !== size) return null;
      const t = now();
      for (const [id, at] of used) if (t - at >= DUPLICATE_MS) used.delete(id);
      const picks = r.p4.lab.picks.filter(k => k.topic === rite.topic && safeText(k.text) && !rite.phrases.includes(k.text) && !used.has(k.id));
      if (!picks.length) return null;
      picks.sort((a, b) => (used.get(a.id) ?? -1) - (used.get(b.id) ?? -1) || b.score - a.score);
      const pick = picks[0];
      const pos = i => ((i % len) + len) % len;
      const keep = wanted && wanted.riteId === (rite.id ?? rite.name) ? pos(wanted.offset) : null;
      for (let k = 0; k < size; k++) {
        const slot = (cursor + k) % size;
        if (!isInt(assignment.indexes[slot]) || (keep !== null && pos(assignment.indexes[slot]) === keep)) continue;
        cursor = (slot + 1) % size;
        used.set(pick.id, t);
        return { slot, id: pick.id, topic: pick.topic, text: pick.text, at: t,
          key: `${t.toString(36)}-${pick.id}-${crypto.randomBytes(4).toString('hex')}` };
      }
      return null;
    },
    /** After the whole wave: counters and one journal line, only now. */
    finish(extra, results, complete, elapsedMs) {
      if (!extra) return null;
      const t = now();
      const ok = complete && results?.[extra.slot]?.status === 'fulfilled' && results[extra.slot].value === true;
      const wait = personal?.scheduled?.() ?? null;
      state.waves++; state.at = t;
      if (complete) state.completed++;
      if (ok) { state.matched++; lastText = { id: extra.id, topic: extra.topic, text: extra.text, at: extra.at, slot: extra.slot }; }
      if (wait && wait.at <= extra.at && extra.at - wait.at < 120_000) { state.waitMs = wait.ms; state.baseMs = wait.baseMs; }
      const line = JSON.stringify({ key: extra.key, at: t, id: extra.id, topic: extra.topic, ok,
        waitMs: wait?.ms ?? 0, elapsedMs: isInt(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0 }) + '\n';
      try { append(line); } catch { /* the journal never breaks a rite */ }
      return ok;
    },
    serve(res, head = false) {
      const r = read();
      const body = JSON.stringify({ v: VERSION, ...(r.status === 'active' ? r.p4 : {}), status: r.status, now: now(),
        tickSec: this.tickSec(), lastText, applied: this.applied() });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(head ? undefined : body);
    },
  };

  function append(line) {
    let size = 0;
    try { size = fs.statSync(file).size; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (size + Buffer.byteLength(line) > LOG_LIMIT) {
      fs.renameSync(file, `${file.replace(/\.jsonl$/, '')}.1.jsonl`);
    }
    fs.appendFileSync(file, line, { mode: 0o600 });
    fs.chmodSync(file, 0o600);
  }
}
