// Isolated checks of the personal focus: no live server, no live state, temp dirs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPersonal, validate, readPersonal, schedule, fresh, inWindow, FRESH_MS, MIN_TICK_MS } from '../panel/personal.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const personal = (over = {}) => ({ v: 1, at: 1_000_000, mode: 'focus', topic: 'windfall', practiceId: 'prosper-sky',
  reason: 'Лёгкие деньги', calendar: { moon: 'Растущая', planet: 'Юпитер', number: 7, until: 8e12, nextFocus: 8e12 },
  memory: { days: 3, choices: 4, unique: 2, avoided: 1, style: 'Спокойный', score: 0.5 },
  sky: { status: 'live', kp: 2, at: 1_000_000 }, cloud: { status: 'cached', at: 1_000_000, ticks: 12, slot: 3 }, boost: 1.2, ...over });
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'personal-')); }
function write(dir, value) { fs.writeFileSync(path.join(dir, 'personal.json'), JSON.stringify(value), { mode: 0o600 }); }
const practices = { windfall: { 'prosper-sky': 'Небо даёт легко' }, reserve: {} };
const rite = { origin: 'molba-v1', topic: 'windfall', phrases: ['а', 'б', 'в', 'г', 'Небо даёт легко'] };

test('allowlisted state validates and unknown keys are refused', () => {
  const ok = validate(personal(), 1_000_500);
  assert.equal(ok.active, true);
  assert.equal(ok.boost, 1.2);
  assert.equal(inWindow(ok, 1_000_500), true);
  assert.equal(validate({ ...personal(), reason: 'Час Юпитер · число 7 · фокус-окно' }, 1_000_500).reason, 'Час Юпитер · число 7 · фокус-окно');
  assert.equal(validate({ ...personal(), reason: 'час Юпитер · число семь · фоновый ритм' }, 1_000_500).calendar.number, 7);
  const expired = validate({ ...personal(), calendar: { ...personal().calendar, until: 900_000 } }, 1_000_000);
  assert.equal(expired.active, false, 'expired window');
  assert.equal(inWindow(expired, 1_000_000), false);
  const base = validate({ ...personal(), mode: 'base', calendar: { ...personal().calendar, until: 900_000 } }, 1_000_000);
  assert.equal(base.active, true, 'base has no window');
  assert.equal(inWindow(base, 1_000_000), true);
  for (const bad of [{ ...personal(), name: 'Александр' }, { ...personal(), email: 'a@b.c' },
    { ...personal(), v: 2 }, { ...personal(), topic: 'love' }, { ...personal(), boost: 1.31 }, { ...personal(), boost: 0.99 },
    { ...personal(), mode: 'turbo' }, { ...personal(), reason: 'Позвони 89151234567' }, { ...personal(), reason: '' },
    { ...personal(), reason: 'число 8' }, { ...personal(), reason: 'число 77' }, { ...personal(), reason: '7 окон' },
    { ...personal(), reason: 'число 5' },     { ...personal(), moon: 'Луна 5' },
    { ...personal(), memory: { ...personal().memory, score: 1.2 } }, { ...personal(), calendar: { ...personal().calendar, number: 10 } },
    { ...personal(), sky: { ...personal().sky, kp: '2' } }, { ...personal(), calendar: { ...personal().calendar, extra: 1 } }]) {
    assert.equal(validate(bad, 1_000_500), null, JSON.stringify(bad).slice(0, 60));
  }
});

test('state older than 180s is stale, future or damaged files are inactive', () => {
  assert.equal(validate(personal(), 1_000_000 + FRESH_MS).active, false);
  assert.equal(validate(personal(), 1_000_000 + FRESH_MS - 1).active, true);
  assert.equal(validate(personal({ at: 9e15 }), 9e15), null);
  const dir = tmp();
  assert.equal(readPersonal(dir).status, 'missing');
  write(dir, personal({ at: Date.now() - FRESH_MS }));
  assert.equal(readPersonal(dir).status, 'inactive');
  fs.writeFileSync(path.join(dir, 'personal.json'), '{"v":1,');
  assert.equal(readPersonal(dir).status, 'invalid');
  fs.writeFileSync(path.join(dir, 'personal.json'), 'x'.repeat(16385));
  assert.equal(readPersonal(dir).status, 'invalid');
  write(dir, personal({ at: Date.now() }));
  assert.equal(readPersonal(dir).status, 'active');
  fs.rmSync(dir, { recursive: true });
});

