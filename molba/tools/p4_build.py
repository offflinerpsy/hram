"""Stage the P4 joint release from the P3 electronic-church without touching it.

    python3 tools/p4_build.py --dest <absent-directory>

Copies *.mjs, liturgy.json, personal-practices.json and public/index.html (never state/),
adds panel/p4.mjs and injects P4 by exact anchors into the staged server.mjs and the
staged personal.mjs. Fails before writing on any anchor mismatch. The page is copied
as is: the P4 UI is inserted by the owner's own assembly. A stage can be staged again.
"""
from pathlib import Path
import argparse
import hashlib
import shutil
import sys

ROOT = Path(__file__).resolve().parents[1]
PANEL = ROOT / 'panel'
FILES = ['liturgy.json', 'personal-practices.json', 'public/index.html']
SKIP = {'server.mjs', 'server.mjs.orig', 'p4.mjs'}

PERSONAL = [
    ("const MAX_FILE_MS = 2 ** 8 * 365.25 * 24 * 3600 * 1000; // beyond this Date is invalid\n",
     "const MAX_FILE_MS = 2 ** 8 * 365.25 * 24 * 3600 * 1000; // beyond this Date is invalid\n"
     "// Set only by p4.mjs in memory: swap of the input snapshot and of the dashboard view.\n"
     "export const hooks = { snapshot: null, view: null };\n"),
    ("  const ms = boost === 1 ? baseMs : Math.round(Math.max(Math.min(MIN_TICK_MS, baseMs), baseMs / boost));\n",
     "  // floorMs exists only on an in-memory P4 snapshot; validate() refuses extra keys in personal.json.\n"
     "  const floor = p?.mode === 'focus' && Number.isSafeInteger(p.floorMs) && p.floorMs >= 8_000 ? p.floorMs : MIN_TICK_MS;\n"
     "  const ms = boost === 1 ? baseMs : Math.round(Math.max(Math.min(floor, baseMs), baseMs / boost));\n"),
    ("      last = schedule(baseMs, readPersonal(nodeDir, now()), Boolean(critical), now());\n",
     "      let snap = readPersonal(nodeDir, now());\n"
     "      // Only the input snapshot may change; critical always keeps the safe base.\n"
     "      if (hooks.snapshot) snap = hooks.snapshot(snap, Boolean(critical)) ?? snap;\n"
     "      last = schedule(baseMs, snap, Boolean(critical), now());\n"),
    ("    tickSec: () => last ? Math.round(last.ms / 100) / 10 : null,\n",
     "    tickSec: () => last ? Math.round(last.ms / 100) / 10 : null,\n"
     "    wanted: () => wanted ? { ...wanted } : null,\n"
     "    scheduled: () => last ? { ...last } : null,\n"),
    ("      const body = JSON.stringify({ ...(reading.personal || { v: VERSION }), active: reading.status === 'active',\n",
     "      const shown = hooks.view ? (hooks.view(reading) ?? reading.personal) : reading.personal;\n"
     "      const body = JSON.stringify({ ...(shown || { v: VERSION }), active: reading.status === 'active',\n"),
]
SERVER = [
    ("import { createPersonal, loadPractices } from './personal.mjs';\n",
     "import { createPersonal, loadPractices } from './personal.mjs';\nimport { createP4 } from './p4.mjs';\n"),
    ("const personal=createPersonal({nodeDir,practices:loadPractices(path.join(ROOT,'personal-practices.json'))});",
     "const personal=createPersonal({nodeDir,practices:loadPractices(path.join(ROOT,'personal-practices.json'))});\n"
     "// P4 reads only the allowlisted state/p4.json and never writes it.\n"
     "const p4=createP4({nodeDir,personal});\n"),
    ("async function performRite(who, rite, index, order) {\n", "async function performRite(who, rite, index, order, override) {\n"),
    ("  try { await completeRite(who,rite,index,order); return true; }\n",
     "  try { await completeRite(who,rite,index,order,override); return true; }\n"),
    ("async function completeRite(who, rite, index, order) {\n", "async function completeRite(who, rite, index, order, override) {\n"),
    ("    text = seed;\n    source = 'corpus';\n    if (queue < maxParallel() && (!guard || modelState()==='ready')) {\n",
     "    text = seed;\n    source = 'corpus';\n"
     "    // One P4 lab text is read directly: it never goes to the oracle or the choir.\n"
     "    if (override?.text) { text = override.text; source = 'p4'; }\n"
     "    else if (queue < maxParallel() && (!guard || modelState()==='ready')) {\n"),
    ("  const results = await Promise.allSettled(wave.map((w, i) =>\n    performRite(w,rite,assignment?.indexes[i]??(i+offset),plan?'d1':undefined)));\n",
     "  const extra=p4.choose(rite,assignment,size,personal.wanted()), began=Date.now();\n"
     "  const results = await Promise.allSettled(wave.map((w, i) =>\n"
     "    performRite(w,rite,assignment?.indexes[i]??(i+offset),plan?'d1':undefined,i===extra?.slot?extra:undefined)));\n"),
    ("  personal.match(rite,assignment,done===size&&!!assignment);\n",
     "  personal.match(rite,assignment,done===size&&!!assignment);\n"
     "  // Journal and counters only after the whole wave has finished.\n"
     "  p4.finish(extra,results,done===size,Date.now()-began);\n"),
    ("  if (url.pathname === '/api/personal') return personal.serve(res, req.method === 'HEAD');\n",
     "  if (url.pathname === '/api/personal') return personal.serve(res, req.method === 'HEAD');\n"
     "  if (url.pathname === '/api/p4') return p4.serve(res, req.method === 'HEAD');\n"),
]


