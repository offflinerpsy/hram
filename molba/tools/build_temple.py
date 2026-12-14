"""Assemble one dependency-free page and a staged server from the unmodified temple."""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import subprocess
from temple_rites import merge

ROOT = Path(__file__).resolve().parents[1]
PANEL = ROOT/'panel'
ORIGINAL = 'c86b089e5ca481700f14ef010bc8cf8504ba66cc9504e4475c9f4c29e341ab3a'


def page():
    practices=[]
    for stem in ('prosperity','molba'):
        raw=json.loads((ROOT/'data/spells'/f'{stem}.json').read_text())
        for row in raw['spells']:
            practices.append({key:row[key] for key in ('id','theme','text','title','action','sources')})
    assert len({p['id'] for p in practices})==64
    assert all(p['theme']=='Деньги' for p in practices[:32])
    html=(PANEL/'index.html').read_text()
    parts={'CSS':(PANEL/'temple.css').read_text()+'\n'+(PANEL/'people.css').read_text()+'\n'+(PANEL/'network.css').read_text(),
           'ATLAS':(PANEL/'atlas.js').read_text(), 'NETWORK':(PANEL/'network.js').read_text(),
           'PEOPLE':(PANEL/'people.js').read_text(),
           'PRACTICES':json.dumps(practices,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c'),
           'ART':(PANEL/'scene.js').read_text(), 'UI':(PANEL/'temple.js').read_text()}
    for key,val in parts.items():
        assert html.count('{{'+key+'}}')==1,key
        html=html.replace('{{'+key+'}}',val)
    assert '<script src' not in html and 'https://' not in html
    return html


def build(original,dest):
    if original.resolve()==dest.resolve() or dest.resolve()==(ROOT.parent/'electronic-church').resolve():
        raise ValueError('Укажите отдельный каталог для проверки')
    if (dest/'state').exists():
        raise ValueError('Нужен каталог сборки без рабочего состояния')
    server=original/'server.mjs'
    if hashlib.sha256(server.read_bytes()).hexdigest()!=ORIGINAL:
        raise ValueError('Нужна исходная версия сервера из резервной копии')
    (dest/'public').mkdir(parents=True,exist_ok=True)
    shutil.copyfile(server,dest/'server.mjs')
    subprocess.run(['patch','-s','-p1','-i',str(ROOT/'deploy/temple.patch')],cwd=dest,check=True)
    for name in ['telemetry.mjs','learning.mjs','city.mjs','conductor.mjs','pulse.mjs']:
        shutil.copyfile(PANEL/name,dest/name)
    liturgy=merge(json.loads((original/'liturgy.json').read_text()))
    (dest/'liturgy.json').write_text(json.dumps(liturgy,ensure_ascii=False,indent=2)+'\n')
    (dest/'public/index.html').write_text(page())
    for file in dest.glob('*.mjs'):
        subprocess.run(['node','--check',str(file)],check=True)
    print(len((dest/'public/index.html').read_bytes()),'bytes, 64 practices')


if __name__=='__main__':
    cmd=argparse.ArgumentParser(description=__doc__)
    cmd.add_argument('original',type=Path)
    cmd.add_argument('destination',type=Path)
    args=cmd.parse_args()
    build(args.original,args.destination)
