"""Executable 1:1 checks, including multiple workers, rollover and legacy data."""
import asyncio
from collections import Counter
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from molba import engine, feedback, gratitude, ledger


class GratitudeTests(unittest.TestCase):
    def setUp(self):
        self.state = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.corpus = self.state / 'texts'
        self.corpus.mkdir()

    def exercise(self, topic='reserve', workers=24, boost=False, duration=1.26):
        spells = [dict(id='demo', title='demo', text='A synthetic base', intentions=[topic], cycles=3)]
        (self.corpus/'base.json').write_text(json.dumps(dict(tradition='demo',spells=spells)))
        with patch.object(engine, 'hour_ctx', return_value=({'money_now':boost}, 'demo')):
            asyncio.run(engine.run_swarm(workers, max_seconds=duration, state_dir=self.state, corpus_dir=self.corpus))
        return json.loads((self.state/'swarm.json').read_text())

    def test_every_phrase_every_cycle_and_restart(self):
        with patch.object(feedback,'reading',wraps=feedback.reading) as read:
            first=self.exercise(boost=True)
        self.assertEqual((first['total_events'],first['total_cycles']), (24,144))
        self.assertEqual(first['gratitude'], dict(pairs=24,cycles=144))
        self.assertEqual(read.call_count,48)
        for i,row in enumerate(gratitude.LINES):
            self.assertEqual(read.call_args_list[2*i].args[:2],('A synthetic base',6))
            self.assertEqual(read.call_args_list[2*i+1].args[:2],(row['text'],6))
            self.assertNotIn(row['text'], json.dumps(first,ensure_ascii=False))
        self.assertEqual(Counter(r['theme'] for r in gratitude.LINES),
                         {k:4 for k in gratitude.CATALOG['prompts']})
        self.assertEqual(len(gratitude.CATALOG['prompts']),6)
        (self.state/'swarm.json').write_text('{"gratitude":{"pairs":9000,"cycles":9000}}')
        again=self.exercise('mood',5,True)
        self.assertEqual(again['gratitude'], dict(pairs=29,cycles=159))
        self.assertEqual(again['total_events'],29)
        with closing(engine.db(self.state/'molba.db')) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM swarm_gratitude").fetchone()[0],24)
            self.assertEqual(conn.execute("SELECT phrase FROM swarm_gratitude WHERE pairs=2 ORDER BY phrase").fetchall(),
                             [(f'g0{i}',) for i in range(1,6)])

    def test_no_backfill_after_upgrade_or_cancellation(self):
        with closing(engine.db(self.state/'molba.db')) as conn, conn:
            conn.execute('DROP TABLE swarm_gratitude')
            conn.execute(ledger.INSERT_EVENT, (ledger.utc_timestamp(1),'old','demo','old','i','title','mood',123,9,'',''))
        report=self.exercise('mood',1,False,.01)
        self.assertEqual(report['total_events'],1)
        self.assertEqual(report['gratitude'],dict(pairs=0,cycles=0))
        next_report=self.exercise('mood',1,False,.4)
        self.assertEqual(next_report['total_cycles'],12)
        self.assertEqual(next_report['gratitude'],dict(pairs=1,cycles=3))

    def test_inconsistent_pairs_never_commit(self):
        sample=ledger.Event('w','demo','t','i','title','mood',111,3,'','')
        with closing(engine.db(':memory:')) as conn:
            for g in ({}, {'g01':(1,2)}, {'g01':(2,3)}, {'g00':(1,3)}, {'g25':(1,3)}, {'g01':(True,3)}):
                with self.assertRaises(ValueError):
                    ledger.record_batch(conn, {'mood':(1,3)}, {'w'}, sample, 100, gratitude=g)
            self.assertEqual(ledger.total_events(conn),0)
            self.assertEqual(ledger.gratitude_counts(conn),dict(pairs=0,cycles=0))

    def test_companion_failure_aborts_primary(self):
        with patch.object(gratitude,'process',side_effect=RuntimeError('synthetic')):
            with self.assertRaisesRegex(RuntimeError,'synthetic'):
                self.exercise(workers=1)
        report=engine.status(state_dir=self.state)
        self.assertEqual(report['total_events'],0)
        self.assertEqual(report['gratitude'],dict(pairs=0,cycles=0))
