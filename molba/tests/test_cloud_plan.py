import sqlite3
import unittest
from collections import Counter
from pathlib import Path


class CloudPlan(unittest.TestCase):
    def test_repeated_sql_plans(self):
        sql = (Path(__file__).resolve().parents[1] / 'deploy/cloudflare/waves.sql').read_text()
        weights = [3, 2, 2, 2, 2, 3, 2, 1, 1, 16, 9, 12, 10, 7]
        lengths = [2] * 9 + [7, 6, 6, 7, 6]
        plans = set()
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.execute(sql)
        self.assertEqual(db.execute('select type from sqlite_schema').fetchall(), [('view',)])
        db.execute('pragma query_only=1')
        for _ in range(120):
            rows = db.execute('select pos, slot, first from waves_v2 order by pos').fetchall()
            self.assertEqual([row[0] for row in rows], list(range(72)))
            self.assertEqual(Counter(row[1] for row in rows), dict(enumerate(weights)))
            for base in range(0, 72, 4):
                pack = rows[base:base+4]
                self.assertEqual(len({t for _, t, _ in pack if t >= 9}), 3)
                self.assertLess(pack[-1][1], 9)
            for slot, length in enumerate(lengths):
                offsets = [x for _, t, x in rows if slot == t]
                self.assertTrue(all(0 <= x < length for x in offsets))
                if slot >= 9:
                    where = [p//4 for p,t,x in rows if t == slot]
                    gaps = [b-a for a,b in zip(where,where[1:]+[18+where[0]])]
                    self.assertLessEqual(max(gaps), 3)
                starts = Counter(offsets)
                self.assertEqual(len(starts), min(length, weights[slot]))
                self.assertLessEqual(max(starts.values()) - min(starts.values()), 1)
            plans.add(tuple(rows))
        self.assertEqual(len(plans), 120)
