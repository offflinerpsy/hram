import unittest
from tools.temple_snapshot import migrate


def fixture():
    cfg = dict(clans=[dict(id='east', name='Луна', chief='Свет')],
               rites=[dict(name='Свеча')], resonance=dict(waveSize=3))
    names = ['Свет','Ян','Вея','Яра','Мир','Тих']
    people = [dict(name=name, chief=i==0, count=i, lastRiteAt=i*8000) for i, name in enumerate(names)]
    feed = [dict(clan='Луна', shaman=names[j], type='rite', ts=20000+k,
                 rite='Свеча', text='Живая строка') for k,j in enumerate((1,5,2))]
    state = dict(oracleQueue=0, totalRites=15, tick=109, startedAt=1000, feed=feed,
                 clans=[dict(name='Луна', chief='Свет', shamans=people)])
    return state, cfg


class Import(unittest.TestCase):
    def test_continuation_is_next_in_ring_not_last_oracle_reply(self):
        state, cfg = fixture()
        state['feed'].reverse()
        result = migrate(state, cfg)
        self.assertEqual(result['waveCursor'], 2)
        self.assertEqual(result['feed'], state['feed'])
        self.assertEqual(result['lastRiteAt']['east:Ян'], 8000)
        self.assertEqual(result['tick'], 109)

    def test_archive_is_metadata_only_bounded_and_separate_from_live(self):
        state, cfg = fixture()
        lines = [f'1970-01-01T00:00:{i:02d}.020Z [rite] Луна Ян Свеча :: private' for i in range(12)]
        lines += ['1970-01-01T00:00:13.020Z [rite] Луна Тих Секрет :: private',
                  '1970-01-01T00:00:14.020Z [resonance]   Великий Резонанс :: private',
                  '1970-01-01T00:00:25.020Z [rite] Луна Ян Свеча :: private']
        recent = migrate(state, cfg, lines)['recent']
        self.assertNotIn('private', str(recent))
        self.assertEqual(len(recent['east:Ян']), 6)
        self.assertEqual(len(recent['east:Тих']), 1)
        self.assertEqual(recent['east-chief'][0]['ts'], 14020)
        self.assertEqual(recent['east:Ян'][0]['ts'], 7020)

    def test_inconsistent_and_running_states_are_rejected(self):
        for change in [dict(oracleQueue=1), dict(totalRites=10), dict(session=100), dict(feed=[])]:
            state,cfg=fixture()
            with self.assertRaises(ValueError): migrate({**state,**change},cfg)
        state,cfg=fixture()
        state['feed'][0]['shaman']='Вея'
        with self.assertRaises(ValueError): migrate(state,cfg)
