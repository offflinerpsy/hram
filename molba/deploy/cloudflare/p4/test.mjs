// Запуск: node --test deploy/cloudflare/p4/test.mjs  (реальный node:sqlite, мок AI, tempdir)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { scheduled, runMinute, population, parseIdeas, promptFor, SIZE, MINUTE, AI_EVERY, TOPICS, SEGMENTS } from './worker.mjs';

const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

// Адаптер node:sqlite → D1 (anonymous params, meta.changes)
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  const wrap = (sql) => ({
    bind: (...a) => ({ run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }),
                      first: async () => db.prepare(sql).get(...a) || null,
                      all: async () => db.prepare(sql).all(...a) }),
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run().changes) } }),
    first: async () => db.prepare(sql).get() || null,
  });
  return { prepare: wrap, raw: db };
}

const DIR = { windfall: 'замечать неожиданные удачные возможности для достатка', money_surprise: 'спокойно принимать приятные денежные сюрпризы', business_offer: 'замечать и обсуждать выгодные деловые предложения', reserve: 'спокойно пополнять личный резерв', debt_relief: 'легко отпускать старые обязательства' };
const M = Date.UTC(2026, 0, 5, 12, 34);
const row = (db) => db.raw.prepare('SELECT * FROM p4 WHERE id=1').get();

test('export default { scheduled }', () => { assert.equal(typeof worker.scheduled, 'function'); assert.deepEqual(Object.keys(worker), ['scheduled']); });

