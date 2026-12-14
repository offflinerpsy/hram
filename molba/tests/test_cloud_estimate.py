import unittest
from tools.cloud_estimate import estimate, report


class Sizing(unittest.TestCase):
    def test_marginal_prices_and_batching(self):
        x = estimate(10000, 50)
        self.assertEqual(x['ticks'], 44640)
        self.assertEqual(x['decisions_min'], 33000)
        self.assertAlmostEqual(x['cost'], .10360056, places=6)
        self.assertEqual(estimate(1000000, 50)['cost'], x['cost'])
        self.assertEqual(estimate(1000, 1, 30)['ticks'], 43200)

    def test_reject_incomplete_or_out_of_scope(self):
        for args in [(0, 10), (100, 0), (10, 10, 32)]:
            with self.assertRaises(ValueError):
                estimate(*args)
        with self.assertRaises(ValueError):
            report([])
