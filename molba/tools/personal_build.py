"""Stage a personal-focus temple from the unmodified live electronic-church.

    python3 tools/personal_build.py --dest <empty-stage-folder> [--partial]

Copies the *.mjs modules and liturgy.json (never state/), injects panel/personal.mjs
into the exact staged server.mjs and assembles the page. Fails before writing on any
anchor mismatch. --partial allows a stage without the dashboard's personal.html,
personal.css and personal.js; run the parent assembly again later for the final page.
"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
PANEL = ROOT / 'panel'
TOOLS = ROOT / 'tools'
sys.path.insert(0, str(TOOLS))
MODULES = ['telemetry.mjs', 'learning.mjs', 'city.mjs', 'conductor.mjs', 'pulse.mjs']  # kept from the source
PERSONAL = ['personal.html', 'personal.css', 'personal.js']

# (anchor in the current server, replacement). Each anchor must occur exactly once.
SERVER = [
    ("import { createCity } from './city.mjs';\n",
     "import { createCity } from './city.mjs';\nimport { createPersonal, loadPractices } from './personal.mjs';\n"),
    ("const nodeDir=path.dirname(SWARM);\n",
     "const nodeDir=path.dirname(SWARM);\n"
     "// Reads only the allowlisted personal focus; never writes it.\n"
     "const personal=createPersonal({nodeDir,practices:loadPractices(path.join(ROOT,'personal-practices.json'))});\n"),
    ("  const delay=tickMs(), at=Date.now()+delay;\n",
     "  const delay=personal.tickDelay(tickMs(),Boolean(guard?.state().critical)), at=Date.now()+delay;\n"),
    ("    city.schedule(null,[],null);\n",
     "    city.schedule(null,[],null);\n    personal.waited();\n"),
    ("  const offset = plan?.first ?? Math.floor(Math.random() * (rite.phrases?.length || 1));\n",
     "  const randomOffset = Math.floor(Math.random() * (rite.phrases?.length || 1));\n"
     "  const offset = personal.phraseOffset(rite) ?? plan?.first ?? randomOffset;\n"),
    ("  const done=results.filter(r=>r.status==='fulfilled' && r.value).length;\n",
     "  const done=results.filter(r=>r.status==='fulfilled' && r.value).length;\n"
     "  // The rite, its order (d1) and the wave size stay as planned; only the phrase start moves.\n"
     "  personal.match(rite,assignment,done===size&&!!assignment);\n"),
    ("  if (url.pathname === '/api/state') {\n",
     "  if (url.pathname === '/api/personal') return personal.serve(res, req.method === 'HEAD');\n"
     "  if (url.pathname === '/api/state') {\n"),
    ("      tick: tickNo, tickSec: liturgy.resonance?.tickSec ?? 24,\n",
     "      tick: tickNo, tickSec: personal.tickSec() ?? (liturgy.resonance?.tickSec ?? 24),\n"),
]
PAGE = [
    ('<section class="section" id="swarm">', 'personal.html', 'before'),
    ('</style>', 'personal.css', 'style'),
]


def injected(server):
    """True only when every one of our own exact replacements is present once and
    no plain anchor remains, so a deployed server can be staged again unchanged."""
    if not all(server.count(new) == 1 for _, new in SERVER):
        return False
    rest = server
    for _, new in SERVER:
        rest = rest.replace(new, '')
    return not any(old in rest for old, _ in SERVER)


def splice(text, anchor, addition, how):
    if text.count(anchor) != 1:
        raise ValueError(f'Якорь страницы встречается {text.count(anchor)} раз: {anchor!r}')
    if how == 'before':
        return text.replace(anchor, addition + '\n' + anchor)
    return text.replace(anchor, addition + '\n' + anchor)


def page(partial):
    from build_temple import page as base_page
    html = base_page()
    if partial:
        print('ЧАСТИЧНО: личный блок, стиль и скрипт не вставлены', file=sys.stderr)
        return html
    block = (PANEL / 'personal.html').read_text()
    css = (PANEL / 'personal.css').read_text()
    js = (PANEL / 'personal.js').read_text()
    assert '</script' not in js.lower() and '</style' not in css.lower(), 'Скрипт или стиль разрывают тег'
    html = splice(html, '<section class="section" id="swarm">', block, 'before')
    html = splice(html, '</style>', '/* personal.css */\n' + css, 'style')
    # The script joins the existing inline program right after its practice list.
    lines = html.split('\n')
    at = [i for i, line in enumerate(lines) if line.startswith('const practices=')]
    if len(at) != 1 or not lines[at[0]].rstrip().endswith(';'):
        raise ValueError('Не найдена единственная строка const practices=…;')
    return '\n'.join(lines[:at[0] + 1] + js.rstrip('\n').split('\n') + lines[at[0] + 1:])


def practices(original):
    """practiceId -> text for the five topics, exactly as temple_rites builds them."""
    from temple_rites import FOCUS
    source = json.loads((ROOT / 'data/spells/prosperity.json').read_text())['spells']
    liturgy = json.loads((original / 'liturgy.json').read_text())
    out, seen = {}, set()
    for rite in liturgy['rites']:
        if rite.get('origin') != 'molba-v1' or rite.get('topic') not in FOCUS or rite['topic'] in seen:
            continue
        seen.add(rite['topic'])
        corpus = set(rite.get('phrases') or [])
        if len(corpus) < 4:
            raise ValueError(f"Канонический корпус короче 4 фраз: {rite['id']}")
        rows = {s['id']: s['text'] for s in source if rite['topic'] in s['intentions'] and s['text'] in corpus}
        if not rows:
            raise ValueError(f"Практики не входят в корпус обряда {rite['id']}")
        out[rite['topic']] = rows
    if len(seen) != len(FOCUS):
        raise ValueError('В литургии нет всех пяти обрядов достатка')
    return out


def build(original, dest, partial=False):
    live = (ROOT.parent / 'electronic-church').resolve()
    if dest.resolve() == live or dest.resolve() == ROOT.resolve():
        raise ValueError('Нужен отдельный пустой каталог сборки')
    if dest.exists() and any(dest.iterdir()):
        raise ValueError(f'Каталог сборки не пуст: {dest}')
    server = (original / 'server.mjs').read_text()
    # Later releases already contain the P3 hooks. Validate all layers and retain paired modules.
    if "import { createP4 } from './p4.mjs'" in server:
        import p4_build
        from temple_rites import FOCUS
        if not p4_build.injected(server,p4_build.SERVER):
            raise ValueError("Неполная сборка P4")
        plain=server
        for prev,nxt in reversed(p4_build.SERVER):
            plain=plain.replace(nxt,prev)
        if not injected(plain) or not p4_build.injected((original/'personal.mjs').read_text(),p4_build.PERSONAL):
            raise ValueError("Неполный модуль расписания")
        mapping=json.loads((original/'personal-practices.json').read_text())
        rites=json.loads((original/'liturgy.json').read_text())['rites']
        if set(mapping)!=set(FOCUS) or not all(any(r.get('topic')==k and set(v.values())<=set(r.get('phrases',[])) for r in rites) for k,v in mapping.items()):
            raise ValueError("Нарушено соответствие практик")
        names=MODULES+['p4.mjs','personal.mjs','personal-practices.json','liturgy.json','server.mjs','public/index.html']
        if any(not (original/n).is_file() for n in names):raise ValueError('Не все файлы сборки доступны')
        (dest/'public').mkdir(parents=True)
        for n in names:shutil.copyfile(original/n,dest/n)
        (dest/'MANIFEST.sha256').write_text(''.join(hashlib.sha256((dest/n).read_bytes()).hexdigest()+'  '+n+chr(10) for n in sorted(names)))
        return
    if injected(server):
        print('Сервер уже содержит личный модуль: инъекция сохранена без изменений', file=sys.stderr)
    else:
        for anchor, _ in SERVER:
            if server.count(anchor) != 1:
                raise ValueError(f'Якорь сервера встречается {server.count(anchor)} раз: {anchor.strip()!r}')
        for anchor, replacement in SERVER:
            server = server.replace(anchor, replacement)
    mapping = practices(original)
    html = page(partial)
    for name in MODULES + PERSONAL:
        if partial and name in PERSONAL:
            continue
        if not (PANEL / name).is_file():
            raise ValueError(f'Нет файла panel/{name}')
    liturgy = (original / 'liturgy.json').read_bytes()
    for name in MODULES:
        if not (original / name).is_file():
            raise ValueError(f'В источнике нет модуля {name}')
    dest.mkdir(parents=True)
    (dest / 'public').mkdir()
    if not injected(server):
        shutil.copyfile(original / 'server.mjs', dest / 'server.mjs.orig')
    (dest / 'server.mjs').write_text(server)
    for name in MODULES:  # the site's own modules stay exactly as the source has them
        shutil.copyfile(original / name, dest / name)
    shutil.copyfile(PANEL / 'personal.mjs', dest / 'personal.mjs')
    (dest / 'liturgy.json').write_bytes(liturgy)
    (dest / 'personal-practices.json').write_text(
        json.dumps(mapping, ensure_ascii=False, separators=(',', ':')) + '\n')
    (dest / 'public/index.html').write_text(html)
    names = sorted(p.name for p in dest.iterdir() if p.is_file())
    (dest / 'MANIFEST.sha256').write_text(''.join(
        f'{hashlib.sha256((dest / n).read_bytes()).hexdigest()}  {n}\n' for n in names))
    print(f"{len(html.encode())} bytes, practices per topic: "
          + ', '.join(f'{k}={len(v)}' for k, v in mapping.items())
          + (', частичная страница' if partial else ''))


if __name__ == '__main__':
    cmd = argparse.ArgumentParser(description=__doc__)
    cmd.add_argument('--dest', type=Path, required=True)
    cmd.add_argument('--source', type=Path, default=ROOT.parent / 'electronic-church')
    cmd.add_argument('--partial', action='store_true', help='собрать без личного блока панели')
    args = cmd.parse_args()
    build(args.source, args.dest, args.partial)
