#!/usr/bin/env python3
"""Local reader and single-consumer rollback queue. Does not expose a network route."""
import argparse
import hashlib
import re

RELIGIOUS = re.compile(r"\b(?:бог(?:а|у|и|ов|е|ом)?\b|бож|господ|всевыш|молит|молюсь|аминь|псал|свят|благослов|ангел|аллах|христ|мольб|жертв|шаман|церк|алтар|god\b|lord\b|pray|amen\b)", re.I)
import json
import os
from pathlib import Path
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT.parent / 'electronic-church/state'
TOPICS = ('windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief')


def request(topic, state=STATE):
    if topic not in TOPICS:
        raise ValueError('Неизвестная тема')
    dest = state / 'choir-undo.json'
    if dest.with_suffix('.json.processing').exists():
        raise RuntimeError('Предыдущий запрос ещё обрабатывается')
    current = json.loads((state/'choir-model.json').read_text())['topics'][topic]
    if not current.get('history') or not current.get('incumbent'):
        raise ValueError('У этой темы пока нет предыдущего варианта')
    line = current['incumbent']['text']
    req = dict(id=uuid.uuid4().hex, topic=topic, digest=hashlib.sha256(line.encode()).hexdigest())
    with tempfile.NamedTemporaryFile(dir=state, mode='w') as fh:
        json.dump(req, fh)
        fh.flush()
        os.link(fh.name, dest)  # fail if a second command tries to replace this one
    return req['id']


def main():
    parser = argparse.ArgumentParser(description='Тексты Gemma остаются на этом компьютере')
    parser.add_argument('--undo', choices=TOPICS, help='Вернуть прежнюю проверенную формулу')
    args = parser.parse_args()
    if not args.undo:
        selected = json.loads((ROOT/'state/choir-accepted.json').read_text())
        for row in selected:
            print(row['topic'], '·', row['score'])
            print(row['text'])
        if not selected:
            print('Пока идёт первый отбор.')
        return
    key = request(args.undo)
    result = STATE / 'choir-undo-result.json'
    for _ in range(65):
        if result.exists():
            value = json.loads(result.read_text())
            if value.get('id') == key:
                print(value['reason'])
                return 0 if value['restored'] else 1
        time.sleep(1)
    print('Результат ещё не получен. Проверьте', result, 'и номер', key, 'до повтора.')
    return 2


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except (OSError, ValueError, RuntimeError, KeyError) as exc:
        raise SystemExit(str(exc))
