import asyncio
import datetime
import io
import json
import os
from contextlib import closing, redirect_stdout
from pathlib import Path
import sqlite3
import sys
import tempfile
from unittest import TestCase, mock, skipUnless
from importlib.util import find_spec

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'src'))
from molba import engine, matrix, gemma_bridge, ledger, adaptive


class ContentTests(TestCase):
    def test_corpus_provenance_and_focus(self):
        sources = json.loads((ROOT / 'research/sources.json').read_text())
        refs = {s['id'] for s in sources if s['url'].startswith("https://")}
        self.assertEqual(len(sources), len(refs))
        corpus = engine.Corpus(ROOT / 'data/spells')
        items = [s for s in corpus.spells if s['id'].startswith(('prosper-', 'molba-'))]
        self.assertEqual(len(items), 64)
        self.assertEqual(len(set(i["text"] for i in items)),64)
        for item in items:
            self.assertTrue(0 < len(item['text']) <= 400)
            self.assertTrue(set(item['sources']) <= refs)
            self.assertTrue(item["action"] and item["theme"])
        for key in adaptive.INTENT_WEIGHTS:
            self.assertIn(key, corpus.by_intention)
        self.assertEqual(sum(adaptive.INTENT_WEIGHTS.values()), 100)
        self.assertEqual(adaptive.FINANCIAL_WEIGHT, 75)
        start=datetime.date(2026,12,12)
        selections=[matrix.daily_practice(start+datetime.timedelta(days=i)) for i in range(32)]
        self.assertEqual(len({item["id"] for item in selections}),32)
        self.assertEqual({item["theme"] for item in selections},{"Деньги"})
        self.assertEqual(selections[0]["title"],"Деньги с неба")

    def test_growth_and_limits(self):
        gb = 1024 ** 3
        self.assertEqual(adaptive.capacity_decision(108,108,1080,8*gb,0.2,0.01),(135,'growing'))
        self.assertEqual(adaptive.capacity_decision(1000,108,1080,8*gb,.1,0),(1080,'limit'))
        self.assertEqual(adaptive.capacity_decision(700,108,1080,2*gb,.4,.1),(700,'hold'))
        self.assertEqual(adaptive.capacity_decision(200,108,1080,8*gb,1.5,.01),(160,'cooldown'))
        self.assertEqual(adaptive.capacity_decision(108,108,1080,8*gb,.2,1),(108,'cooldown'))
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            engine.grow(600, 30,state_dir=path)
            config=adaptive.load_plan(path/'swarm-workers.json',engine.validate_workers,108)
            g=adaptive.Growth(path)
            # Isolate the healthy-host case from current macOS memory pressure.
            with mock.patch.object(adaptive, 'load_pressure', return_value=0.):
                self.assertEqual(g.next(config,0,.25),108)
                for i in range(1,121):
                    n=g.next(config,i*.25,.25)
                self.assertEqual(n,135)
                self.assertEqual(g.next((150,150,0),31,.25),150)
            with self.assertRaises(ValueError):
                engine.grow(10001, 60,state_dir=path)

    def test_candidates_and_privacy(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            data=[{"topic": name, "text": "Пусть мой труд принесёт достаток в мой дом и " +
                   word + "."} for name, word in zip(adaptive.FINANCE,["мир","удачу","свет","покой","радость"])]
            p=path/'choir-accepted.json'
            p.write_text(json.dumps(data+data+[{"topic":"reserve","text":"<script>example()</script>"}]))
            self.assertEqual(len(adaptive.load_candidates(path)),5)
            asyncio.run(engine.run_swarm(1080, max_seconds=3.4,state_dir=path))
            t=json.loads((path/'swarm.json').read_text())
            self.assertGreater(t["learned_uses"],0)
            # The portable demo and private installation have different sizes.
            public_only = list((ROOT / 'data/spells').glob('*.json')) == [ROOT / 'data/spells/demo.json']
            expected = len(json.loads((ROOT.parent / 'examples/spells/demo.json').read_text())['spells']) if public_only else 96
            self.assertEqual(t['corpus_size'],expected)
            self.assertEqual(t['learned'],5)
            self.assertLessEqual(t["money_60s"], t["events_60s"])
            self.assertNotIn(data[0]['text'],json.dumps(t,ensure_ascii=False))
            p.write_text('invalid')
            self.assertEqual(adaptive.load_candidates(path),{})
            db=path/'molba.db'
            with mock.patch.object(engine,'DB_PATH',db),redirect_stdout(io.StringIO()):
                matrix.add_miracle('neutral',0,'Private test')
            with closing(sqlite3.connect(db)) as conn:
                self.assertEqual(conn.execute('SELECT resonance_events_before FROM miracles').fetchone()[0],
                                 t['total_events'])
                self.assertEqual(sum(n for _,n,_ in ledger.intention_counts(conn)),t['total_events'])

    def test_import_deduplicates(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(gemma_bridge,'ROOT',Path(d)),redirect_stdout(io.StringIO()):
            p=Path(d)
            (p/'data/spells').mkdir(parents=True)
            f=p/'ideas.jsonl'
            f.write_text('{"text":"Short text","intention":"protection"}\n{"text":{}, "intention":"reserve"}')
            self.assertEqual(gemma_bridge.import_incantations(f),1)
            self.assertEqual(gemma_bridge.import_incantations(f),0)

    @skipUnless(find_spec('swisseph'), 'optional ephemeris')
    def test_utc_and_day_boundary(self):
        from molba import natal
        day = datetime.datetime(2026,12,12,tzinfo=datetime.timezone.utc)
        self.assertEqual(natal.planetary_hours(day,53.9,27.5)['day_ruler'],'Венера')
        self.assertEqual(natal.planetary_hours(day.replace(hour=9),53.9,27.5)['day_ruler'],'Сатурн')
        a = dict(date='2026-04-02',time_local='01:30',timezone='Europe/Minsk',lat=53.9,lon=27.5)
        b = dict(a,date='2026-04-01',time_local='22:30',timezone='UTC')
        self.assertEqual(natal.chart(a),natal.chart(b))
        self.assertTrue(natal.moon_phase(day)['name'])
