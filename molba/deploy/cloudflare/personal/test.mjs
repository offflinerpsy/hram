// Offline: node --test deploy/cloudflare/personal/test.mjs (local D1 mock over node:sqlite).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tick, slotFor, gapsBetween, parseKp, parseKpTime, fetchKp} from './clock.mjs';

const COLS = 'id,at,ticks,slot,kp,sky_at,gaps,sky_try';
function mockDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const api = {
    prepare(sql) {
      return {bind(...args) {return {first: () => row(sql, args), run: () => write(sql, args)}},
        first: () => row(sql, []), run: () => write(sql, [])};
    }, row: () => ({...db.prepare('SELECT * FROM pulse WHERE id=1').get()})
  };
  function row(sql, args) {
    assert.match(sql, /^SELECT at,ticks,slot,kp,sky_at,gaps,sky_try FROM pulse WHERE id=1$/);
    const found = db.prepare(sql).get();
    return found && {...found};               // D1 first(): undefined when there is no row
  }
  function write(sql, args) {
    for (const a of args) assert.ok(a === null || Number.isFinite(a), 'numbers only');
    const r = db.prepare(sql).run(...args);
    return {meta: {changes: Number(r.changes)}};
  }
  return api;
}
const SLOT = 300000, MIN = 60000;
const T0 = Date.UTC(2026, 11, 13, 12, 0, 20);
const feed = JSON.stringify([{time_tag: '2026-12-13T06:00:00', Kp: 0.0, a_running: 0, station_count: 8},
  {time_tag: '2026-12-13T03:00:00', Kp: 4.3, a_running: 0, station_count: 8}]);
const ok = (text, n = 100) => () => ({ok: true, headers: new Map([['content-length', String(n)]]),
  body: new Response(text).body});
const never = () => {throw new TypeError('network');};

test('slot follows the UTC clock, never repeats, covers all five', () => {
  let prev = -1, seen = new Set();
  for (let t = T0; t < T0 + 200 * SLOT; t += SLOT) {prev = slotFor(t, prev); seen.add(prev)}
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
  assert.equal(slotFor(T0, -1), 4);          // 12:00 UTC is the fifth slot of the hour
  assert.equal(slotFor(T0, 4), 0);            // would repeat: next one is taken
  assert.equal(slotFor(T0 + SLOT, 0), 1);
  assert.equal(slotFor(T0 - 20000, 4), 0);
});

test('gaps are only real missed slots', () => {
  assert.equal(gapsBetween(0, T0), 0);
  assert.equal(gapsBetween(T0, T0 + SLOT), 0);
  assert.equal(gapsBetween(T0, T0 + 4 * SLOT), 3);
  assert.equal(gapsBetween(T0 + SLOT, T0), 0);
});

test('official feed: objects with 0.0, one object, legacy arrays, newest wins', () => {
  assert.equal(parseKpTime('2026-12-13 03:00:00.000'), Date.UTC(2026, 11, 13, 3));
  assert.equal(parseKpTime('2026-12-13T06:00:00'), Date.UTC(2026, 11, 13, 6));
  assert.deepEqual(parseKp(feed, T0), {kp: 0, at: Date.UTC(2026, 11, 13, 6)});
  assert.deepEqual(parseKp('[{"time_tag":"2026-12-13T06:00:00","Kp":0.0,"a_running":0,"station_count":8}]', T0),
    {kp: 0, at: Date.UTC(2026, 11, 13, 6)});
  assert.deepEqual(parseKp('[["time_tag","Kp","a_running","station_count"],["2026-12-13 03:00:00.000",2.3,8,8]]', T0),
    {kp: 2.3, at: Date.UTC(2026, 11, 13, 3)});
  // unsorted: the newest valid measurement is selected, invalid rows skipped
  assert.equal(parseKp('[{"time_tag":"2026-12-13T09:00:00","Kp":""},{"time_tag":"2026-12-13T03:00:00","Kp":1},'
    + '{"time_tag":"2026-12-13T06:00:00","Kp":3}]', T0).kp, 3);
  for (const bad of ['[]', '{}', 'nope', '[{"time_tag":"2026-12-13T06:00:00","Kp":22}]',
    '[{"time_tag":"2026-12-13T06:00:00","Kp":"a"}]', '[{"time_tag":"bad","Kp":1}]',
    '[{"time_tag":"2027-01-01T06:00:00","Kp":1}]', '[{"time_tag":"2020-01-01T06:00:00","Kp":1}]',
    '[["2026-12-13 03:00:00.000",22,8,8]]']) assert.equal(parseKp(bad, T0), null, bad);
});

