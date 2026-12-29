"""Synthetic fixtures for the feedback, scheduling, reporting and player paths."""
import ast
from contextlib import closing
from datetime import datetime, timezone, timedelta
from decimal import Decimal
import hashlib
import itertools
import json
from pathlib import Path
import random
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'molba/tools'))
import personal
import personal_sources
import p8_azure_actual as costs
import p9_roll
import p9_voice
from phase_audit import timing


class Projections(unittest.TestCase):
    def test_delays_with_identical_strength(self):
        for delay in [0, 1000, 4000, -4000]:
            result = timing([(i, i+delay) for i in range(0, 60000, 4000)] + [(60000,None)])
            self.assertAlmostEqual(result['R'], 1)
            self.assertEqual(result['medianDelayMs'], delay)
            self.assertEqual(result['p95AbsoluteMs'], abs(delay))
            self.assertEqual(result['missing'], 1)
            self.assertEqual(result['fullPeriodMisses'], 15 if abs(delay) == 4000 else 0)
        self.assertIsNone(timing([(0,0),(0,2000)])['phaseMs'])
        self.assertIsNone(timing([(0,None)])['R'])

    def test_source_contract(self):
        at=1797168000000
        for status in ('unknown',None,'stopped',[],True):
            r=dict(at=at, status=status, kp=9, ticks=123, slot=1)
            self.assertEqual(personal.sky_signal(r,at), ('offline',None,0))
            self.assertEqual(personal.cloud_signal(r,at), ('offline',None,0,0))
        for invalid in [True, False, ' ', '0x02', [1], 10]:
            self.assertIsNone(personal_sources.parse_kp(json.dumps([['2026-12-13T08:00:00',invalid]]),at))
        for digit in ['0',0,0.0]:
            self.assertEqual(personal_sources.parse_kp(json.dumps([['2026-12-13T08:00:00',digit]]),at)['kp'],0)
        self.assertIsNone(personal_sources.parse_kp('[["2026-12-13T08:00:00+09:00",1]]',at))
        self.assertEqual(personal.sky_signal(dict(at=at,status='live',kp=True),at)[0],'offline')
        self.assertEqual(personal.cloud_signal(dict(at=at,status='live',ticks=4,slot=5),at)[0],'offline')

    def test_cost_intersection_and_precision(self):
        now=datetime(2026,12,26,tzinfo=timezone.utc)
        closed=[now.date()-timedelta(days=i) for i in range(1,61)]
        data={s:{day:Decimal('1.0000000000000001') for day in closed} for s in 'ABCDEFGH'}
        self.assertEqual(costs.summarize(data,now)['strict7'],60)
        data['G'][closed[0]]=Decimal('1')
        del data['H'][closed[1]]
        report=costs.summarize(data,now)
        self.assertEqual((report['strict7'],report['m4']), (1,60))
        self.assertEqual(report['services']['H']['missing'], [str(closed[1])])
        self.assertEqual(report['daily'][str(closed[0])]['A'],'1.0000000000000001')
        data['G'][closed[0]]=Decimal('.99')
        self.assertEqual(costs.summarize(data,now)['m4'],1)
        with self.assertRaises(ValueError):
            costs.summarize({**data, 'a':{}},now)

    def test_exact_path_matches_exhaustive_search(self):
        # Extract ONLY the solver. Importing a runbook would execute cloud code.
        rng=random.Random(48271)
        name='runbook10.py'
        parsed=ast.parse((ROOT/'hram-azure-p9'/name).read_text())
        body=[n for n in parsed.body if isinstance(n,ast.FunctionDef) and n.name=='exact']
        self.assertEqual(len(body),1)
        namespace={}
        exec(compile(ast.Module(body,[]), name, 'exec'), namespace)
        for n in range(1,9):
            matrix=[[rng.randint(-1000000,3100000) for _ in range(n)] for _ in range(n)]
            path=namespace['exact'](matrix)
            def cost(seq):
                return sum(matrix[a][b] for a,b in zip(seq,seq[1:]))
            self.assertEqual(sorted(path),list(range(n)))
            self.assertEqual(cost(path),min(map(cost,itertools.permutations(range(n)))))

    def test_voice_same_bytes_new_timestamp(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)/'molba'
            (root/'state').mkdir(parents=True)
            state=root.parent/'hram-azure-p9/state'
            state.mkdir(parents=True)
            audio=b'a'*11000
            (state/'voice.mp3').write_bytes(audio)
            digest=hashlib.sha256(audio).hexdigest()
            calls=[]
            with patch.object(p9_voice,'__file__',str(root/'tools/p9_voice.py')), patch.object(p9_voice.time,'time',return_value=1797168100):
                for at in [1797168000000,1797168000000,1797168060000]:
                    (state/'audio.json').write_text(json.dumps(dict(sha256=digest,produced=at)))
                    self.assertEqual(p9_voice.upload(root,calls.append,lambda p,v:p.write_text(json.dumps(v))),at)
            self.assertEqual([batch[1][1][0] for batch in calls],[1797168000000,1797168060000])

    def test_audio_import_uses_independent_lab_cursors(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            home=root/'hram-azure-p9/evening/state'
            home.mkdir(parents=True)
            state=root/'molba/state'
            state.mkdir(parents=True)
            at=1797168000000
            for lab in ['p4','p5']:
                with closing(sqlite3.connect(state/(lab+'-lab.db'))) as db:
                    db.execute('CREATE TABLE picks(id,at,topic,text)')
                    if lab=='p5':
                        db.execute("INSERT INTO picks VALUES('p5-a',?,'reserve','one')",(at,))
                    db.commit()
            with closing(sqlite3.connect(state/'hram-memory.db')) as db:
                db.execute('CREATE TABLE formula(id,heard,at)')
                db.execute("INSERT INTO formula VALUES('p4-b',1,?)",(at-3600000,))
                db.commit()
            with patch.object(p9_roll,'__file__',str(root/'molba/tools/p9_roll.py')):
                p9_roll.roll(state,at,force=True)
                with closing(sqlite3.connect(state/'p4-lab.db')) as db:
                    db.execute("INSERT INTO picks VALUES('p4-b',?,'reserve','two')",(at-3600000,))
                    db.commit()
                for i in range(2):
                    (home/'collected').unlink()
                    p9_roll.roll(state,at+120000*(i+1))
                midnight=(at+10800000)//86400000*86400000-10800000+86400000
                p9_roll.roll(state,midnight-3000,force=True)
                p9_roll.roll(state,midnight+1000)
                self.assertEqual(int((home/'collected').read_text()),midnight+1000)
            with closing(sqlite3.connect(home/'scores.db')) as db:
                self.assertEqual(db.execute('SELECT count(*),sum(heard) FROM events').fetchone(),(2,1))
