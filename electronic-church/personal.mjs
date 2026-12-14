// Personal focus for the temple. Read-only consumer of state/personal.json:
// the dashboard owns that file, this module never writes it and never invents
// numbers. Everything reported under `applied` was really scheduled or elapsed.
import fs from 'node:fs';
import path from 'node:path';

export const VERSION = 1;
export const FRESH_MS = 180_000;
export const MIN_TICK_MS = 18_000;
export const MAX_BYTES = 16_384;
const TOPICS = ['windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief'];
const MODES = ['focus', 'base'];
const SKY = ['live', 'cached', 'offline'];
const CLOUD = ['live', 'cached', 'offline'];
const MAX_FILE_MS = 2 ** 8 * 365.25 * 24 * 3600 * 1000; // beyond this Date is invalid
// Set only by p4.mjs in memory: swap of the input snapshot and of the dashboard view.
export const hooks = { snapshot: null, view: null };

const isInt = (v) => Number.isSafeInteger(v);
const isMs = (v) => isInt(v) && v >= 0 && v <= MAX_FILE_MS;
// Short human label: no digits, addresses, links or Latin letters, so a name,
// phone or e-mail typed by mistake is refused instead of being served.
const isLabel = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max &&
  !/[\d@<>/\\_\[\]{}|~^`]/.test(v) && !/[A-Za-z]/.test(v);
// tools/personal.py writes the personal number into reason as «число N» (one digit)
// or «число семь» (one Russian word). Only that exact token may carry a digit, and it
// must equal calendar.number. Every other field stays a strict label.
const NUMBER_RU = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TOKEN = /число (?:[1-9]|один|два|три|четыре|пять|шесть|семь|восемь|девять)(?![а-яё])/g;
const tokenNumber = t => { const i = NUMBER_RU.indexOf(t.slice(6)); return i < 0 ? Number(t.slice(6)) : i; };
const isReason = (v, number) => typeof v === 'string' && v.length > 0 && v.length <= 120 &&
  !/[A-Za-z@<>/\\_\[\]{}|~^`]/.test(v) &&
  [...v.matchAll(TOKEN)].every(m => tokenNumber(m[0]) === number) &&
  !/\d/.test(v.replace(TOKEN, ''));
const exactKeys = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k));

/** Strict allowlist validation. Returns null for anything unknown or untrusted. */
export function validate(raw, now = Date.now()) {
  if (!exactKeys(raw, ['v', 'at', 'mode', 'topic', 'practiceId', 'reason', 'calendar', 'memory', 'sky', 'cloud', 'boost'])) return null;
  if (raw.v !== VERSION || !isMs(raw.at) || !MODES.includes(raw.mode) || !TOPICS.includes(raw.topic)) return null;
  if (typeof raw.practiceId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(raw.practiceId)) return null;

  const c = raw.calendar;
  if (!exactKeys(c, ['moon', 'planet', 'number', 'until', 'nextFocus'])) return null;
  if (!isLabel(c.moon, 40) || !isLabel(c.planet, 40) || !isInt(c.number) || c.number < 1 || c.number > 9 ||
      !isMs(c.until) || !isMs(c.nextFocus)) return null;
  if (!isReason(raw.reason, c.number)) return null;
  const m = raw.memory;
  if (!exactKeys(m, ['days', 'choices', 'unique', 'avoided', 'style', 'score'])) return null;
  if (![m.days, m.choices, m.unique, m.avoided].every(v => isInt(v) && v >= 0 && v <= 1e9)) return null;
  if (!isLabel(m.style, 40) || typeof m.score !== 'number' || !(m.score >= 0 && m.score <= 1)) return null;
  const s = raw.sky;
  if (!exactKeys(s, ['status', 'kp', 'at']) || !SKY.includes(s.status) || !isMs(s.at) ||
      !(s.kp === null || (typeof s.kp === 'number' && s.kp >= 0 && s.kp <= 9))) return null;
  const d = raw.cloud;
  if (!exactKeys(d, ['status', 'at', 'ticks', 'slot']) || !CLOUD.includes(d.status) || !isMs(d.at) ||
      !isInt(d.ticks) || !isInt(d.slot) || d.ticks < 0 || d.slot < 0) return null;
  if (typeof raw.boost !== 'number' || !(raw.boost >= 1 && raw.boost <= 1.3)) return null;
  const copy = JSON.parse(JSON.stringify(raw));
  // `active` means: fresh, and a focus snapshot whose window has not ended yet.
  // A focus window that has ended falls back to the base rhythm even on a fresh snapshot.
  return { ...copy, active: fresh(now, raw) && inWindow(raw, now) };
}

export const fresh = (now, p) => now - p.at < FRESH_MS && now - p.at >= -60_000;
// Only an unexpired focus window is allowed to change anything; base mode is never a focus.
export const inWindow = (p, now) => p.mode !== 'focus' || now < p.calendar.until;

