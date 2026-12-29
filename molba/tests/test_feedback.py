"""Distribution, actual committed work, phase reference and private link regression."""
import asyncio
import hashlib
import json
import math
from pathlib import Path
import random
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from molba import feedback as fb, wire, engine

T = 1797107000000


def stats(q, now, amounts):
    q.publish(dict(updated_at=now/1000, focus=dict(zip(fb.adaptive.FINANCE, amounts)),
                   money_60s=sum(amounts),events_60s=sum(amounts)+20,
                   running_now=12, running=True, workers=200, lag_ms=1,
                   learned_uses=3, growth='growing', ceiling=10000, total_events=7844))
    return wire.read(q.state/'pulse.json')


class Feedback(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.a, self.b = (Path(temp.name)/x for x in ('a', 'b'))
        self.a.mkdir(); self.b.mkdir()
        self.mac, self.linux = fb.Chorus(self.a,1), fb.Chorus(self.b,2)
        self.now = wire.utc_ms()
        self.equal = list(fb.BASE)
        self.excess = [900,25,25,25,25]

    def test_no_sign_reversal_after_clipping(self):
        rng = random.Random(20261229)
        for counts in [[29,17,15,17,22]] + [[rng.randrange(500) for _ in fb.BASE] for _ in range(2000)]:
            d = fb.deficit(counts)
            for weights in (fb.distribution([0.] * 5, counts), fb.distribution(d)):
                self.assertAlmostEqual(sum(weights), fb.MASS)
                for w, display, base, delta in zip(weights, fb.centiweights(weights), fb.BASE, d):
                    self.assertGreaterEqual((w - base) * delta, 0)
                    self.assertGreaterEqual((display - 100 * base) * delta, 0)
        self.assertGreater(fb.distribution([0.] * 5, [29,17,15,17,22])[0], 22)
        for i in range(4):
            self.mac.update(self.now + i * 10001, [29,17,15,17,22], 0)
        self.assertGreater(self.mac.local[0], 22)

    def test_local_cycles_depend_on_the_text_and_its_order(self):
        self.assertEqual(fb.reading('личное',3,b''), hashlib.blake2s(('личное\n'*3).encode(),digest_size=16).digest())
        self.assertNotEqual(fb.reading('abc',2,b''),fb.reading('abc',1,b''))
        self.assertNotEqual(fb.reading('abc',2,b''),fb.reading('abc',2,b'prev'))
        self.assertNotEqual(fb.reading('абв',2,b''),fb.reading('абг',2,b''))

    def test_policy_limits_and_mass_for_pathological_counts(self):
        rng = random.Random(5)
        for _ in range(400):
            d = [rng.uniform(-.12,.12) for _ in fb.BASE]
            weights = fb.distribution(d,[rng.randrange(4000) for _ in fb.BASE],rng.randrange(-1,5))
            self.assertEqual(sum(fb.centiweights(weights)),7500)
            self.assertAlmostEqual(sum(weights),75)
            self.assertGreater(min(weights),0)
        self.assertEqual(fb.deficit([1,2,3,4,5]),[0.]*5)
        self.assertEqual(fb.distribution([0.]*5),list(fb.BASE))

    def test_counterfactual_peer_and_cloud_choices_expire_without_retraining(self):
        at=self.now
        wire.write(self.a/'incoming.json',dict(packet=[1,2,at,self.excess,-1,0]))
        wire.write(self.a/'hint.json',dict(topic=4,at=at))
        self.mac.update(at,self.equal,1)
        arms=[self.mac.decide(i/100)[1] for i in range(7500)]
        self.assertTrue(any(r[1] for r in arms))
        self.assertTrue(any(r[2] for r in arms))
        self.mac.update(at+wire.TTL+1,self.equal,1)
        self.assertEqual(self.mac.mixed,self.mac.local)
        self.assertNotEqual(self.mac.mixed,self.mac.final)
        self.mac.update(at+65001,self.equal,1)
        self.assertEqual(self.mac.local,self.mac.final)

    def test_two_way_receipts_audit_no_personal_fields_or_replays(self):
        at=self.now
        wire.write(self.a/'hint.json',dict(topic=1,at=at))
        a=stats(self.mac,at,self.equal)
        b=stats(self.linux,at,self.excess)
        self.assertTrue(wire.valid(a,1))
        self.assertFalse(wire.valid(dict(a,secret='not allowed'),1))
        payload=wire.receive(self.b,wire.packet(a),at)
        self.assertEqual(payload[2],b)
        with patch.object(wire,'write',side_effect=AssertionError('double apply')):
            self.assertEqual(wire.receive(self.b,wire.packet(a),at+6000)[2],b)
        with self.assertRaises(ValueError):
            wire.receive(self.b,wire.packet(dict(a,focus=self.excess)),at+6000)
        with self.assertRaises(ValueError):
            wire.receive(self.b,wire.packet(a),at+23000)
        self.assertTrue(wire.connected(self.a,payload,at,at,at+500))
        self.assertFalse(wire.connected(self.a,payload,at+1,at,at+500))
        self.assertFalse(wire.connected(self.a,[at,at+6000,b],at,at,at+500))
        self.assertFalse(wire.connected(self.a,[at,at,dict(b, cpu='hidden')],at,at,at+500))
        self.linux.update(at+800,self.excess,1)
        self.mac.update(at+800,self.equal,1)
        self.assertEqual(self.linux.hint,1)
        self.assertEqual(self.mac.peer_at,self.linux.peer_at)
        self.assertEqual(self.linux.peer_at,at)
        self.assertNotEqual(self.mac.final,self.mac.local)
        self.assertNotEqual(self.linux.final,self.linux.local)
        self.linux.update(at+23000,self.excess,1)
        self.assertEqual((self.linux.peer_at,self.linux.hint),(0,-1))
        self.assertEqual(self.linux.local,self.linux.final)

    def test_budget_summary_and_stale_peer_recovery(self):
        a=stats(self.mac,self.now,self.equal)
        b=stats(self.linux,self.now,self.excess)
        self.assertEqual((b['ceiling'],b['mode'],b['lifetime']),(10000,1,7844))
        self.assertTrue(wire.valid(b,2))
        first=wire.receive(self.b,wire.packet(a),self.now)
        self.assertTrue(wire.connected(self.a,first,a['at'],first[1]-10,first[1]+10))
        with self.assertRaises(ValueError):
            wire.receive(self.b,wire.packet(dict(a,at=self.now-1)),self.now)
        self.mac.update(self.now+23000,self.equal,2)
        self.assertEqual(self.mac.peer_at,0)
        ts=self.now+25000
        retry=stats(self.mac,ts,self.equal)
        stats(self.linux,ts,self.excess)
        with patch.object(wire,'utc_ms',return_value=ts):
            answer=wire.receive(self.b,wire.packet(retry),ts)
            self.assertTrue(wire.connected(self.a,answer,ts,ts,ts+100))
        self.mac.update(ts+100,self.equal,2)
        self.assertEqual(self.mac.peer_at,ts)
        self.assertNotEqual(self.mac.local,self.mac.mixed)

    def test_schema_fail_closed(self):
        a=stats(self.mac,self.now,self.equal)
        for pair in [dict(rate=0),dict(site=True),dict(focus=[1]*5),dict(gain=float('nan')),
                     dict(ceiling=25),dict(mode=8),dict(lifetime=-1),dict(online='1'),dict(cpu=-1),dict(busy=201),dict(weights=[7500]),
                     dict(windows=[[T,1,2,1,1,0,1]]),dict(hint=99),dict(money=None)]:
            self.assertFalse(wire.valid(dict(a,**pair),1),pair)
        for value in [None,True,[],[1,2,T,self.equal,1,0],[1,1,self.now,[True]*5,0,0],
                      [1,1,self.now,[1]*5,-1,self.now+20000],{'data':1}]:
            self.assertFalse(wire.compatible(value,1,self.now))
        self.assertFalse(wire.valid_window([T,1,.9,.9,1,0,0]))
        self.assertFalse(wire.valid_window([T,1,.9,.1,-1,0,0]))
        (self.a/'pulse.json').write_text(' '*5000)
        self.assertEqual(wire.read(self.a/'pulse.json'),{})

    def test_feedback_retained_cpu_guard_backoff_and_invalid_state(self):
        self.mac.update(self.now,self.excess,1)
        self.assertLess(self.mac.display[0],2200)
        other=fb.Chorus(self.a,1)
        self.assertEqual(other.bias,self.mac.bias)
        self.assertEqual(other.steps,1)
        other.cpu=15.
        other.update(self.now+11000,self.equal,1)
        self.assertLess(other.gain,self.mac.gain)
        for i in range(80):
            other.update(self.now+11000*(i+2),self.equal,1)
        self.assertAlmostEqual(other.gain,.15)
        self.assertEqual(other.display[0],2200)
        (self.a/'policy.json').write_text('null')
        self.assertEqual(fb.Chorus(self.a,1).steps,0)

    def test_phase_vector_uniform_aligned_opposite_and_gap(self):
        q=fb.Phase(T)
        for j in range(60):
            q.add(T+j*1000,4 if j%4==0 else 0,1)
        self.assertFalse(q.windows(T+59000))
        r=q.windows(T+60000)[0]
        self.assertEqual(r[:2],[T+60000,60])
        self.assertAlmostEqual(math.hypot(*r[2:4])/r[1],1.)
        self.assertEqual(r[4],60)
        self.assertAlmostEqual(math.hypot(*r[5:])/r[4],0.)
        q.add(T+85000,10,10)
        self.assertFalse(q.windows(T+86000))
        q.add(T+50000,2,2)
        self.assertFalse(q.windows(T+52000))

    def test_time_warp_is_bounded_and_never_spins(self):
        calc=lambda g,j:fb.shifted(.3,j/1000,g)
        a=[calc(.86,i) for i in range(4000)]
        self.assertGreater(min(a),.3)
        self.assertLess(max(a),1.46)
        self.assertAlmostEqual(sum(a)/len(a),calc(0,0))
        self.assertTrue(all(x+y/1000 <= z+(y+1)/1000 for y,(x,z) in enumerate(zip(a,a[1:]))))

    def test_no_link_by_default(self):
        self.assertIsNone(fb.configured(self.a))
        for val in (True,0,3,'1'):
            wire.write(self.a/'link.json',{'site':val})
            self.assertIsNone(fb.configured(self.a))


if __name__=='__main__':
    unittest.main()
