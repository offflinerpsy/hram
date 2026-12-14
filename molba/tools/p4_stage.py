"""Rebuild current UI and runtime into a fresh path. No state or secrets are copied."""
from pathlib import Path
import argparse
import p4_build

def once(page, key, value):
    if page.count(key) != 1:
        raise ValueError("Expected exactly one HTML anchor " + key[:40])
    return page.replace(key,value)

def assemble(source, dest):
    p4_build.build(source,dest)
    panel=p4_build.PANEL
    p=dest/'public/index.html'
    html=p.read_text()
    js=(panel/'p4.js').read_text()
    css=(panel/'p4.css').read_text()
    section=(panel/'p4.html').read_text()
    if '</script' in js.lower() or '</style' in css.lower():
        raise ValueError("Check embedded assets")
    anchor='<section class="pn" id="pn"'
    if 'id="p4"' in html:
        hh=html.index('<section class="p4" id="p4"')
        html=html[:hh]+html[html.index(anchor,hh):]
        cc=html.index(css.splitlines()[0])
        html=html[:cc]+html[html.index('</style>',cc):]
        jj=html.index('<script>\n'+js.splitlines()[0]+'\n'+js.splitlines()[1]+'\n'+js.splitlines()[2])
        if '</script>' not in html[jj:] or html[html.index('</script>',jj)+9:].lstrip()[:7]!='</body>':
            raise ValueError("P4 must be the last script")
        html=html[:jj]+html[html.index('</body>',jj):]
    html=once(html,anchor,section+'\n'+anchor)
    html=once(html,'</style>',css+'\n</style>')
    html=once(html,'</body>','<script>\n'+js+'\n</script>\n</body>')
    p.write_text(html.replace('clamp(data.boost,1,1.3)','clamp(data.boost,1,3)'))
if __name__=='__main__':
    c=argparse.ArgumentParser()
    c.add_argument('--dest',type=Path,required=True)
    c.add_argument('--source',type=Path,default=p4_build.ROOT.parent/'electronic-church')
    a=c.parse_args()
    assemble(a.source,a.dest)
