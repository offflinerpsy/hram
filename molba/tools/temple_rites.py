"""Merge authored financial calls into a staged temple without modifying user-authored entries."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOCUS = {
    "windfall": ("Деньги с неба", 16),
    "money_surprise": ("Добрая весть", 9),
    "business_offer": ("Лёгкий заработок", 12),
    "reserve": ("Полная чаша", 10),
    "debt_relief": ("Последний платёж", 7),
}

# Only replace the distributed defaults. A locally rewritten line is the owner's.
ECO_PHRASES = {
    'slide': {
        '{shaman} держит слайд: {owner} — в достатке, в здоровье, в лёгкости.':
            '{shaman} видит утро у моря. У {owner} лёгкий шаг, ясная голова и деньги в кармане.',
        'Слайд не гаснет: {owner} живёт богато и легко.':
            'В доме горит тёплый свет. У {owner} всё оплачено, и ещё остаётся на маленькие радости.',
    },
    'coin': {
        'Монета отдана матрице. Долг вернётся {owner} с процентами.':
            'Монета звенит в чаше. Пусть с каждым звоном тает долг, а в кармане всегда остаются деньги.',
    },
}


def merge(data):
    source = json.loads((ROOT / "data/spells/prosperity.json").read_text())
    old = [r for r in data['rites'] if r.get('origin') != 'molba-v1']
    if data.get('owner') in ('Алекса','Алексa'):
        data['owner'] = 'Алексея'
        if isinstance(data.get('intent'),str):
            import re
            data['intent']=re.sub(r'(?<![а-яёА-ЯЁ])Алекс[аa](?![а-яёА-ЯЁ])','Алексея',data['intent'])
    for rite in old:
        edits = ECO_PHRASES.get(rite['id'])
        if edits and isinstance(rite.get('phrases'), list):
            rite['phrases'] = [edits.get(line, line) for line in rite['phrases']]
    keys = {r['id'] for r in old}
    for code, (title, weight) in FOCUS.items():
        key = f"molba-{code}"
        if key in keys:
            raise ValueError(f"Уже есть обряд с таким кодом {key}")
        old.append({
            'id': key, 'origin': 'molba-v1', 'topic': code, 'name': title,
            'method': 'Личное намерение · достаток', 'weight': weight,
            'prompt': 'Светская формула намерения от первого лица о достатке и спокойствии. Образ — {rite}.',
            'phrases': [s['text'] for s in source['spells'] if code in s['intentions']],
        })
    data["rites"] = old
    return data


if __name__ == "__main__":
    import sys
    src, dst = map(Path,sys.argv[1:3])
    if src.resolve() == dst.resolve():
        raise ValueError("Для проверки нужен отдельный файл")
    dst.write_text(json.dumps(merge(json.loads(src.read_text())),ensure_ascii=False,indent=2)+"\n")