export function readPersonal(dir, now = Date.now()) {
  const file = path.join(dir, 'personal.json');
  let text;
  try {
    const st = fs.statSync(file);
    if (st.size > MAX_BYTES) return { status: 'invalid', personal: null };
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { status: e.code === 'ENOENT' ? 'missing' : 'invalid', personal: null };
  }
  try {
    const personal = validate(JSON.parse(text), now);
    return { status: personal ? (personal.active ? 'active' : 'inactive') : 'invalid', personal };
  } catch { return { status: 'invalid', personal: null }; }
}

/** One accelerated intermission, recorded when its timer really fired. */
export function schedule(baseMs, reading, critical, now = Date.now()) {
  const p = reading?.personal;
  const boost = reading?.status === 'active' && p && p.mode === 'focus' && fresh(now, p) && inWindow(p, now) && !critical
    ? p.boost : 1;
  // Never longer than the base: the 18s floor applies only to real accelerations
  // and is capped by baseMs, so a short test interval stays untouched when not boosted.
  // floorMs exists only on an in-memory P4 snapshot; validate() refuses extra keys in personal.json.
  const floor = p?.mode === 'focus' && Number.isSafeInteger(p.floorMs) && p.floorMs >= 8_000 ? p.floorMs : MIN_TICK_MS;
  const ms = boost === 1 ? baseMs : Math.round(Math.max(Math.min(floor, baseMs), baseMs / boost));
  return { baseMs, ms, boost, accelerated: ms < baseMs, at: now };
}

export function createPersonal({ nodeDir, practices = {}, now = () => Date.now() }) {
  // scheduledMs is what was really spent waiting; elapsedMs also includes timer drift.
  const waits = { count: 0, scheduledMs: 0, elapsedMs: 0, baseMs: 0 };
  let matches = 0;      // waves in which the selected phrase was really read
  let wanted = null;    // {riteId, offset} favored on the current tick
  let last = null;      // last scheduled intermission
  let pending = null;   // last accelerated intermission, until its timer fires
  const topics = JSON.parse(JSON.stringify(practices));
  return {
    read: () => readPersonal(nodeDir, now()),
    applied: () => ({ ...waits, waves: waits.count, matches,
      // Real net saving: base minus the time the wave actually took, never below zero.
      savedSeconds: Math.max(0, Math.round((waits.baseMs - waits.elapsedMs) / 1000)),
      tickSec: last ? Math.round(last.ms / 100) / 10 : null,
      boost: last?.boost ?? 1, active: last?.accelerated ?? false }),
    tickSec: () => last ? Math.round(last.ms / 100) / 10 : null,
    wanted: () => wanted ? { ...wanted } : null,
    scheduled: () => last ? { ...last } : null,
    /** Fresh boost on every intermission; critical pressure keeps the safe base. */
    tickDelay(baseMs, critical = false) {
      let snap = readPersonal(nodeDir, now());
      // Only the input snapshot may change; critical always keeps the safe base.
      if (hooks.snapshot) snap = hooks.snapshot(snap, Boolean(critical)) ?? snap;
      last = schedule(baseMs, snap, Boolean(critical), now());
      pending = last.accelerated ? last : null;
      return last.ms;
    },
    /** Called when the intermission timer fired; only real elapsed time is kept. */
    waited() {
      const w = pending;
      if (!w) return null;
      pending = null;
      const elapsed = now() - w.at;
      waits.count++; waits.scheduledMs += w.ms; waits.elapsedMs += elapsed; waits.baseMs += w.baseMs;
      return { ...w, elapsed };
    },
    /** Favor the selected practice only inside its own canonical corpus. */
    phraseOffset(rite) {
      const reading = readPersonal(nodeDir, now());
      const p = reading.personal;
      if (reading.status !== 'active' || rite?.origin !== 'molba-v1' || !Array.isArray(rite.phrases) || rite.phrases.length < 4) return null;
      const text = p && rite.topic === p.topic && topics[rite.topic]?.[p.practiceId];
      if (typeof text !== 'string') return null;
      const i = rite.phrases.indexOf(text);
      if (i < 0) return null;
      wanted = { riteId: rite.id ?? rite.name, offset: i };
      return i;
    },
    /** After the wave: a match only when all readings finished and the phrase was read. */
    match(rite, assignment, complete) {
      const w = wanted;
      wanted = null;
      if (!w || !complete || !assignment || w.riteId !== (rite?.id ?? rite?.name)) return false;
      const hit = assignment.indexes.some(i => i % rite.phrases.length === w.offset);
      if (hit) matches++;
      return hit;
    },
    serve(res, head = false) {
      const reading = readPersonal(nodeDir, now());
      const shown = hooks.view ? (hooks.view(reading) ?? reading.personal) : reading.personal;
      const body = JSON.stringify({ ...(shown || { v: VERSION }), active: reading.status === 'active',
        status: reading.status, now: now(), applied: this.applied() });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      return res.end(head ? undefined : body);
    },
  };
}

export function loadPractices(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}
