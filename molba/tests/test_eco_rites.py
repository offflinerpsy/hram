"""Make the common fallback texts fit the genitive name without rewriting custom entries."""
import copy
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from tools import temple_rites
from tools.temple_rites import merge


class EcoPhrases(unittest.TestCase):
    def setUp(self):
        root=Path(self.enterContext(TemporaryDirectory()))
        corpus=root/'data/spells'
        corpus.mkdir(parents=True)
        (corpus/'prosperity.json').write_bytes((temple_rites.ROOT.parent/'examples/spells/demo.json').read_bytes())
        self.enterContext(patch.object(temple_rites, 'ROOT', root))

    def test_legacy_only_and_idempotent(self):
        old = dict(owner='Алекс\u0061', rites=[
            dict(id='slide', phrases=['{shaman} держит слайд: {owner} — в достатке, в здоровье, в лёгкости.',
                                      'Слайд не гаснет: {owner} живёт богато и легко.']),
            dict(id='coin',phrases=['мой вариант', 'Монета отдана матрице. Долг вернётся {owner} с процентами.']),
        ])
        new = merge(old)
        self.assertEqual(new['owner'], 'Алексея')
        self.assertEqual(len(new['rites'][0]['phrases']), 2)
        for s in new['rites'][0]['phrases']:
            self.assertIn('у {owner}', s.lower())
        self.assertEqual(new['rites'][1]['phrases'][0], 'мой вариант')
        phrase=new['rites'][1]['phrases'][1]
        self.assertIn('долг', phrase)
        self.assertIn('в кармане', phrase)
        self.assertNotIn('вернётся', phrase)
        self.assertEqual(new, merge(copy.deepcopy(new)))

    def test_author_variants_and_profile_are_preserved(self):
        custom = dict(id='coin', phrases=['Монета отдана матрице.', 'Спасибо за помощь.'])
        new = merge(dict(owner='Имя', rites=[copy.deepcopy(custom)]))
        self.assertEqual(new['rites'][0], custom)
        self.assertEqual(new['owner'], 'Имя')
