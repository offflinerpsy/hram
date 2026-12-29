"""Regression fixtures. No production text or database is used."""
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'molba' / part) for part in ('src', 'tools')]
from molba import adaptive
import p4_lab
import p5_lab
import personal


class Direction(unittest.TestCase):
    def test_cached_and_new_text(self):
        lines = ['Я больше не откладываю деньги в резерв и спокойно встречаю утро',
                 'Я не погашаю долги и с надеждой встречаю новое утро',
                 'Я хочу, чтобы мои долги росли с каждым новым днём',
                 'Я не хочу тратить накопления, но не хочу пополнять резерв']
        good = 'Я не хочу тратить сбережения, пока за окном кружится первый снег.'
        for rule in (adaptive, p4_lab, p5_lab):
            self.assertEqual(rule._INVERTED.pattern, adaptive._INVERTED.pattern)
            self.assertFalse(rule.reversed_goal(good))
            for line in lines:
                self.assertTrue(rule.reversed_goal(line))
                if rule is not adaptive:
                    self.assertIsNone(rule.sanitize(line))
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            (state / 'choir-accepted.json').write_text(json.dumps(
                [dict(topic='reserve', text=line) for line in lines + [good]]))
            items = adaptive.load_candidates(state)['reserve']
            self.assertEqual([row['text'] for row in items], [good])

    def test_standalone_filter_parity(self):
        files = [ROOT / folder / file for folder in ('molba/panel', 'electronic-church')
                 for file in ('p4.mjs', 'learning.mjs')]
        for file in files + [ROOT / 'molba/deploy/cloudflare/p8/worker.mjs']:
            source = file.read_text().split('const invertedGoal = new RegExp(', 1)[1].split(", 'u');", 1)[0]
            self.assertEqual(''.join(re.findall("'([^']+)'", source)), adaptive._INVERTED.pattern, file)

    def test_inactive_and_expired_inputs_are_neutral(self):
        now = 1798530000000
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            def coverage(running, online, age=0):
                (state / 'swarm.json').write_text(json.dumps(dict(
                    running=running, updated_at=(now-age)/1000,
                    focus=dict(zip(personal.TOPICS, [100,0,0,0,0])))))
                (state / 'remote.json').write_text(json.dumps(dict(
                    data=dict(online=online, at=now-age, focus=[0,100,0,0,0]))))
                return personal.topic_coverage(state, now)
            self.assertIsNone(coverage(False, 0))
            self.assertEqual(coverage(True, 0), [1,0,0,0,0])
            self.assertEqual(coverage(False, 1), [0,1,0,0,0])
            self.assertIsNone(coverage(True, 1, 22001))
            self.assertIsNone(coverage(True, 1, -5001))
