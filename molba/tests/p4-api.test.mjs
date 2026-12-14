// Isolated P4 checks: the stage is built into a temp folder, no live server or state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const SOURCE = process.env.MOLBA_P4_SOURCE || path.resolve(ROOT, '../electronic-church');
const HAS_SOURCE = fs.existsSync(path.join(SOURCE, 'server.mjs'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p4-'));
function stage(dest, source = SOURCE) {
  execFileSync(path.join(ROOT, '.venv/bin/python'), ['-B', path.join(ROOT, 'tools/p4_build.py'), '--dest', dest, '--source', source], { stdio: 'pipe' });
}
const load = async dir => ({
  p4: await import(pathToFileURL(path.join(dir, 'p4.mjs')).href),
  personal: await import(pathToFileURL(path.join(dir, 'personal.mjs')).href),
});
const T = 1_700_000_000_000;
const TEXT = 'Достаток приходит через спокойные и честные договоры с людьми.';
const H = { start: 1_797_165_660_000, end: 1_797_166_680_000, boost: 1.487, planet: 'Меркурий' };
const pick = (over = {}) => ({ id: 'lab-1', topic: 'windfall', text: TEXT, arm: 'Спокойствие', score: 0.8, source: 'local', ...over });
const p4 = (over = {}) => ({ v: 1, at: T, cloud: { at: T, ticks: 12, size: 5, counts: [1, 2, 3, 4, 5], best: 2, aiCalls: 0, aiOk: 0 },
  plan: { at: T, until: T + 600_000, focus: true, boost: 2, next: T + 120_000, reason: 'фоновый ритм; ближайшее окно в 15:41',
    events: [{ at: T, label: 'первая четверть' }], hours: [H] },
  lab: { at: T, choices: 9, created: 9, accepted: 6, used: 3, unique: 6, round: 2,
    strategies: [{ name: 'Календарь', trials: 4, mean: 0.5 }], picks: [pick()] }, ...over });
const write = (dir, value) => fs.writeFileSync(path.join(dir, 'p4.json'), JSON.stringify(value), { mode: 0o600 });
const rite = { id: 'windfall', origin: 'molba-v1', topic: 'windfall', phrases: ['а', 'б', 'в', 'г'] };
const assignment = { indexes: [2, 0, 3, 1], avoided: 0 };

test('build refuses existing, live and root destinations', { skip: !HAS_SOURCE }, () => {
  const dir = tmp();
  assert.throws(() => stage(ROOT), /отсутствующий/);
  assert.throws(() => stage(path.resolve(ROOT, '../electronic-church')), /отсутствующий/);
  assert.throws(() => stage(dir), /существует/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('staged P3 server carries every P4 injection and no state', { skip: !HAS_SOURCE }, async () => {
  const dest = path.join(tmp(), 'electronic-church');
  stage(dest);
  assert.equal(fs.existsSync(path.join(dest, 'state')), false);
  const server = fs.readFileSync(path.join(dest, 'server.mjs'), 'utf8');
  for (const needle of ["from './p4.mjs'", 'createP4({nodeDir,personal})', 'p4.choose(rite,assignment,size,personal.wanted())',
    'i===extra?.slot?extra:undefined', 'p4.finish(extra,results,done===size,Date.now()-began)', "'/api/p4'", "text = override.text; source = 'p4';",
    'personal.tickDelay(tickMs(),Boolean(guard?.state().critical))', 'personal.waited()']) {
    assert.equal(server.split(needle).length - 1, 1, needle);
  }
  assert.equal(server.includes('personal.match(rite,assignment,done===size&&!!assignment);'), true);
  assert.equal(fs.readFileSync(path.join(dest, 'public/index.html')).compare(fs.readFileSync(path.join(SOURCE, 'public/index.html'))), 0, 'page copied as is');
  assert.equal(fs.readFileSync(path.join(dest, 'liturgy.json')).compare(fs.readFileSync(path.join(SOURCE, 'liturgy.json'))), 0);
  execFileSync(process.execPath, ['--check', path.join(dest, 'server.mjs')]);
  // Restaging a stage reproduces every byte.
  const again = path.join(tmp(), 'again');
  stage(again, dest);
  assert.equal(fs.readFileSync(path.join(again, 'server.mjs'), 'utf8'), server);
  assert.equal(fs.readFileSync(path.join(again, 'personal.mjs'), 'utf8'), fs.readFileSync(path.join(dest, 'personal.mjs'), 'utf8'));
});

test('validation is an allowlist and texts are plain safe strings', { skip: !HAS_SOURCE }, async () => {
  const built = path.join(tmp(), 'built');
  stage(built);
  const { p4: mod } = await load(built);
  const dest = path.join(tmp(), 'node');
  fs.mkdirSync(dest);
  const ok = mod.validateP4(p4(), T + 1000);
  assert.equal(ok.lab.picks[0].text, TEXT);
  assert.equal(mod.validateP4({ ...p4(), cloud: { ...p4().cloud, coherence: 0.5, status: 'live' }, plan: { ...p4().plan, boost: 1.237, v: 1, extra: null } }, T).cloud.status, 'live', 'extra keys dropped, decimals and HH:MM accepted');
  assert.equal(mod.readP4(dest, T).status, 'missing');
  for (const bad of [null, {}, { ...p4(), v: 2 }, { ...p4(), extra: 1 }, { ...p4(), at: '1' },
    { ...p4(), cloud: { ...p4().cloud, counts: [1, 2, 3] } }, { ...p4(), cloud: { ...p4().cloud, best: 5 } }, { ...p4(), cloud: { ...p4().cloud, coherence: 1.5 } },
    { ...p4(), cloud: { ...p4().cloud, status: 'maybe' } }, { ...p4(), plan: { ...p4().plan, hours: [{ ...H, start: '10' }] } },
    { ...p4(), plan: { ...p4().plan, boost: 4 } }, { ...p4(), plan: { ...p4().plan, boost: 3.5 } },
    { ...p4(), plan: { ...p4().plan, reason: '<b>удача</b>' } }, { ...p4(), plan: { ...p4().plan, reason: 'call +375 29 111' } },
    { ...p4(), plan: { ...p4().plan, hours: [{ ...H, boost: 9 }] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ text: '<script>alert(1)</script>' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ text: 'Посмотри https://example.com сейчас же скорее' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ text: 'Звоните 29 111 22 33 прямо сейчас' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ text: 'My name is Alex and I am rich' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ topic: 'love' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ source: 'oracle' })] } },
    { ...p4(), lab: { ...p4().lab, picks: [pick({ id: '../x' })] } }]) {
    assert.equal(mod.validateP4(bad, T + 1000), null, JSON.stringify(bad).slice(0, 90));
  }
  write(dest, p4());
  assert.equal(mod.readP4(dest, T + 1000).status, 'active');
  assert.equal(mod.readP4(dest, T + 180_000).status, 'inactive', 'older than 180 s is inactive');
});

test('tickDelay: boost 1..3 with 8 s floor, critical keeps base, stale falls back to P3', { skip: !HAS_SOURCE }, async () => {
  const dest = path.join(tmp(), 'built');
  stage(dest);
  const { p4: mod, personal: pm } = await load(dest);
  let t = T;
  const dir = path.join(tmp(), 'node');
  fs.mkdirSync(dir);
  const P = pm.createPersonal({ nodeDir: dir, now: () => t });
  const P4 = mod.createP4({ nodeDir: dir, personal: P, now: () => t });
  const personal3 = { v: 1, at: T, mode: 'focus', topic: 'windfall', practiceId: 'p', reason: 'Час Юпитера',
    calendar: { moon: 'Растущая', planet: 'Юпитер', number: 7, until: T + 600_000, nextFocus: T + 600_000 },
    memory: { days: 1, choices: 1, unique: 1, avoided: 0, style: 'Спокойный', score: 0.5 },
    sky: { status: 'live', kp: 1, at: T }, cloud: { status: 'live', at: T, ticks: 1, slot: 1 }, boost: 1.2 };
  fs.writeFileSync(path.join(dir, 'personal.json'), JSON.stringify(personal3), { mode: 0o600 });
  const set4 = (focus, boost, until = t + 600_000) => write(dir, p4({ at: t, plan: { ...p4().plan, at: t, focus, boost, until, next: t + 60_000 } }));
  // No p4: pure P3 (1.2 -> 20 s)
  assert.equal(P.tickDelay(24_000), 20_000); assert.equal(P.tickSec(), 20);
  assert.equal(P.tickDelay(24_000, true), 24_000, 'critical is always the base');
  // Stale p4 falls back to P3
  write(dir, p4());
  t += 200_000;
  fs.writeFileSync(path.join(dir, 'personal.json'), JSON.stringify({ ...personal3, at: t, calendar: { ...personal3.calendar, until: t + 600_000, nextFocus: t + 600_000 } }), { mode: 0o600 });
  assert.equal(P.tickDelay(24_000), 20_000); assert.equal(P4.applied().policy, 'fallback');
  // focus 1..3, and the same boost in the background (focus=false)
  for (const focus of [true, false]) for (const [boost, ms] of [[1, 24_000], [2, 12_000], [3, 8_000], [1.2, 20_000]]) {
    t += 1000; set4(focus, boost);
    assert.equal(P.tickDelay(24_000), ms, `focus ${focus} boost ${boost}`);
    assert.equal(P.tickSec(), ms / 1000); assert.equal(P4.applied().policy, focus ? 'focus' : 'normal');
    assert.equal(P4.applied().throttled, false);
    assert.equal(P.tickDelay(24_000, true), 24_000, `boost ${boost} critical`);
    assert.equal(P4.applied().throttled, true); assert.equal(P4.applied().policy, 'base');
  }
  t += 1000; set4(false, 1.237, t - 1);
  assert.equal(P.tickDelay(24_000), 20_000, 'expired window');
  // Dashboard compatibility: mode, boost, until, nextFocus and reason follow P4, the rest stays P3.
  const res = { body: null, headers: null, writeHead(s, h) { this.headers = h; }, end(b) { this.body = b; } };
  t += 1000; set4(true, 3, t + 300_000);
  P.serve(res);
  const shown = JSON.parse(res.body);
  assert.equal(shown.mode, 'focus'); assert.equal(shown.boost, 3); assert.equal(shown.calendar.until, t + 300_000);
  assert.equal(shown.calendar.nextFocus, t + 60_000); assert.equal(shown.reason, 'фоновый ритм; ближайшее окно в 15:41');
  assert.equal(shown.topic, 'windfall'); assert.equal(shown.memory.choices, 1); assert.equal(shown.v, 1);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('a real p4_cycle --offline result validates and drives the module', { skip: !HAS_SOURCE }, async (t) => {
  const dir = path.join(tmp(), 'state');
  fs.mkdirSync(dir);
  let out;
  try { out = execFileSync(path.join(ROOT, '.venv/bin/python'), ['-B', path.join(ROOT, 'tools/p4_cycle.py'), '--offline', '--state-dir', dir], { stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { t.skip(`p4_cycle --offline failed: ${String(e.stderr).trim().split('\n').pop()}`); return; }
  assert.match(out.toString(), / offline /);
  const built = path.join(tmp(), 'built');
  stage(built);
  const { p4: mod, personal: pm } = await load(built);
  const now = Date.now();
  const reading = mod.readP4(dir, now);
  assert.equal(reading.status, 'active', fs.readFileSync(path.join(dir, 'p4.json'), 'utf8').slice(0, 200));
  assert.equal(reading.p4.cloud.status, 'offline'); assert.equal(reading.p4.plan.hours.length <= 48, true);
  const P = pm.createPersonal({ nodeDir: dir, now: () => now });
  const P4 = mod.createP4({ nodeDir: dir, personal: P, now: () => now });
  assert.equal(P.tickDelay(24_000), Math.round(24_000 / reading.p4.plan.boost));
  assert.ok(P.tickSec() >= 8 && P.tickSec() <= 24);
  const res = { body: null, writeHead() {}, end(b) { this.body = b; } };
  P4.serve(res);
  const api = JSON.parse(res.body);
  assert.deepEqual(Object.keys(api).sort(), ['applied', 'at', 'cloud', 'lab', 'lastText', 'now', 'plan', 'status', 'tickSec', 'v']);
  assert.equal(api.applied.tickSec, P.tickSec()); assert.equal(api.tickSec, P.tickSec()); assert.equal(api.lastText, null); assert.equal(api.applied.lastText, ''); assert.equal(api.applied.baseMs, 24_000);
  const rite4 = { id: 'x', origin: 'molba-v1', topic: reading.p4.lab.picks[0].topic, phrases: ['а', 'б', 'в', 'г'] };
  const extra = P4.choose(rite4, assignment, 4);
  assert.ok(extra && extra.text.length >= 12);
});
test('one lab text in a four-reading wave, no duplicate id per minute, journal after finish', { skip: !HAS_SOURCE }, async () => {
  const dir = path.join(tmp(), 'node');
  fs.mkdirSync(dir);
  const built = path.join(tmp(), 'built');
  stage(built);
  const { p4: mod, personal: pm } = await load(built);
  let t = T;
  const write4 = () => write(dir, p4({ at: t, lab: { ...p4().lab, picks: [pick(), pick({ id: 'lab-2', text: 'Резерв хранит спокойствие дома и даёт свободу в решениях.', score: 0.5 }),
    pick({ id: 'lab-3', topic: 'reserve', text: 'Свобода от долгов начинается с малого и постоянного шага.' })] } }));
  write4();
  const P = pm.createPersonal({ nodeDir: dir, now: () => t });
  const P4 = mod.createP4({ nodeDir: dir, personal: P, now: () => t });
  P.tickDelay(24_000);
  assert.equal(P4.applied().waves, 0);
  assert.equal(P4.choose({ ...rite, origin: 'x' }, assignment, 4), null, 'not financial');
  assert.equal(P4.choose(rite, null, 4), null, 'no assignment');
  assert.equal(P4.choose(rite, assignment, 27), null, 'japa');
  const results = ok => [0, 1, 2, 3].map(i => ok ? { status: 'fulfilled', value: true } : { status: 'rejected' });
  const seen = [];
  for (let i = 0; i < 2; i++) {
    t += 1000;
    const e = P4.choose(rite, assignment, 4);
    assert.ok(e && e.topic === 'windfall' && !seen.includes(e.id), `unique id ${i}`); seen.push(e.id);
    assert.ok(P4.finish(e, results(true), true, 3200));
  }
  assert.equal(P4.choose(rite, assignment, 4), null, 'both windfall ids used within a minute');
  t += 60_001; write4();
  // the P3 selected position is never the lab slot
  const e = P4.choose(rite, assignment, 4, { riteId: 'windfall', offset: 0 });
  assert.notEqual(assignment.indexes[e.slot] % 4, 0);
  assert.equal(P4.finish(e, results(false), false, 900), false, 'incomplete wave is not a match');
  const r = P4.choose({ ...rite, topic: 'reserve' }, assignment, 4);
  assert.equal(r.id, 'lab-3', 'same topic only');
  assert.equal(P4.choose({ ...rite, topic: 'reserve' }, assignment, 4), null, 'an id is never picked twice in a minute');
  assert.ok(P4.finish(r, results(true), true, 10));
  const applied = P4.applied();
  assert.equal(applied.waves, 4); assert.equal(applied.completed, 3); assert.equal(applied.matched, 3); assert.equal(applied.baseMs, 24_000);
  assert.equal(applied.waitMs, 12_000, 'the intermission really scheduled (P4 boost 2)'); assert.equal(applied.tickSec, 12);
  const log = path.join(dir, 'p4-events.jsonl');
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(lines.length, 4);
  assert.equal(new Set(lines.map(l => l.key)).size, 4);
  assert.deepEqual(Object.keys(lines[0]).sort(), ['at', 'elapsedMs', 'id', 'key', 'ok', 'topic', 'waitMs']);
  assert.equal(lines[0].waitMs, 12_000); assert.equal(lines[0].elapsedMs, 3200);
  assert.equal(fs.statSync(log).mode & 0o777, 0o600);
  const res = { body: null, writeHead() {}, end(b) { this.body = b; } };
  P4.serve(res);
  const api = JSON.parse(res.body);
  assert.equal(api.applied.waves, 4); assert.equal(api.applied.lastText, 'Свобода от долгов начинается с малого и постоянного шага.');
  assert.equal(api.cloud.counts.length, 5);
  assert.equal(fs.existsSync(path.join(dir, 'p4-events.1.jsonl')), false);
  // rotation at 512K
  fs.writeFileSync(log, 'x'.repeat(512 * 1024));
  t += 60_001; write4();
  P4.finish(P4.choose({ ...rite, topic: 'reserve' }, assignment, 4), results(true), true, 1);
  assert.equal(fs.statSync(log).size < 400, true); assert.equal(fs.existsSync(path.join(dir, 'p4-events.1.jsonl')), true);
  assert.equal(fs.statSync(log).mode & 0o777, 0o600);
});
