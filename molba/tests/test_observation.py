"""Regression checks for the passive city and phase audit, without a live service."""
import copy
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_rhythm
import verify_network


class Observation(unittest.TestCase):
    def test_hour_includes_two_distinct_councils_at_the_same_time(self):
        first = dict(type='edict', actor='a', ts=1)
        own = dict(type='edict', actor='a', ts=2)
        other = dict(type='edict', actor='b', ts=2)
        before = dict(edicts=4, feed=[first])
        after = dict(edicts=6, feed=[first, own, dict(type='resonance', ts=2), other])
        self.assertEqual(verify_network.council(before, after), [own, other])
        with self.assertRaises(AssertionError):
            verify_network.council(before, dict(after, edicts=7))

    def test_no_scheduled_events_is_not_a_pass(self):
        status = {'session': 1, 'now': 5, 'city': {'next': {'at': 30000}}}
        with patch.object(verify_network, 'get', return_value=status):
            with self.assertRaisesRegex(AssertionError, 'no complete scheduled'):
                verify_network.observe(1)

    def test_different_counts_and_opposite_control(self):
        def node(site, n, sign):
            return dict(site=site, started=1000, at=80500, rate=2*n, money=n,
                        focus=[n, 0, 0, 0, 0], weights=[2200, 1300, 1700, 1300, 1000],
                        windows=[[80000, n, n, 0, n, 0, sign*n]])
        a, b = node(1, 30, 1), node(2, 6000, -1)
        info = dict(mac=1, linux=1, events=6030)
        p = dict(period=4, end=80000, aligned=dict(info, cross=1, strength=1),
                 control=dict(info, cross=-1, strength=0))
        api = dict(network=dict(linked=True, reason='ready', clockBound=40, phase=p,
                                mac={'at': a['at']}, linux={'at': b['at']}))
        other = dict(data=b, errorMs=40)
        self.assertEqual(check_rhythm.check(a, other, api)['control']['strength'], 0)
        wrong = copy.deepcopy(api)
        wrong['network']['phase']['control']['strength'] = .0001
        with self.assertRaises(AssertionError):
            check_rhythm.check(a, other, wrong)