test('delay uses a fresh boost only for focus, keeps 18s floor and yields to pressure', () => {
  let now = 1_000_000;
  const dir = tmp();
  const p = createPersonal({ nodeDir: dir, practices, now: () => now });
  assert.equal(p.tickDelay(24_000), 24_000, 'no file: base delay');
  assert.equal(p.tickSec(), 24);
  write(dir, personal({ at: now, boost: 1.3 }));
  assert.equal(p.tickDelay(24_000), Math.round(24_000 / 1.3));
  assert.equal(p.tickSec(), 18.5);
  assert.equal(p.tickDelay(24_000, true), 24_000, 'critical keeps the safe base');
  write(dir, personal({ at: now, boost: 1.3, mode: 'base' }));
  assert.equal(p.tickDelay(24_000), 24_000, 'base mode is never accelerated');
  write(dir, personal({ at: now - FRESH_MS, boost: 1.3 }));
  assert.equal(p.tickDelay(24_000), 24_000, 'stale profile is ignored');
  write(dir, personal({ at: now, boost: 1.3, calendar: { ...personal().calendar, until: now } }));
  assert.equal(p.tickDelay(24_000), 24_000, 'fresh profile with an expired focus window keeps base');
  write(dir, personal({ at: now, boost: 1.3 }));
  write(dir, personal({ at: now, boost: 1.3 }));
  assert.equal(p.tickDelay(10_000), 10_000, 'floor never lengthens a short base interval');
  assert.equal(p.tickDelay(280, true), 280, 'pressure: exact base');
  write(dir, personal({ at: Date.now() - FRESH_MS, boost: 1.3 }));
  assert.equal(p.tickDelay(450), 450, 'no active profile: exact base');
  write(dir, personal({ at: now, boost: 1.3 }));
  assert.equal(p.tickDelay(25_000) % 1, 0, 'integer ms');
  fs.rmSync(dir, { recursive: true });
});

test('only accelerated waits that really elapsed are recorded', () => {
  let now = 0;
  const dir = tmp();
  const p = createPersonal({ nodeDir: dir, practices, now: () => now });
  p.tickDelay(24_000); now += 24_000; assert.equal(p.waited(), null, 'base wait is not a saving');
  assert.equal(p.applied().waves, 0);
  write(dir, personal({ at: 0, boost: 1.3 }));
  p.tickDelay(26_000); now += 19_000; p.waited(); p.waited();
  const a = p.applied();
  assert.deepEqual([a.waves, a.scheduledMs, a.elapsedMs, a.savedSeconds, a.tickSec], [1, 20_000, 19_000, 7, 20]);
  p.tickDelay(26_000); now += 40_000; p.waited();
  assert.equal(p.applied().waves, 2);
  assert.equal(p.applied().savedSeconds, 0, 'a slow wave never makes the saving negative: 46s base, 59s real');
  fs.rmSync(dir, { recursive: true });
});

test('the practice is favored only inside its own canonical corpus and never off-topic', () => {
  const dir = tmp();
  const p = createPersonal({ nodeDir: dir, practices });
  assert.equal(p.phraseOffset(rite), null, 'no active profile: no change');
  write(dir, personal({ at: Date.now() }));
  assert.equal(p.phraseOffset(rite), 4);
  assert.equal(p.phraseOffset({ ...rite, topic: 'reserve', phrases: ['а', 'б', 'в', 'г', 'Небо даёт легко'] }), null);
  assert.equal(p.phraseOffset({ ...rite, origin: 'default' }), null);
  assert.equal(p.phraseOffset({ ...rite, phrases: ['а', 'б', 'в', 'г'] }), null);
  assert.equal(p.phraseOffset({ ...rite, phrases: ['а', 'б', 'в', 'Небо даёт легко'] }), 3, 'last position still falls into the wrapping wave');
  fs.rmSync(dir, { recursive: true });
});

