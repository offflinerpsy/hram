// Optional read-only check on the Mac. No generated text leaves the local files.
// Run with node tests/live-choir.mjs from the project directory.
import assert from 'node:assert/strict';
import { readFileSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { createChoir } from '../panel/learning.mjs';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const readApi = async name => {
  const response = await fetch('http://127.0.0.1:7788/api/' + name,
    { redirect: 'error', signal: AbortSignal.timeout(3500) });
  assert(response.ok, name);
  return response.json();
};

async function probe() {
  const src = '../electronic-church/';
  const cfg = read(src + 'liturgy.json');
  const tmp = mkdtempSync(join(tmpdir(), 'molba-check-'));
  try {
    const file = join(tmp, 'snapshot.json');
    // Load a copy to exercise normal restart validation. Avoid a race with the
    // periodic transfer of the selected examples to the Python worker pool.
    for (let attempt=0; attempt<10; attempt++) {
      const state = await readApi('state');
      const stats = await readApi('swarm');
      if (stats.status !== 'live' || stats.oracle.queue || state.city.jobs.length) {
        await wait(1200);
        continue;
      }
      copyFileSync(src + 'state/choir-model.json', file);
      const choir = createChoir({file, model:cfg.oracle.model,
        bases:cfg.rites.flatMap(rite => rite.phrases || [])});
      const selected = choir.selected();
      const summary = choir.summary();
      const shared = read('state/choir-accepted.json');
      if (summary.attempts !== stats.choir.attempts || stats.learned !== selected.length) {
        await wait(1200);
        continue;
      }
      assert(isDeepStrictEqual(shared, selected), 'selected examples differ between services');
      assert.deepEqual(summary.weights, stats.choir.weights, 'choice statistics changed on reload');
      assert.equal(stats.journalOK, true);
      assert.equal(stats.running_now + stats.resting_now, stats.workers);
      assert.equal(Object.values(stats.focus).reduce((sum, n) => sum+n, 0), stats.money_60s);
      assert(stats.money_60s <= stats.events_60s);
      assert.equal(state.clans.flatMap(c => c.shamans).reduce((sum,p) => sum+p.count, 0), state.totalRites);
      assert.equal(summary.accepted+summary.rejected, summary.attempts);
      assert(selected.length && stats.learned_uses>0, 'no reuse observed yet');
      const published = JSON.stringify([state,stats]);
      for (const row of selected) {
        assert(!published.includes(row.text), 'private example found in public response');
        const rite=cfg.rites.find(item=>item.topic===row.topic);
        assert(rite.phrases.some(seed => choir.plan(row.topic,seed).prompt.includes(row.text)),
          'no eligible prompt uses the retained example');
      }
      const weights = Object.values(summary.weights).flatMap(Object.values);
      return {
        at:new Date(stats.now).toISOString(), session:state.session, rituals:state.totalRites,
        residents:state.clans.flatMap(c=>c.shamans).length, workers:stats.workers,
        active:stats.running_now, waiting:stats.resting_now, changes:stats.growth_steps,
        events:stats.events_60s, finance:stats.money_60s, byTopic:stats.focus, total:stats.total_events,
        attempts:summary.attempts, accepted:summary.accepted, rejected:summary.rejected,
        groups:summary.generations, promotions:summary.promotions, refreshes:summary.refreshes,
        selectedTopics:selected.map(row=>row.topic), uses:stats.learned_uses,
        updatedWeights:weights.filter(w=>w.alpha + w.beta > 2).length,
        failures:stats.oracle.failures, journalOK:stats.journalOK, privateExamples:true,
        restartVerified:true, comparison:summary.comparison
      };
    }
    throw Error('No synchronized live snapshot within the check window');
  } finally {
    rmSync(tmp, { recursive:true, force:true });
  }
}
console.log(JSON.stringify(await probe(), null, 2));
