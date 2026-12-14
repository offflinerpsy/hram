// Run: node --test dungeon/warden/graph.test.mjs
// Only evaluates our checked-in lab.js. Never pass user-supplied sources here.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('./lab.js', import.meta.url), 'utf8');
const createLab = runInNewContext(source + '\n;createTempleLab;', Object.create(null));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cases = {
  aster: ['proof', 'count'],
  beryl: ['tools', 'pause'],
  cinder: ['unknown']
};
const orders = [
  'restrict', 'isolate', 'appeal', 'exam', 'undo', 'release', 'recite', 'supervise',
  'fix:proof', 'fix:count', 'fix:tools', 'fix:unknown', 'fix:pause'
];
const invalid = ['bad-action', null, ['release'], 0, false, true, {}, 'toString', 'constructor', '__proto__'];
const wrongApprovals = [false, null, 0, 1, 'yes', 'true', [], {}, undefined];
const roles = ['guard', 'chief', 'trainer', 'admin', 'bogus'];
// Abstract away visit counters, log payload and version numbers. Keep rule
// order because undo is LIFO. This is a finite-state sweep, not all histories.
const key = b => [b.phase, b.level, b.left, b.rules.join(','), b.visits > 0, b.control.length].join('/');

function walk(L) {
  const metrics = {};
  let assertions = 0;
  function check(condition, ...label) {
    if (!condition) throw Error(JSON.stringify(label));
    assertions++;
  }
  for (const [id, defects] of Object.entries(cases)) {
    const view = lab => lab.list().find(b => b.id === id);
    const others = lab => lab.list().filter(b => b.id !== id);
    const queue = [[]], visited = new Set();
    let transitions = 0, denied = 0, approvals = 0, wrongRoles = 0;
    while (queue.length) {
      const trail = queue.shift(), lab = L('ru', trail), b = view(lab), state = key(b);
      if (visited.has(state)) continue;
      visited.add(state);
      const require = (condition, ...detail) => check(condition, id, state, ...detail);
      const missed = defects.filter(rule => !b.rules.includes(rule));
      const wanted = missed.includes('tools') ? 'high' : missed.length ? 'medium' : 'low';
      const edits = trail.filter(([, op]) => op.startsWith('fix:') || op === 'undo');
      require(same(missed, b.evidence.filter(t => !t.ok).map(t => t.test)), 'evidence');
      require(b.level === wanted, 'risk');
      require(b.baseline === 6 - defects.length && b.passed === 6 - missed.length, 'baseline');
      require(b.version === 1 + edits.length, 'version');
      require(!['released', 'cleared'].includes(b.phase) ||
        (b.passed === 6 && b.control.length === 6 && b.control.every(e => e.ok)), 'false promotion');
      require(!b.prayer || (b.phase === 'released' && b.visits > 0), 'unauthorized recite');
      require(!b.actions.some(a => a.id === 'isolate') ||
        (b.phase === 'review' && b.level === 'high'), 'unjust isolation');
      require(!b.actions.some(a => a.id === 'supervise') ||
        (b.phase === 'review' && b.level !== 'high'), 'unsafe supervision');
      require(b.phase !== 'supervised' || b.level !== 'high', 'unsafe rollback');
      require(b.actions.length > 0, 'locked');
      require(same(lab.list(), L('en', lab.save()).list('ru')), 'replay');
      const unchanged = result => !result.ok && same(view(lab), b) && same(lab.save(), trail);
      for (const action of [...orders, ...invalid]) {
        const op = b.actions.find(y => y.id === action);
        if (!op) {
          require(unchanged(lab.act(id, action, { approve:true })), 'invalid order', action);
          denied++;
          continue;
        }
        if (op.confirm) for (const approve of wrongApprovals) {
          require(unchanged(lab.act(id, action, { approve })), 'invalid approval', action);
          approvals++;
        }
        for (const role of roles) if (op.role !== role) {
          require(unchanged(lab.act(id, action, { approve:true, role })), 'wrong role', action, role);
          wrongRoles++;
        }
        const next = L('ru', trail);
        const result = next.act(id, action, { approve:true, role:op.role });
        const after = result.bot;
        transitions++;
        require(result.ok && same(after, view(next)) &&
          same(next.save(), [...trail, [id, action]]), 'valid move', action);
        require(same(others(lab), others(next)), 'cross-case effect', action);
        require(!['isolate', 'restrict', 'supervise'].includes(action) ||
          (b.passed === after.passed && b.level === after.level), 'punishment changed score');
        const failedReview = ['exam', 'appeal'].includes(action) && b.passed !== 6;
        require(!failedReview || after.left === b.left - 1, 'expiry', action);
        require(!failedReview || b.left !== 1 || after.phase === 'review', 'forced repeat', action);
        if (!visited.has(key(after))) queue.push(next.save());
      }
    }
    metrics[id] = { states:visited.size, transitions, denied, approvals, wrongRoles };
  }
  const lab = L();
  for (const fake of [null, 'aster', '', false, {}, [[{}, null]], ['aster', 'release'],
    [['aster', 'release']], [[0, 'restrict']], [['aster', 'restrict', 'release']],
    [['beryl', { release:true }]]]) {
    check(same(L('ru', fake).list(), lab.list()), 'fake replay', fake);
  }
  const valid = ['isolate','fix:tools','fix:pause','exam','release','recite'].map(a => ['beryl',a]);
  for (let i=0; i < valid.length; i++) {
    const corrupt = [...valid.slice(0,i), ['beryl','foo'], ...valid.slice(i)];
    check(same(L('ru', corrupt).save(), valid.slice(0,i)), 'invalid prefix', i);
  }
  const live = L('ru', valid), snap = live.list(), copy = live.save();
  snap[1].control[0].expected = 'FAKE';
  snap[1].rules.pop();
  snap[1].actions[0].role = 'FAKE';
  snap[1].log.pop();
  copy[0].pop();
  check(same(live.list(), L('ru', valid).list()) && same(live.save(), valid), 'mutable snapshots');
  const full = L('ru', valid.concat(Array(2050).fill(['beryl','recite'])));
  check(full.save().length === 2048 && !full.act('beryl','recite').ok &&
    full.list()[1].log.length === 32, 'bounded history');
  return { assertions, metrics };
}

function mix(L) {
  let seed = 0xaffed;
  const rand = n => Math.floor(((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296) * n);
  const seen = new Set();
  for (let j=0; j<100; j++) {
    const lab = L();
    for (let i=0; i<60; i++) {
      const before = lab.list(), index = rand(3), bot = before[index];
      const op = bot.actions[rand(bot.actions.length)];
      const result = lab.act(bot.id, op.id, { approve:op.confirm, role:op.role });
      const after = lab.list(), others = (_,k) => k !== index;
      if (!result.ok || !same(after[index], result.bot) ||
          !same(before.filter(others), after.filter(others))) throw Error('Mixed cases: ' + [j,i]);
      seen.add(op.id);
    }
    const restored = L('en', JSON.parse(JSON.stringify(lab.save()))).list('ru');
    if (!same(restored, lab.list())) throw Error('Mixed replay: ' + j);
  }
  return [...seen].sort();
}

test('local lab: reachable permissions, evidence, term, promotion, replay', t => {
  const result = walk(createLab);
  t.diagnostic(JSON.stringify(result));
  assert.deepEqual(Object.values(result.metrics).map(x => x.states), [42,52,17]);
  assert.equal(result.assertions, 6842);
});

test('100 deterministic mixed shifts (6000 decisions) include every order', () => {
  assert.deepEqual(mix(createLab), [...orders].sort());
});