test('GET /api/personal answers with the validated state and real applied stats', () => {
  const dir = tmp();
  write(dir, personal({ at: Date.now() }));
  const p = createPersonal({ nodeDir: dir, practices });
  const get = (head = false) => { const r = { code: 0, body: null, headers: null,
    writeHead(c, h) { this.code = c; this.headers = h; }, end(b) { this.body = b; } };
    p.serve(r, head); return r; };
  const res = get();
  assert.equal(res.code, 200);
  assert.match(res.headers['content-type'], /application\/json/);
  const body = JSON.parse(res.body);
  assert.equal(body.active, true);
  assert.equal(body.topic, 'windfall');
  assert.equal(body.practiceId, 'prosper-sky');
  assert.equal(body.memory.score, 0.5);
  assert.equal(body.applied.waves, 0);
  assert.equal(body.applied.savedSeconds, 0);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(get(true).body, undefined);
  fs.rmSync(dir, { recursive: true });
});

test('schedule is a pure function of base, reading and pressure', () => {
  const reading = { status: 'active', personal: validate(personal({ boost: 1.25, at: 0 }), 5) };
  assert.deepEqual(schedule(25_000, reading, false, 5), { baseMs: 25_000, ms: 20_000, boost: 1.25, accelerated: true, at: 5 });
  assert.equal(schedule(25_000, reading, true).ms, 25_000);
  const late = validate(personal({ boost: 1.25, at: 4 }), 6);
  assert.equal(schedule(25_000, { status: 'active', personal: late }, false, late.calendar.until).boost, 1, 'expired window keeps base');
  assert.equal(schedule(25_000, { status: 'invalid' }).ms, 25_000);
});

test('build: stage is reproducible and the live temple is untouched', async () => {
  const { execFileSync } = await import('node:child_process');
  const os2 = await import('node:os');
  const original = path.resolve(ROOT, '..', '..', 'electronic-church');
  const before = fs.readdirSync(original).sort();
  const liveHash = (await import('node:crypto')).createHash('sha256').update(fs.readFileSync(path.join(original, 'server.mjs'))).digest('hex');
  const a = fs.mkdtempSync(path.join(os2.tmpdir(), 'stage-')), b = fs.mkdtempSync(path.join(os2.tmpdir(), 'stage-'));
  const tool = path.resolve(ROOT, '..', 'tools/personal_build.py');
  const args = ['--dest', path.join(a, 'stage')];
  if (!fs.existsSync(path.join(ROOT, 'panel/personal.js'))) args.push('--partial');
  execFileSync('python3', [tool, ...args], { stdio: 'pipe' });
  execFileSync('python3', [tool, '--dest', path.join(b, 'stage'), ...(args.includes('--partial') ? ['--partial'] : [])], { stdio: 'pipe' });
  for (const name of ['server.mjs', 'liturgy.json', 'personal.mjs', 'personal-practices.json', 'public/index.html']) {
    assert.deepEqual(fs.readFileSync(path.join(a, 'stage', name)), fs.readFileSync(path.join(b, 'stage', name)), name);
  }
  const server = fs.readFileSync(path.join(a, 'stage/server.mjs'), 'utf8');
  assert.equal((server.match(/personal\./g) || []).length >= 5, true);
  assert.ok(server.includes("pathname === '/api/personal')") && server.includes('personal.tickDelay(tickMs(),Boolean(guard?.state().critical))'));
  assert.ok(server.includes('const offset = personal.phraseOffset(rite) ?? plan?.first ?? randomOffset;'));
  assert.ok(server.includes('personal.match(rite,assignment,done===size&&!!assignment);'));
  assert.ok(!fs.existsSync(path.join(a, 'stage/state')), 'state is never staged');
  assert.deepEqual(fs.readdirSync(original).sort(), before);
  assert.equal((await import('node:crypto')).createHash('sha256').update(fs.readFileSync(path.join(original, 'server.mjs'))).digest('hex'), liveHash);
  assert.throws(() => execFileSync('python3', [tool, '--dest', path.join(a, 'stage')], { stdio: 'pipe' }), /не пуст|not empty/);
  const again = path.join(a, 'again');
  execFileSync('python3', [tool, '--dest', again, '--source', path.join(a, 'stage'), ...(args.includes('--partial') ? ['--partial'] : [])], { stdio: 'pipe' });
  for (const name of ['server.mjs', 'public/index.html', 'personal-practices.json', 'liturgy.json']) {
    assert.deepEqual(fs.readFileSync(path.join(again, name)), fs.readFileSync(path.join(a, 'stage', name)), 'rebuilt after deploy: ' + name);
  }
  for (const name of ['conductor.mjs', 'city.mjs']) {
    assert.deepEqual(fs.readFileSync(path.join(again, name)), fs.readFileSync(path.join(original, name)), 'site module kept from source: ' + name);
  }
  assert.ok(!fs.existsSync(path.join(again, 'server.mjs.orig')));
  const mixed = fs.readFileSync(path.join(a, 'stage/server.mjs'), 'utf8').replace('personal.waited();', '');
  fs.writeFileSync(path.join(a, 'mixed.mjs'), mixed);
  assert.throws(() => execFileSync('python3', [tool, '--dest', path.join(a, 'm'), '--source', path.join(a, 'x')], { stdio: 'pipe' }));
  execFileSync('node', ['--check', path.join(a, 'stage/server.mjs')]);
  execFileSync('node', ['--check', path.join(a, 'stage/personal.mjs')]);
  fs.rmSync(a, { recursive: true }); fs.rmSync(b, { recursive: true });
});

