import json,math,re
import p4_cycle as core
# include
def program8(row):
    try:
        lines=json.loads(row['program'])
        if len(lines)!=16 or core.number(row['size'])!=4194304:return None
        m=lines[0]['experiment']
        if m.get("version")!=8 or m.get("baseline")!=8192 or m.get("programs")!=262144:return None
        if not all(type(m.get(k)) in (int,float) and math.isfinite(m[k]) for k in ("base","loss")):return None
        if not 0<=m['loss']<=m['base']<9999:return None
        unique=core.number(m['unique'],16)
        stamp=core.number(row['at'])
        out=[]
        for q in lines:
            if q['topic'] not in core.TOPICS or q['at']!=stamp or not re.fullmatch(r"Я [а-яё ,\-]{25,130}",q["text"]):return None
            out.append(dict(text=q["text"],topic=q["topic"]))
        if len(set(x['text'] for x in out))!=unique or len(set(x['topic'] for x in out))!=5:return None
        return dict(at=stamp,base=m["base"],loss=m["loss"],unique=unique,programs=m["programs"],sequence=out)
    except (ValueError,IndexError,KeyError,TypeError,AttributeError):return None