def injected(text, patches):
    if not all(text.count(new) == 1 for _, new in patches):
        return False
    rest = text
    for _, new in patches:
        rest = rest.replace(new, '')
    return not any(old in rest for old, _ in patches)


def patched(name, text, patches):
    if injected(text, patches):
        print(f'{name}: инъекция P4 уже есть, сохранена без изменений', file=sys.stderr)
        return text
    for old, _ in patches:
        if text.count(old) != 1:
            raise ValueError(f'Якорь {name} встречается {text.count(old)} раз: {old.strip()!r}')
    for old, new in patches:
        text = text.replace(old, new)
    return text


def build(source, dest):
    live = (ROOT.parent / 'electronic-church').resolve()
    for forbidden in (live, ROOT.resolve()):
        if dest.resolve() == forbidden:
            raise ValueError('Нужен отдельный отсутствующий каталог сборки')
    if dest.exists():
        raise ValueError(f'Каталог сборки уже существует: {dest}')
    server = patched('server.mjs', (source / 'server.mjs').read_text(), SERVER)
    personal = patched('personal.mjs', (source / 'personal.mjs').read_text(), PERSONAL)
    p4 = (PANEL / 'p4.mjs').read_text()
    for name in FILES:
        if not (source / name).is_file():
            raise ValueError(f'В источнике нет {name}')
    for name in ('personal.mjs', 'p4.mjs'):
        if '</script' in (p4 if name == 'p4.mjs' else personal).lower():
            raise ValueError(f'{name} разрывает тег script')
    copies = {p.name: p.read_bytes() for p in source.glob('*.mjs') if p.name not in SKIP}
    if 'personal.mjs' not in copies:
        raise ValueError('В источнике нет personal.mjs (нужен сервер P3)')
    dest.mkdir(parents=True)
    (dest / 'public').mkdir()
    (dest / 'server.mjs').write_text(server)
    (dest / 'personal.mjs').write_text(personal)
    (dest / 'p4.mjs').write_text(p4)
    for name, data in copies.items():
        if name != 'personal.mjs':
            (dest / name).write_bytes(data)
    for name in FILES:
        shutil.copyfile(source / name, dest / name)
    names = sorted(str(p.relative_to(dest)) for p in dest.rglob('*') if p.is_file() and p.name != 'MANIFEST.sha256')
    (dest / 'MANIFEST.sha256').write_text(''.join(
        f'{hashlib.sha256((dest / n).read_bytes()).hexdigest()}  {n}\n' for n in names))
    print(f'P4 staged: {len(names)} files, server {len(server.encode())} bytes')


if __name__ == '__main__':
    cmd = argparse.ArgumentParser(description=__doc__)
    cmd.add_argument('--dest', type=Path, required=True)
    cmd.add_argument('--source', type=Path, default=ROOT.parent / 'electronic-church')
    args = cmd.parse_args()
    build(args.source, args.dest)