test('a real snapshot written by tools/personal.py into a temporary state passes the allowlist', async () => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const project = path.resolve(ROOT, '..');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'personal-state-'));
  try {
    fs.writeFileSync(path.join(dir, 'profile.json'), JSON.stringify({ people: { alex: { life_path: 7 } } }));
    // The private prosperity.json is deliberately absent in a clean checkout.
    const out = spawnSync(process.env.PYTHON || 'python3', ['-c', [
      'from tools import personal as p',
      'import sys',
      'd=p.Path(sys.argv[1])',
      "sample=p.read_json(p.ROOT.parent/'examples/spells/demo.json')",
      "p.write_private(d/'personal.json',p.build(d,p.datetime.now(p.ZoneInfo(p.TZ)),corpus=sample))"
    ].join('\n'), dir], { cwd: project, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'personal.json'), 'utf8'));
    assert.match(raw.reason, /число (?:[1-9]|один|два|три|четыре|пять|шесть|семь|восемь|девять)/);
    const now = raw.at;
    const ok = validate(raw, now);
    assert.ok(ok, 'python snapshot is accepted');
    assert.equal(ok.active, true);
    assert.equal(inWindow(ok, now), true, 'the window is open while it is written');
    if (raw.mode === 'focus') assert.equal(validate(raw, raw.calendar.until).active, false, 'a focus window ends at calendar.until');
    const p = createPersonal({ nodeDir: dir, practices, now: () => now });
    assert.equal(p.read().status, 'active');
    assert.equal(p.tickDelay(24_000) < 24_000, raw.mode === 'focus' && raw.boost > 1);
    assert.equal(execFileSync('node', ['--check', path.join(project, 'panel/personal.mjs')], { stdio: 'pipe' }) + '', '');
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('a favored phrase counts as a match only when all four readings finished with it', () => {
  const dir = tmp();
  const p = createPersonal({ nodeDir: dir, practices });
  const wave = { id: 'molba-windfall', ...rite };
  const plan = { indexes: [0, 1, 2, 3], first: 0 };
  const real = { indexes: [4, 2, 0, 1], first: 4 };
  assert.equal(p.phraseOffset(wave), null, 'no active profile: the plan keeps its own start');
  assert.equal(p.match(wave, plan, true), false);
  write(dir, personal({ at: Date.now() }));
  assert.equal(p.phraseOffset(wave), 4);
  assert.equal(p.match(wave, plan, false), false, 'an unfinished wave is no match');
  assert.equal(p.match(wave, plan, true), false, 'finished, but the phrase was not read');
  assert.equal(p.match(wave, null, true), false, 'no assignment is no match');
  assert.equal(p.applied().matches, 0);
  assert.equal(p.phraseOffset(wave), 4);
  assert.equal(p.match({ id: 'molba-reserve', ...rite }, real, true), false, 'another rite is no match');
  assert.equal(p.phraseOffset(wave), 4);
  assert.equal(p.match(wave, real, true), true);
  assert.equal(p.match(wave, real, true), false, 'one wave counts once');
  assert.equal(p.applied().matches, 1);
  assert.equal(p.applied().waves, 0, 'a match is not a wait');
  fs.rmSync(dir, { recursive: true });
});
