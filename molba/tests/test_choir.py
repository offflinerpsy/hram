from pathlib import Path
import tempfile
import unittest
import hashlib
import json
from tools.choir import request


class LocalRollback(unittest.TestCase):
    def test_queue_targets_exact_line_without_original_or_overwrite(self):
        with tempfile.TemporaryDirectory() as where:
            here=Path(where)
            p=here/'choir-model.json'
            value={'incumbent':{'text':'моя строка'},'history':[]}
            p.write_text(json.dumps({'topics':{'reserve':value}}))
            with self.assertRaises(ValueError):
                request('reserve',here)
            value['history'].append({'text':'другая строка'})
            p.write_text(json.dumps({'topics':{'reserve':value}}))
            receipt=request('reserve',here)
            q=here/'choir-undo.json'
            before=q.read_bytes()
            self.assertEqual(json.loads(before),{'id':receipt,'topic':'reserve','digest':hashlib.sha256('моя строка'.encode()).hexdigest()})
            with self.assertRaises(FileExistsError):
                request('reserve',here)
            self.assertEqual(q.read_bytes(),before)
