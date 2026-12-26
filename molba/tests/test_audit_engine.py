"""Offline accounting regressions. Only synthetic text and temporary state."""
import asyncio
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'src'), str(ROOT / 'tools')]
from molba import engine, feedback, ledger, resonance
import observe_activity as observer


class Accounting(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        self.corpus = self.state / 'spells'
        self.corpus.mkdir()

    def setup_spell(self, topics, text='Private synthetic text'):
        row = dict(id='choir-false', title='Example', text=text, cycles=3, intentions=topics)
        (self.corpus / 'example.json').write_text(json.dumps(dict(tradition='test', spells=[row])))

    def run_engine(self, workers=1):
        asyncio.run(engine.run_swarm(workers, max_seconds=.25,
                                     state_dir=self.state, corpus_dir=self.corpus))
        return self.report()

    def report(self):
        return json.loads((self.state / 'swarm.json').read_text())

    def test_only_supported_intent_and_every_completed_cycle_processed(self):
        self.setup_spell(['protection'])
        with patch.object(engine.random.Random, 'choices', lambda _, seq, **kw: [seq[0]]), \
             patch.object(feedback, 'reading', wraps=feedback.reading) as read:
            result = self.run_engine(8)
        self.assertEqual(result['total_events'], 2)  # other workers aren't due yet
        self.assertEqual(result['total_cycles'], 6)
        self.assertEqual(result['money_weight'], 0)
        self.assertEqual((result['money_60s'], result['learned_uses']), (0, 0))
        text = 'Private synthetic text'
        self.assertEqual(read.call_count, 4)
        self.assertEqual(read.call_args_list[0].args, (text, 3, b''))
        other = engine.gratitude.LINES
        self.assertEqual(read.call_args_list[1].args, (other[0]['text'], 3, b''))
        self.assertEqual(read.call_args_list[2].args, (text, 3, feedback.reading(text, 3, b'')))
        self.assertEqual(read.call_args_list[3].args, (other[1]['text'], 3, feedback.reading(other[0]['text'], 3, b'')))
        self.assertNotIn(text, json.dumps(result))
        self.assertEqual(engine.status(state_dir=self.state)['by_intention'], [('protection', 2, 6)])

    def test_control_spans_start_offsets(self):
        profile = engine.Profile(self.state / 'missing.json')
        for start in range(0, 320, 32):
            workers = [engine.Worker(i,profile,0) for i in range(start,start+32)]
            self.assertEqual(sum(w.control for w in workers),4)
            for pos in range(4):
                group = [w for w in workers if w.ready_at == pos * engine.TICK_SECONDS]
                self.assertEqual(len(group),8)
                self.assertEqual(sum(w.control for w in group),1)
            for offset in range(0,32,8):
                self.assertEqual(sum(w.control for w in workers[offset:offset+8]),1)

    def test_effective_financial_weight(self):
        for topics, expected in [(list(engine.adaptive.INTENT_WEIGHTS),75),
                                 (['debt_relief','protection'],50), (['reserve'],100)]:
            self.setup_spell(topics)
            self.assertEqual(self.run_engine()['money_weight'],expected)

    def test_missing_text_and_unusable_topic_do_not_create_events(self):
        with self.assertRaisesRegex(engine.EngineError, 'пуст'):
            self.run_engine()
        for topics, text in [(['mood'], '  '), (['unknown'], 'Example')]:
            self.setup_spell(topics, text)
            with self.assertRaises(engine.EngineError):
                self.run_engine()
        self.assertEqual(engine.status(state_dir=self.state)['total_events'], 0)

    def test_pending_workers_do_no_digest_work(self):
        self.setup_spell(['mood'])
        with patch.object(feedback, 'reading', side_effect=AssertionError):
            asyncio.run(engine.run_swarm(1, max_seconds=.02,
                                         state_dir=self.state, corpus_dir=self.corpus))
        self.assertEqual(self.report()['total_events'], 0)

    def enable_choir(self):
        self.setup_spell(['windfall'])
        (self.state / 'choir-accepted.json').write_text(json.dumps([
            dict(topic='windfall', text='Новая тестовая строка.')]))

    def test_learned_uses_is_committed_and_resumes_after_stale_projection(self):
        self.enable_choir()
        with patch.object(engine.random.Random, 'randrange', return_value=0):
            self.assertEqual(self.run_engine()['learned_uses'], 1)
            (self.state / 'swarm.json').write_text('{"learned_uses":0}')
            report = self.run_engine()
        self.assertEqual((report['total_events'], report['learned_uses']), (2, 2))

    def test_sql_failure_does_not_publish_or_persist_uncommitted_uses(self):
        self.enable_choir()
        with closing(engine.db(self.state / 'molba.db')) as conn:
            conn.execute("""CREATE TRIGGER fail_rate BEFORE INSERT ON swarm_seconds
                            BEGIN SELECT RAISE(ABORT, 'forced failure'); END""")
            with patch.object(engine.random.Random, 'randrange', return_value=0), \
                 self.assertRaisesRegex(sqlite3.IntegrityError, 'forced failure'):
                self.run_engine()
            self.assertEqual(ledger.total_events(conn), 0)
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM events').fetchone()[0], 0)
            self.assertEqual(ledger.resume_learned_uses(conn, 0), 0)
            self.assertEqual(self.report()['learned_uses'], 0)
            self.assertEqual(ledger.gratitude_counts(conn), dict(pairs=0, cycles=0))
            self.assertEqual(self.report()['gratitude'], dict(pairs=0, cycles=0))

    def test_legacy_tail_matches_aggregates_before_and_after_reconcile(self):
        row = ledger.Event('w', 'demo', 't', 'id', 'title', 'windfall', 123, 3, '', '')
        with closing(engine.db(':memory:')) as conn:
            with conn:
                for stamp in (100, 101, 160.99):
                    conn.execute(ledger.INSERT_EVENT, (ledger.utc_timestamp(stamp), *row))
            for _ in range(3):
                self.assertEqual(ledger.metrics(conn, 160), (3, 9, 2))
                self.assertEqual(ledger.focus_last_minute(conn, 160)['windfall'], 2)
                ledger.reconcile_legacy(conn, 160)
            self.assertEqual(ledger.resume_learned_uses(conn, 1), 1)
            self.assertEqual(ledger.resume_learned_uses(conn, 2), 1)
            for counts in ({'mood': (1, 3)}, {'windfall': (1, 2)}, {'windfall': (0, 0)}):
                with self.assertRaises(ValueError):
                    ledger.record_batch(conn, counts, {'w'}, row, 160.99)
            self.assertEqual(ledger.metrics(conn, 160), (3, 9, 2))

    def test_jitter_cannot_escape_bounds(self):
        for factor in (-.1, .1):
            with patch.object(resonance.random, 'uniform', return_value=factor):
                for base in (1., 25., 1000.):
                    for i in range(7):
                        self.assertTrue(7 <= resonance.golden_delay(i, base) <= 170)


class Observation(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name)
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)

    def episode(self, now, *, started=1, online=1, offset=0, synced=True, editor_age=0, rate=10):
        swarm = dict(updated_at=now, running=True, workers=2, total_events=now,
                     events_60s=rate, money_60s=3, learned_uses=2)
        pulse = dict(at=now*1000+offset, online=online, started=started, readings=now-5,
                     workers=2, lifetime=now, lag=0)
        lab = dict(at=now*1000, local=dict(unique=1, read=1, selected=2),
                   cloud=dict(synced=synced, at=(now-editor_age)*1000, compared=now))
        for name, data in [('swarm', swarm), ('pulse', pulse), ('p5', lab)]:
            (self.state / (name + '.json')).write_text(json.dumps(data))
        status = observer.run(self.state, self.db, now)
        row = self.db.execute('SELECT observation,result FROM episodes WHERE t=?', (now,)).fetchone()
        return status, json.loads(row[0]), json.loads(row[1])

    def test_missing_cloud_evidence_does_not_count_as_zero_comparisons(self):
        self.assertEqual(self.episode(3000)[0], 'unknown')
        self.assertEqual(self.episode(3060)[2]['delta']['compared'], 60)
        for t, kwargs in [(3120, dict(synced=False)), (3180, dict(editor_age=2100)), (3240, {})]:
            status, current, result = self.episode(t, **kwargs)
            self.assertEqual(status, 'observed')
            self.assertEqual(result['delta']['events'], 60)
            self.assertIsNone(result['delta']['compared'])
        self.assertEqual(self.episode(3300, started=3299000)[0], 'reset')

    def test_offline_mixed_and_invalid_samples_are_unknown(self):
        for t, kwargs in [(3000, dict(online=0)), (3060, dict(offset=-1)), (3120, dict(rate=True))]:
            self.assertEqual(self.episode(t, **kwargs)[:2], ('unknown', {}))

    def test_forecast_uses_snapshot_interval_and_rounds_only_once(self):
        _, before, _ = self.episode(3000, rate=15)
        _, after, _ = self.episode(3060)
        after.update(observedAt=3058000, events=3015)
        result = observer.advance(before, after, 60)
        self.assertEqual((result['expected'], result['error']), (14, 1))


if __name__ == '__main__':
    unittest.main()