test('fetch: timeout signal, size guard, non-OK and invalid body are errors', async () => {
  assert.deepEqual(await fetchKp(ok(feed), T0), {kp: 0, at: Date.UTC(2026, 11, 13, 6)});
  let options;
  await fetchKp((url, o) => {options = o; assert.equal(url, 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
    return ok(feed)();}, T0);
  assert.ok(options.signal instanceof AbortSignal);
  await assert.rejects(fetchKp(() => ({ok: false}), T0));
  await assert.rejects(fetchKp(ok(feed, 300000), T0), /large/);
  await assert.rejects(fetchKp(ok('[]', 2), T0), /invalid/);
  await assert.rejects(fetchKp(() => ({ok: true, headers: new Map(), body: null}), T0));
  await assert.rejects(fetchKp(never, T0));
});

test('first run inserts one row with a live Kp', async () => {
  const DB = mockDb();
  const out = await tick({DB, fetch: ok(feed)}, T0);
  assert.deepEqual(out, {at: T0 - 20000, ran: true, sky: 'live', slot: 4, ticks: 1, gaps: 0, kp: 0});
  assert.deepEqual(DB.row(), {id: 1, at: T0 - 20000, ticks: 1, slot: 4, kp: 0,
    sky_at: Date.UTC(2026, 11, 13, 6), gaps: 0, sky_try: T0});
  const out2 = await tick({DB, fetch: never}, T0 + 1000);         // replay of the same slot
  assert.equal(out2.ran, false);
  assert.equal(DB.row().ticks, 1);
});

test('runs count once, missed slots become gaps, Kp is throttled to 15 minutes', async () => {
  const DB = mockDb();
  let calls = 0;
  const counting = () => {calls++; return ok(feed)();};
  await tick({DB, fetch: counting}, T0);                                  // 12:00, fetch
  const a = await tick({DB, fetch: counting}, T0 + 1);                    // duplicate
  assert.equal(a.ran, false);
  await tick({DB, fetch: counting}, T0 + SLOT);                           // 12:05, no fetch
  const r1 = DB.row();
  assert.equal(r1.ticks, 2); assert.equal(r1.slot, 0); assert.equal(r1.gaps, 0);
  const late = await tick({DB, fetch: counting}, T0 + SLOT - 10);         // late call for an older slot
  assert.equal(late.ran, false); assert.equal(DB.row().ticks, 2);
  await tick({DB, fetch: counting}, T0 + 4 * SLOT);                       // 12:20: two slots missed, fetch
  const r2 = DB.row();
  assert.equal(r2.at, T0 - 20000 + 4 * SLOT); assert.equal(r2.ticks, 3); assert.equal(r2.gaps, 2);
  assert.equal(calls, 2); assert.equal(r2.sky_try, T0 + 4 * SLOT);
});

test('a failed Kp read keeps the last value, is throttled, never stored as live', async () => {
  const DB = mockDb();
  await tick({DB, fetch: ok(feed)}, T0);
  let calls = 0;
  const failing = () => {calls++; throw new Error('down');};
  const out = await tick({DB, fetch: failing}, T0 + 3 * SLOT);            // 15 minutes later
  assert.equal(out.sky, 'offline'); assert.equal(out.kp, 0); assert.equal(calls, 1);
  const r = DB.row();
  assert.equal(r.kp, 0); assert.equal(r.sky_at, Date.UTC(2026, 11, 13, 6)); assert.equal(r.sky_try, T0 + 3 * SLOT);
  const out2 = await tick({DB, fetch: failing}, T0 + 4 * SLOT);           // next slot: no retry
  assert.equal(out2.sky, 'kept'); assert.equal(calls, 1);
  const fresh = JSON.stringify([{time_tag: '2026-12-13T09:00:00', Kp: 5.67}]);
  const out3 = await tick({DB, fetch: ok(fresh)}, T0 + 6 * SLOT);
  assert.equal(out3.sky, 'live'); assert.equal(DB.row().kp, 5.67);
  assert.equal(DB.row().sky_at, Date.UTC(2026, 11, 13, 9));               // measurement time, not wall clock
});

test('no Kp at all stays NULL with sky_at 0, ticks still count', async () => {
  const DB = mockDb();
  await tick({DB, fetch: never}, T0);
  await tick({DB, fetch: never}, T0 + 5 * SLOT);
  assert.deepEqual(DB.row(), {id: 1, at: T0 - 20000 + 5 * SLOT, ticks: 2, slot: 0, kp: null, sky_at: 0,      // slot 4 would repeat
    gaps: 4, sky_try: T0 + 5 * SLOT});              // four real slots missed
});

test('no fetch handler is exported', () => {
  const mod = readFileSync(new URL('./clock.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(mod, /\bfetch\s*\(/);
  assert.doesNotMatch(mod, /Buffer|console\./);
});

test('personal_sources.py offline selftest', () => {
  const out = execFileSync('python3', [fileURLToPath(new URL('../../../tools/personal_sources.py', import.meta.url)),
    '--selftest'], {encoding: 'utf8', timeout: 60000});
  assert.match(out, /selftest ok/);
});