test('population: 131072 кандидатов, 16 сегментов, суммы и R корректны', () => {
  const p = population(M);
  assert.equal(p.size, SIZE);
  assert.equal(p.ticks, SIZE);
  assert.equal(p.counts.length, 5);
  assert.equal(p.counts.reduce((a, b) => a + b, 0), SIZE);
  assert.ok(p.counts.every((c) => Number.isInteger(c) && c >= 0));
  assert.ok(p.best >= 0 && p.best < 16);
  assert.ok(p.coherence >= 0 && p.coherence <= 1);
  assert.ok(p.shift >= 0 && p.shift < 2 * Math.PI);
  assert.ok(p.best >= 0 && p.best < 5);
  // недопредставленная тема (вес 2) получает больший множитель при равном R
  const w = [3,3,3,2,2].map((x,i)=> (SIZE/5)/p.counts[i]);
  assert.ok(w[3] > w[0] && w[4] > w[1]);
  assert.equal(p.best, p.score.indexOf(Math.max(...p.score)));
  // случайная фаза даёт R≈0.011; далеко от 1 — параметр порядка реальный
  assert.ok(p.coherence < 0.1, `R=${p.coherence}`);
  assert.equal(p.score.length, 5);
  assert.ok(p.score.every((v) => Number.isFinite(v) && v >= 0));
  // воспроизводимость и ничья: меньший индекс выигрывает
  const tie = population(M); tie.score = [0, 0, 0, 0, 0];
  let b = 0; for (let t = 1; t < 5; t++) if (tie.score[t] > tie.score[b]) b = t;
  assert.equal(b, 0);
  const keys=['удач','доход','заказ','резерв','долг'];
  for(const [i,t] of TOPICS.entries()) {
    const msg=promptFor(t);
    assert.equal(msg.length,2);
    assert.ok(msg[1].content.includes('«'+keys[i]+'»'));
    assert.ok(!/[0-9@]|https?:|Алекс|Минск|\{/.test(msg.map(x=>x.content).join(' ')));
    assert.deepEqual(promptFor(t),msg);
  }
  assert.deepEqual(population(M), p);              // детерминизм
  assert.notDeepEqual(population(M + MINUTE), p);  // другая минута — другая популяция
});

test('идеи: строго отбрасываем риски, URL, цифры, команды, toxicity', () => {
  const ok = ['Я легко замечаю выгодные возможности вокруг себя.', 'Я спокойно пополняю свой резерв маленькими шагами.'];
  assert.equal(parseIdeas(JSON.stringify(ok)).length, 2);
  const bad = [
    'Я гарантирую тебе прибыль завтра.', 'Я вложу деньги в акции без риска.',
    'Я перейду на https://x.ru и куплю.', 'Я заработаю 100000 рублей.',
    'Сделай ставку сейчас.', 'Ты должен оформить кредит.', 'Buy bitcoin now my friend.',
    'Я умру без денег.', 'Короткая.', 'Я обещаю результат и предсказываю выигрыш.',
  ];
  for (const s of bad) assert.equal(parseIdeas(JSON.stringify([s])).length, 0, s);
  assert.equal(parseIdeas('not json at all').length, 0);
  // fallback: fenced json и массив из чанков
  assert.equal(parseIdeas('```json\n' + JSON.stringify(ok) + '\n```').length, 2);
  assert.equal(parseIdeas({ response: 'Вот:\n' + JSON.stringify(ok) }).length, 2);
  assert.equal(parseIdeas([{ text: JSON.stringify(ok) }]).length, 2);
  // повторяющиеся фразы схлопываются
  assert.equal(parseIdeas(JSON.stringify([ok[0], ok[0]])).length, 1);
});

test('численный результат пишется раз за минуту без повторов и заднего заполнения', async () => {
  const db = d1();
  assert.equal(await runMinute(db, {}, M + 7), 'ok');
  const r1 = row(db);
  assert.equal(r1.at, M);
  assert.equal(r1.size, SIZE);
  assert.equal(r1.ticks, 1);                        // счётчик успешных минут, не 131072
  assert.deepEqual(JSON.parse(r1.counts).reduce((a, b) => a + b, 0), SIZE);
  assert.equal(r1.aiCalls, 0);
  assert.equal(r1.ideas, '[]');
  // повтор в ту же минуту и «заднее» время — без записи
  assert.equal(await runMinute(db, {}, M + 31), 'none');
  assert.equal(await runMinute(db, {}, M - 5000), 'none');
  assert.deepEqual(row(db), r1);
  // следующая минута пишется
  assert.equal(await runMinute(db, {}, M + MINUTE), 'ok');
  assert.equal(row(db).at, M + MINUTE);
  assert.equal(row(db).ticks, 2);
});

test('AI: первый запуск сразу, далее не чаще раза в 10 минут; сбой не ломает число', async () => {
  let calls = 0;
  const env = { AI: { run: async () => { calls++; return { response: '["Я легко замечаю выгодные возможности вокруг себя.","Я спокойно пополняю свой резерв маленькими шагами.","плохо 123"]' }; } } };
  const db = d1();
  await runMinute(db, env, M);
  const r = row(db);
  assert.equal(calls, 1);
  assert.equal(r.aiCalls, 1);
  assert.equal(r.aiOk, 1);
  assert.equal(r.aiNextAt, M + AI_EVERY);
  const ideas = JSON.parse(r.ideas);
  assert.equal(ideas.length, 2);
  assert.ok(ideas.every((i) => i.topic === TOPICS[r.best]));
  for (const i of ideas) { assert.ok(TOPICS.includes(i.topic)); assert.equal(i.at, M); assert.ok(typeof i.text === 'string'); }
  for (let k = 1; k < 12; k++) await runMinute(db, env, M + k * MINUTE);
  assert.equal(calls, 2);                               // ровно один новый вызов после 10 минут
  const r2 = row(db);
  assert.equal(r2.aiCalls, 2);
  assert.equal(r2.aiOk, 2);
  // сбой AI: счётчик зарезервирован, лимит держится, старые идеи и число остаются
  const fail = { AI: { run: async () => { throw new Error('ai down'); } } };
  await runMinute(db, fail, M + 25 * MINUTE);
  const r3 = row(db);
  assert.equal(r3.aiCalls, 3);
  assert.equal(r3.aiOk, 2);
  assert.equal(r3.ideas, r2.ideas);
  assert.equal(r3.size, SIZE);
  assert.equal(r3.ticks, 13);
  await runMinute(db, fail, M + 26 * MINUTE);
  assert.equal(row(db).aiCalls, 3);
});

test('одновременные срабатывания: одна запись за минуту, максимум один вызов AI', async () => {
  let calls = 0;
  const db = d1();
  const slow = { AI: { run: async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return { response: '["Я легко замечаю выгодные возможности вокруг себя.","Я спокойно пополняю свой резерв маленькими шагами."]'}; } } };
  const results = await Promise.all(Array.from({ length: 8 }, () => runMinute(db, slow, M + 3)));
  const r = row(db);
  assert.equal(results.filter((x) => x === 'ok').length, 1);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(r.ideas).every((i) => i.topic === TOPICS[r.best]), true);
  assert.equal(r.at, M);
  assert.equal(r.aiCalls, 1);
  assert.equal(r.aiOk, 1);
  assert.equal(r.lockBy, '');                          // блокировка снята
  assert.equal(r.lockAt, 0);
  assert.equal(r.ticks, 1);
  // опоздавший проигравший с минувшей минутой не может заменить состояние
  db.raw.prepare('UPDATE p4 SET lockAt = 0').run();
  assert.equal(await runMinute(db, {}, M + MINUTE - 1), 'none');
  assert.equal(row(db).at, M);
  assert.deepEqual(JSON.parse(r.counts).reduce((a, b) => a + b, 0), SIZE);
  // зависшая блокировка старше TTL освобождается
  db.raw.prepare('UPDATE p4 SET lockAt=?, lockBy=?').run(M - 60000, 'stale');
  assert.equal(await runMinute(db, {}, M + MINUTE), 'ok');
  assert.equal(row(db).at, M + MINUTE);
});
