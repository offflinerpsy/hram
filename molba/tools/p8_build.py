from pathlib import Path
import os,sys,json,re,subprocess,hashlib
root=Path(__file__).resolve().parents[1]
r=root/'state/releases/p8-20261213'
src=r/'before'
dst=r/'qa'
def one(s,a,b):
    assert s.count(a)==1,(a[:35],s.count(a))
    return s.replace(a,b)
def load(name):return (src/name).read_text()
s=load('p5_cycle.py')
s=one(s,'aiCalls,aiOk,p5.body AS editor','aiCalls,aiOk,p4.ideas AS program,p5.body AS editor')
s=one(s,'def cycle(state,offline=False):',(root/'tools/p8_program.py').read_text().split('# include\n')[1]+'\n\ndef cycle(state,offline=False):')
s=one(s,'                data=row.pop("editor")','''                prog=program8(row)
                if prog and prog["at"]>core.js(state/"p8-series.json").get("at",0) and -15000<=t-prog["at"]<=170000:
                    core.save(state/"p8-series.json",prog)
                data=row.pop("editor")''')
compile(s,'cycle','exec')
(dst/'p5_cycle.py').write_text(s)
s=load('p6_sync.py')
s=one(s,'    hist=ledger(S,at)','''    try:
        series=json.loads((S/'p8-series.json').read_text())
        if -15000<=at-series['at']<=200000 and len(series['sequence'])==16:
            m['series8']={k:series[k] for k in ('at','base','loss','unique','programs')}
            m['series8']['sequence']=[dict(text=o['text'],topic=o['topic']) for o in series['sequence']]
    except (OSError,KeyError,TypeError,ValueError):pass
    hist=ledger(S,at)''')
s=one(s,"    node('Cloudflare · расчёты',api['p4']['cloud']['at'],'Вычисления каждую минуту. Результаты поступают в планировщик',200000)","""    series=m.get('series8')
    title8='Серии за минуту · 262 144. Разных фраз в выбранной серии · '+str(series['unique'])+' из 16' if series else 'Вычисления каждую минуту. Результаты поступают в планировщик'
    node('Cloudflare · расчёты',api['p4']['cloud']['at'],title8,200000)""")
compile(s,'sync','exec')
(dst/'p6_sync.py').write_text(s)
h=load('index.html')
h=one(h,"int(c.todayCalls)+' из 720'","int(c.todayCalls)+' из 4 320'")
h=one(h,"['Кандидатов в минуту',num(rate)?dec(rate,1):'—'],['Кандидатов за проход',int(c.size)]","['Позиций за проход',int(c.size)],['Серий проверено',c.size===4194304?'262 144':'—']")
h=one(h,"['Согласованность чисел',pct(c.coherence)]","['Доля разных фраз',c.size===4194304?pct(c.coherence):'—']")
h=one(h,"Фазовый показатель — числовая мера совпадения фаз, не доказательство влияния или пользы","Для каждой пятиминутной серии проверяем 16 позиций. Все варианты сравниваются по повторам и разнообразию.")
h=one(h,'Кандидаты по темам:', 'Позиции по темам ·')
h=one(h,'<dl class="p4-list" id="p4-cloud"></dl>','<dl class="p4-list" id="p4-cloud"></dl><p class="p4-meta" id="gain8" hidden></p>')
h=one(h,'Численные кандидаты и LLM','Серии Cloudflare')
h=one(h,'</body>','<script>\n'+(root/'panel/series8.js').read_text()+'\n</script>\n</body>')
for b in re.findall(r'<script>(.*?)</script>',h,re.S):subprocess.run(['node','--check','-'],input=b,text=True,check=True)
assert '<title>Храм' in h and not re.search('мольб|церк|молитв',h,re.I)
(dst/'index.html').write_text(h)
print('P8 ready',len(h),hashlib.sha256(h.encode()).hexdigest()[:12])
