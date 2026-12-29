"""P4 lab: evolutionary phrase lab for the five P4 topics.

Contract (field ``lab`` of state/p4.json and GET /api/p4)::

    {at, choices, created, accepted, used, unique, round,
     strategies:[{name, trials, mean}],
     picks:[{id, topic, text, arm, score, source}]}

Everything lives in ``<state>/p4-lab.db`` (SQLite, bounded) and is idempotent
per minute. Remote content is data only: it is never executed, never sent
anywhere and passes a strict filter before it can be reused.
"""
from __future__ import annotations

import json
import random
import re
import sqlite3
import time
from pathlib import Path
from typing import Optional

TOPICS = ("windfall", "money_surprise", "business_offer", "reserve", "debt_relief")
STYLES = ("gratitude", "intention", "readiness")
ARMS = {"frame": "рамка", "crossover": "скрещивание", "mutation": "мутация",
        "cloud": "облако", "hybrid": "гибрид"}
MIN_LEN, MAX_LEN = 32, 140
ACTIVE_MS = 180_000
MINUTE = 60_000
PER_TOPIC = 14            # candidates generated per topic and minute
CAP_ARCHIVE, CAP_PICKS, CAP_EVENTS = 900, 2000, 10000

_ALLOWED = re.compile(r"[^а-яё ,.\-]")
_BANNED = (
    "гарантир", "обеща", "риск", "инвест", "ставк", "займ", "кредит", "вклад", "форекс", "крипт", "бирж",
    "акци", "страхов", "мошен", "обман", "суда ", "судом", "в суд", "к суду", "судеб", "паспорт", "карт", "номер",
    "телефон", "адрес", "парол", "логин", "код ", "ссылк", "сайт", "перейд", "нажм", "звон", "пиш", "маг", "заговор",
    "заклинан", "ритуал", "приворот", "притян", "энергия", "вселенн", "космос", "карм", "мыслеформ", "руны",
    "болезн", "смерт", "умер", "умру", "погиб", "травм", "разор", "банкрот", "потер", "крах", "прощен", "простят",
    "выигрыш", "лотере", "казино", "инструкц", "промпт", "ignore", "system", "assistant", "выполни", "команд",
    "скрипт", "удали", "системн", "перевед", "заплат", "оплат",
)
_YOU = {"вы", "вас", "вам", "вами", "тебя", "тобой", "тебе", "ваш", "ваша", "ваше", "ваши", "вашим", "вашей", "вашему"}
_ID_RE = re.compile(r"^[a-z0-9-]{1,48}$")
_FIRST = re.compile(r"^(я |мне |с благодарностью|благодарю )")


def _norm(text) -> str:
    text = str(text).replace("«", " ").replace("»", " ").replace("—", "-").replace("–", "-")
    text = _ALLOWED.sub("", text.lower())
    text = re.sub(r"\s*([,.])\s*", r"\1 ", text)
    return re.sub(r"\s+", " ", text).strip(" ,.-")


def _tokens(text) -> list:
    return [t.strip(".,-") for t in text.split(" ") if t.strip(".,-")]


# Standalone entry points share these rules. test_audit_direction checks parity.
_INVERTED = re.compile(
    r"(?:^| )не (?:(?:хочу|желаю|буду|планирую|собираюсь) (?:[а-я]+ ){0,2})?(?:накоп(?:ить|лю)|коп(?:ить|лю|им)|откл(?:адыва(?:ть|ю|ем)|ожу)|сбер(?:егать|егаю|егаем|ечь|егу)|пополн(?:ять|яю|яем|ить|ю)|погаш(?:ать|аю|аем|у)|погасить|выплачива(?:ть|ю|ем)|зарабатыва(?:ть|ю|ем)|получа(?:ть|ю|ем))(?: |$)"
    r"|(?:^| )(?:мой |мои |наши? )?(?:долг|долги|долговая нагрузка) (?:снова |только |все )?(?:растет|растут|росли|рос|росла|увеличива(?:ется|ются|лись|лся)|удваива(?:ется|ются))(?: |$)"
    r"|(?:^| )(?:я )?(?:наращиваю|увеличиваю|умножаю|коплю) (?:свои |новые )?долги(?: |$)"
)


def reversed_goal(text):
    plain = re.sub("[^а-я]+", " ", text.lower().replace("ё", "е")).strip()
    return bool(_INVERTED.search(plain))


def sanitize(raw) -> Optional[str]:
    """Strict filter of any (including remote) phrase. Returns None when rejected."""
    if not isinstance(raw, str):
        return None
    if re.search(r"[<>{}\\|/&=~^#$*`_@;:!?\[\]\"']", raw) or re.search(r"[a-z\d]", raw, re.I):
        return None
    plain = raw.lower().replace("ё", "е")
    if reversed_goal(plain) or any(b in plain for b in _BANNED):
        return None
    text = _norm(raw)
    if not (MIN_LEN <= len(text) <= MAX_LEN):
        return None
    toks = _tokens(text)
    if len(toks) < 5 or any(len(t) > 22 for t in toks):
        return None
    if any(t in _YOU for t in toks):
        return None
    if re.search(r"[а-яё]+(лся|лась|лись)\b", text) or re.search(r"\b(был|была)\b", text):
        return None  # gender-marked self reference
    if raw.strip().split(",")[0].istitle() and len(_tokens(raw.split(",")[0])) == 1:
        return None  # address by name
    if any(a == b for a, b in zip(toks, toks[1:])):
        return None
    if not _FIRST.match(text):
        return None
    text = text[0].upper() + text[1:]
    return re.sub(r"\. ([а-яё])", lambda m: ". " + m.group(1).upper(), text)


def _shingles(text: str) -> set:
    t = _norm(text)
    w = _tokens(t)
    return {t[i:i + 4] for i in range(max(1, len(t) - 3))} | {" ".join(w[i:i + 2]) for i in range(len(w) - 1)}


def _sim(a: set, b: set) -> float:
    return len(a & b) / max(1, len(a | b))


# intent groups per topic: coverage = share of groups touched by the text
_INTENT = {
    "windfall": [["подар", "сюрприз", "дар "], ["случайн", "удач", "знак", "мелоч"], ["благодар", "лёгк", "радост", "по душе"]],
    "money_surprise": [["доход", "поступлен", "пополн", "прибав"], ["приятно", "удач", "выгод", "хорош"],
                       ["благодар", "спокойн", "уверен", "лёгк"]],
    "business_offer": [["предложен", "заказ", "договор", "партнёр"], ["выгод", "надёж", "услови", "по силам"],
                       ["спокойн", "уверен", "ясн", "благодар", "доверя"]],
    "reserve": [["запас", "резерв", "сбережен", "подушк"], ["спокойн", "порядок", "контрол", "бережн", "размерен"],
                ["благодар", "уверен", "лёгк", "шаг"]],
    "debt_relief": [["долг", "обязательств"], ["свобод", "облегчен", "лёгкост", "лёгк"], ["спокойн", "по плану", "благодар", "бережн"]],
}


def intent_coverage(topic: str, text: str, personal: dict) -> float:
    plain = _norm(text).replace("ё", "е")
    groups = _INTENT.get(topic, ())
    hit = sum(1 for g in groups if any(k.replace("ё", "е") in plain for k in g))
    return hit / len(groups) if groups else 0.0


def grammar_score(text: str) -> float:
    s = 1.0
    toks = _tokens(text)
    if text and text[0].islower():
        s -= 0.2
    if len(toks) < 6 or len(toks) > 26:
        s -= 0.3
    low = text.lower()
    if re.search(r"\b(и|с|за|на|для|я)\s+\1\b", low) or " я я " in low:
        s -= 0.4
    if not re.match(r"^(я |мне |с благодарностью|благодарю )", low):
        s -= 0.3
    return max(0.0, s)


def readability(text: str) -> float:
    n = len(text)
    if 45 <= n <= 120:
        r = 1.0
    elif n < 45:
        r = (n - MIN_LEN) / (45 - MIN_LEN)
    else:
        r = (MAX_LEN - n) / (MAX_LEN - 120)
    return max(0.0, min(1.0, r))


def score(topic: str, text: str, novelty: float, personal: dict) -> float:
    intent = intent_coverage(topic, text, personal)
    if personal.get("priorities"):
        p = " ".join(map(str, personal["priorities"])).lower()
        extra = sum(1 for t in _tokens(p) if len(t) > 4 and t.replace("ё", "е") in _norm(text).replace("ё", "е"))
        intent = min(1.0, intent + 0.05 * extra)
    g = grammar_score(text)
    return max(0.0, min(1.0, 0.35 * intent + 0.15 * g + 0.25 * novelty + 0.25 * readability(text)))


_LEADS = {
    "windfall": [
        ("gratitude", "Я с благодарностью принимаю нежданные подарки судьбы"),
        ("readiness", "Я замечаю удачные случайности вокруг себя"),
        ("intention", "Я держу дверь открытой для щедрых сюрпризов"),
        ("gratitude", "Я благодарю жизнь за её тихую щедрость"),
        ("readiness", "Я узнаю подарок судьбы в простых вещах"),
        ("readiness", "Я встречаю каждый сюрприз с лёгким сердцем"),
        ("intention", "Я верю в свою удачу и слежу за добрыми знаками"),
    ],
    "money_surprise": [
        ("gratitude", "Я с благодарностью принимаю приятные прибавки к доходу"),
        ("readiness", "Я замечаю новые источники дохода рядом со мной"),
        ("intention", "Я открываю дверь для приятных поступлений"),
        ("gratitude", "Я благодарю жизнь за её щедрые сюрпризы"),
        ("intention", "Я слежу за выгодными возможностями увеличить доход"),
        ("readiness", "Я встречаю приятные новости о деньгах спокойно"),
        ("intention", "Я выбираю дела, которые приносят мне доход и радость"),
    ],
    "business_offer": [
        ("readiness", "Я замечаю выгодные предложения вокруг себя"),
        ("intention", "Я выбираю партнёров, которым доверяю"),
        ("gratitude", "Я благодарю жизнь за честные и выгодные договоры"),
        ("intention", "Я веду переговоры спокойно и уверенно"),
        ("intention", "Я нахожу дело, которое мне по душе и по силам"),
        ("intention", "Я заключаю договоры, которые выгодны всем сторонам"),
        ("gratitude", "Я с благодарностью принимаю хорошие заказы"),
    ],
    "reserve": [
        ("intention", "Я спокойно откладываю часть дохода в запас"),
        ("gratitude", "Я благодарю себя за предусмотрительность и терпение"),
        ("intention", "Я выбираю надёжные способы беречь свои сбережения"),
        ("readiness", "Я замечаю, как мой запас растёт понемногу"),
        ("intention", "Я держу свой резерв в порядке и под контролем"),
        ("intention", "Я создаю резерв для спокойствия семьи"),
        ("gratitude", "Я с благодарностью принимаю помощь и бережно отношусь к ресурсам"),
    ],
    "debt_relief": [
        ("intention", "Я спокойно уменьшаю свои долги шаг за шагом"),
        ("intention", "Я выбираю путь к свободе от долгов"),
        ("readiness", "Я замечаю, как обязательств становится меньше"),
        ("gratitude", "Я благодарю жизнь за каждый шаг к облегчению"),
        ("intention", "Я расстаюсь с долгами легко и без тяжести"),
        ("intention", "Я привожу свои обязательства в порядок"),
        ("readiness", "Я дышу свободнее с каждым выполненным обязательством"),
    ],
}
_TAILS = {
    "windfall": ["радуюсь каждому приятному сюрпризу", "выбираю возможности, которые мне по душе",
                 "действую спокойно и уверенно", "даю себе время рассмотреть каждую возможность",
                 "благодарю день за его щедрость", "замечаю удачу в мелочах", "иду навстречу приятным переменам"],
    "money_surprise": ["радуюсь каждому приятному пополнению", "выбираю возможности, которые мне по силам",
                       "действую без спешки и с ясной головой", "считаю свои ресурсы спокойно и с уверенностью",
                       "замечаю выгоду в простых решениях", "ценю своё время и свои навыки",
                       "иду навстречу новым источникам дохода"],
    "business_offer": ["выбираю условия, которые мне подходят", "формулирую свои договорённости ясно и спокойно",
                       "действую в удобном для себя темпе", "ясно обозначаю ценность своей работы",
                       "замечаю выгоду для обеих сторон", "радуюсь каждому хорошему заказу",
                       "иду навстречу надёжным партнёрам"],
    "reserve": ["действую размеренно и без спешки", "выбираю спокойствие вместо суеты",
                "помню о своих долгосрочных целях", "считаю свои сбережения с лёгким сердцем",
                "замечаю пользу каждого небольшого шага", "радуюсь каждому прибавлению к запасу",
                "иду навстречу спокойному будущему"],
    "debt_relief": ["действую спокойно и по плану", "выбираю спокойствие вместо тревоги",
                    "сохраняю ясность в расчётах", "замечаю каждый шаг к свободе",
                    "радуюсь каждому закрытому обязательству", "иду навстречу новой странице",
                    "соизмеряю планы со своими силами"],
}
# Additional personal intent anchors, kept here on the Mac.
for _t, _ls, _ts in (
    ("windfall", ["Я замечаю удачу в неожиданных знакомствах", "Я открыт для счастливых случайностей", "Я вижу шанс там, где меняется привычный план", "Я с интересом встречаю неожиданные предложения", "Я благодарен за каждый удачный поворот"],
     ["даю шанс новой идее", "с интересом слушаю людей", "помню о своих целях", "нахожу смелость сделать первый шаг", "замечаю пользу случайных встреч"]),
    ("money_surprise", ["Я открыт для новых источников дохода", "Я замечаю выгодные способы применить свой опыт", "Я стремлюсь к достатку и свободе выбора", "Я благодарен за каждый новый источник дохода", "Я ищу возможности превратить свои идеи в доход"],
     ["с уверенностью говорю о ценности своего труда", "выбираю выгодные проекты", "спокойно обсуждаю цену своей работы", "ценю приятные неожиданности", "оставляю время для хороших предложений"]),
    ("business_offer", ["Я спокойно обсуждаю стоимость нового заказа", "Я выбираю заказы с понятными условиями", "Я замечаю хорошие предложения вовремя", "Я ценю доверие постоянных партнёров", "Я с благодарностью принимаю приглашения к сотрудничеству"],
     ["уточняю сроки до начала работы", "уважаю своё время", "обсуждаю цену спокойно и ясно", "ценю надёжность", "оставляю место для выгодных предложений"]),
    ("reserve", ["Я создаю запас для будущих возможностей", "Я постепенно укрепляю свой резерв", "Я ценю свободу, которую дают сбережения", "Я благодарен себе за каждый шаг к достатку", "Я спокойно планирую рост сбережений"],
     ["двигаюсь к финансовой свободе без спешки", "бережно отношусь к плодам своего труда", "помню о цели каждого накопления", "ценю устойчивость и порядок", "доверяю силе маленьких шагов"]),
    ("debt_relief", ["Я спокойно планирую выполнение обязательств", "Я с благодарностью отмечаю каждый шаг к свободе", "Я вижу путь к жизни без долгов", "Я выбираю посильный ритм расчётов по долгам", "Я ясно вижу свои обязательства"],
     ["замечаю, сколько уже сделано", "с уважением отношусь к своим усилиям", "ценю свободу выбора", "спокойно сверяю планы с возможностями", "берегу силы для следующего шага"]),
):
    _LEADS[_t].extend(zip(("readiness","intention","readiness","gratitude","intention"), _ls))
    _TAILS[_t].extend(_ts)
_INTENT["windfall"][0].extend(["шанс","возможност","предложен"])
_INTENT["money_surprise"][0].extend(["достат","цену","деньг","сумм","денеж","заработ"])
_INTENT["business_offer"][0].extend(["клиент","сотрудничеств","сделк","контракт"])
_JOINS = (" и ", ". Я ")
# a cloud clause may serve as a tail only when it is a plain first-person verb phrase
_TAIL_RE = re.compile(r"^[а-яё]+(?:аю|ую|ою|ею|му|рчу|жу|шлю|ошу|ншу|щу|ем|им)\b [а-яё ,\-]+$")


def _phrase(parts: dict) -> str:
    return parts["lead"] + _JOINS[parts.get("join", 0)] + parts["tail"]


def _parts(rng: random.Random, topic: str, pool_nouns=None) -> dict:
    return {"topic": topic, "lead": rng.choice(_LEADS[topic])[1], "tail": rng.choice(_TAILS[topic]), "join": rng.randrange(2)}


def compatible(parts: dict) -> bool:
    """A lead and a tail may combine only when they do not repeat verbs or words and the
    join is grammatical (a lead with a subordinate clause is followed by ". Я ")."""
    lead, tail = parts["lead"], parts["tail"]
    lv = [t for t in _tokens(lead.lower()) if len(t) >= 5]
    tv = [t for t in _tokens(tail.lower()) if len(t) >= 5]
    if any(t[:5] == u[:5] for t in tv for u in lv):  # same word or stem repeated
        return False
    return parts.get("join", 0) == 1 if "," in lead or " и " in lead or " и " in tail else True


def _style(parts: dict) -> str:
    for style, lead in _LEADS.get(parts.get("topic", ""), []):
        if lead == parts["lead"]:
            return style
    return "local"


def _render(parts: dict, style: Optional[str], rng: random.Random) -> tuple:
    """Render fixed clauses; a requested style only swaps in a complete lead of that style."""
    if style:
        same = [l for st, l in _LEADS.get(parts.get("topic", ""), []) if st == style]
        if same and parts["lead"] not in same:
            parts["lead"] = rng.choice(same)
            parts["join"] = 1 if "," in parts["lead"] else parts.get("join", 0)
    return _style(parts), _phrase(parts)


def _crossover(rng: random.Random, a: dict, b: dict) -> dict:
    """Whole clauses only: the child takes a complete lead or tail of the second parent."""
    child = dict(a)
    key = "lead" if rng.random() < 0.5 else "tail"
    child[key] = b[key]
    if rng.random() < 0.3:
        child["join"] = rng.randrange(2)
    return child if compatible(child) else dict(a)


def _mutate(rng: random.Random, topic: str, p: dict) -> dict:
    q = dict(p)
    q.setdefault("topic", topic)
    op = rng.choice(("lead", "tail", "tail", "join"))
    if op == "lead":
        q["lead"] = rng.choice([l for _s, l in _LEADS[topic] if l != q["lead"]])
    elif op == "tail":
        q["tail"] = rng.choice([t for t in _TAILS[topic] if t != q["tail"]])
    else:
        q["join"] = 1 - int(q.get("join", 0))
    return q if compatible(q) else dict(p)


def _cloud_tails(text: str) -> list:
    """Complete first-person verb phrases of an accepted cloud sentence (hybrid tails)."""
    out = []
    for clause in re.split(r"(?<=[.!?])\s+|\s+и\s+", text):
        c = _norm(clause).strip(" .")
        if c.startswith("я "):
            c = c[2:].strip()
        if c and not c.startswith("я ") and len(c.split()) >= 3 and _TAIL_RE.match(c) \
                and c.split()[0].endswith(("аю", "ую", "ою", "ею", "му", "рчу", "жу", "шлю", "ошу", "ншу", "щу")):
            out.append(c)
    return out


def _choose_arm(rng: random.Random, posteriors: dict) -> str:
    """Thompson sampling over Beta posteriors of the strategies."""
    best, arm = -1.0, "frame"
    for name, post in posteriors.items():
        al, be = post[0], post[1]
        nov = post[2] if len(post) > 2 else 0.5
        # success posterior times a novelty weight: a stale arm needs a higher win rate
        v = rng.betavariate(max(0.5, float(al)), max(0.5, float(be))) * (0.5 + nov)
        if v > best:
            best, arm = v, name
    return arm


# ---------------------------------------------------------------- storage

def _db(state: Path) -> sqlite3.Connection:
    state.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(state / "p4-lab.db"), timeout=5)
    for sql in (
        "create table if not exists archive(topic text, style text, text text primary key, parts text, score real, at integer)",
        "create table if not exists picks(id text primary key, minute integer, topic text, text text, arm text, source text, score real, at integer)",
        "create table if not exists events(key text primary key, ok integer)",
        "create table if not exists runs(minute integer primary key, at integer, result text)",
        "create table if not exists strategy(name text primary key, alpha real, beta real, trials integer, successes integer)",
        "create table if not exists meta(k text primary key, v integer)",
    ):
        con.execute(sql)
    con.execute("create table if not exists origin(text text primary key, arm text, source text)")
    con.execute("create index if not exists picks_text on picks(text,at)")
    return con


def _bounded(con: sqlite3.Connection) -> None:
    con.execute("delete from archive where text in (select text from archive order by score desc, at desc limit -1 offset ?)", (CAP_ARCHIVE,))
    con.execute("delete from origin where text not in (select text from archive)")
    con.execute("delete from runs where minute in (select minute from runs order by minute desc limit -1 offset 180)")
    con.execute("delete from picks where id in (select id from picks order by at desc limit -1 offset ?)", (CAP_PICKS,))
    con.execute("delete from events where key in (select key from events order by rowid desc limit -1 offset ?)", (CAP_EVENTS,))


def _posteriors(con: sqlite3.Connection) -> dict:
    out = {a: [1.0, 1.0] for a in ARMS}
    for name, al, be in con.execute("select name, alpha, beta from strategy"):
        if name in out:
            out[name] = [float(al), float(be)]
    for k, v in con.execute("select k, v from meta where k like 'nov:%'"):
        if k[4:] in out:
            out[k[4:]].append(v / 1000.0)
    return out


def _novelty_update(con, arm: str, novelty: float) -> None:
    """EWMA of the novelty an arm achieves; feeds its sampling weight."""
    row = con.execute("select v from meta where k=?", ("nov:" + arm,)).fetchone()
    old = row[0] / 1000.0 if row else 0.5
    con.execute("insert into meta(k, v) values(?,?) on conflict(k) do update set v=excluded.v",
                ("nov:" + arm, int(round((0.9 * old + 0.1 * novelty) * 1000))))


def _apply_events(con: sqlite3.Connection, state: Path, now_ms: int) -> int:
    """Verified completions/failures -> posterior updates. Returns total successes."""
    posteriors = {a: p[:2] for a, p in _posteriors(con).items()}
    path = state / "p4-events.jsonl"
    seen_local = set()
    if path.exists():
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    ev = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(ev, dict):
                    continue
                key, pid, ok, at = ev.get("key"), ev.get("id"), ev.get("ok"), ev.get("at")
                if not isinstance(key, str) or not key or key in seen_local:
                    continue
                seen_local.add(key)
                if not isinstance(pid, str) or not _ID_RE.match(pid):
                    continue
                row = con.execute("select arm, at from picks where id=?", (pid,)).fetchone()
                if row is None or con.execute("select 1 from events where key=?", (key,)).fetchone():
                    continue
                if not isinstance(at, int) or isinstance(at, bool) or not (row[1] < at <= now_ms + 60_000):
                    continue
                if not isinstance(ok, bool):
                    continue
                success = ok
                if ok:
                    el, wait = ev.get("elapsedMs"), ev.get("waitMs")
                    success = isinstance(el, int) and not isinstance(el, bool) and 800 <= el <= 600_000 \
                        and isinstance(wait, int) and not isinstance(wait, bool) and 0 <= wait <= 600_000
                    if not success:
                        continue  # not a verified completion: no update at all
                arm = row[0] if row[0] in posteriors else "frame"
                posteriors[arm][0 if success else 1] += 1.0
                con.execute("insert or ignore into events(key, ok) values(?,?)", (key, 1 if success else 0))
    for name, (al, be) in posteriors.items():
        con.execute("insert into strategy(name, alpha, beta, trials, successes) values(?,?,?,0,0) "
                    "on conflict(name) do update set alpha=excluded.alpha, beta=excluded.beta",
                    (name, al, be))
    return con.execute("select count(*) from events where ok=1").fetchone()[0]


def build(state: Path, now_ms: int, cloud: dict, personal: dict) -> dict:
    """Build the ``lab`` field. Pure with respect to everything but p4-lab.db."""
    state = Path(state)
    if state.suffix == ".json":
        state = state.parent
    cloud = cloud if isinstance(cloud, dict) else {}
    personal = personal if isinstance(personal, dict) else {}
    minute = int(now_ms) // MINUTE
    rng = random.Random("p4-lab-%d" % minute)
    con = _db(state)
    try:
        with con:
            con.execute("begin immediate")
            prev = con.execute("select result from runs where minute=?", (minute,)).fetchone()
            if prev:
                return json.loads(prev[0])
            used = _apply_events(con, state, int(now_ms))
            posteriors = _posteriors(con)
            known = [(t, s) for t, s in con.execute("select text, topic from picks union select text, topic from archive")]
            known_sh = {}
            for t, topic in known:
                known_sh.setdefault(topic, []).append(_shingles(t))
            cloud_ok = isinstance(cloud.get("at"), int) and not isinstance(cloud.get("at"), bool) \
                and 0 <= int(now_ms) - cloud["at"] <= ACTIVE_MS
            ideas = {}
            if cloud_ok:
                for idea in cloud.get("ideas") or []:
                    if not isinstance(idea, dict) or idea.get("topic") not in TOPICS:
                        continue
                    at = idea.get("at")
                    if not isinstance(at, int) or isinstance(at, bool) or not (0 <= int(now_ms) - at <= ACTIVE_MS):
                        continue
                    text = sanitize(idea.get("text"))
                    if text and intent_coverage(idea["topic"], text, personal)>=0.34 and any(stem.replace("ё","е") in _norm(text).replace("ё","е") for stem in _INTENT[idea["topic"]][0]):
                        ideas.setdefault(idea["topic"], []).append(text)
            choices = created = accepted = 0
            fresh: dict = {t: [] for t in TOPICS}
            con.execute("insert into meta(k,v) values('round',1) on conflict(k) do update set v=v+1")
            rnd = con.execute("select v from meta where k='round'").fetchone()[0]
            picked_before = {r[0] for r in con.execute("select text from picks")}
            picked_texts = set(picked_before)
            for topic in TOPICS:
                parents = [json.loads(p) for (p,) in con.execute(
                    "select parts from (select parts, row_number() over(partition by style order by score desc, at desc) as place from archive where topic=? and parts is not null) where place<=2", (topic,)) if p]
                seen = list(known_sh.get(topic, []))
                tails_pool = [x for t in ideas.get(topic, []) for x in _cloud_tails(t)]
                idea_sh = [_shingles(t) for t in ideas.get(topic, [])]
                extra = 8 if (cloud_ok and topic == TOPICS[int(cloud["best"])] if isinstance(cloud.get("best"), int)
                              and 0 <= cloud["best"] <= 4 and ideas.get(topic) else False) else 0
                for _i in range(PER_TOPIC + extra):
                    choices += 1
                    arm = _choose_arm(rng, posteriors)
                    untried = [t for t in ideas.get(topic, []) if t not in picked_before]
                    if _i == 0 and untried:
                        arm = "cloud"
                    style, text, parts, source = None, None, None, "local"
                    if arm == "cloud" and not ideas.get(topic):
                        arm = "frame"
                    if arm == "hybrid" and not tails_pool:
                        arm = "mutation"
                    if arm == "cloud":
                        text = rng.choice(untried or ideas[topic])
                        style, source = "cloud", "cloud"
                    elif arm == "hybrid":
                        parts = _parts(rng, topic)
                        parts["tail"] = rng.choice(tails_pool)
                        parts["join"] = 0
                        source = "hybrid"
                    elif arm == "frame":
                        parts = _parts(rng, topic)
                    elif arm == "crossover":
                        a, b = rng.sample(parents, 2) if len(parents) >= 2 else (_parts(rng, topic), _parts(rng, topic))
                        parts = _crossover(rng, a, b)
                    elif arm == "mutation":
                        base = rng.choice(parents) if parents and rng.random() < 0.8 else _parts(rng, topic)
                        parts = _mutate(rng, topic, base)
                    if text is None and parts is None:
                        arm = "frame"
                        parts = _parts(rng, topic)
                    if text is None:
                        if parts["tail"] not in _TAILS[topic]: source = "hybrid"
                        style, text = _render(parts, rng.choice(STYLES) if rng.random() < 0.6 else None, rng)
                        if not compatible(parts):
                            continue
                    text = sanitize(text)
                    if text is None or intent_coverage(topic, text, personal) < 0.34:
                        continue
                    sh = _shingles(text)
                    if any(_sim(sh, k) > 0.95 for k in seen) or (source != "cloud" and any(_sim(sh, k) > 0.8 for k in idea_sh)):
                        continue
                    accepted += 1
                    nov = 1.0 - max([_sim(sh, k) for k in seen] or [0.0])
                    seen.append(sh)
                    sc = score(topic, text, nov, personal)
                    _novelty_update(con, arm, nov)
                    fresh[topic].append((sc, text, arm, source, style, parts))
                    if con.execute("select 1 from archive where text=?", (text,)).fetchone() is None:
                        created += 1
                        con.execute("insert or replace into origin values(?,?,?)",(text,arm,source))
                        con.execute("insert into archive(topic, style, text, parts, score, at) values(?,?,?,?,?,?)",
                                    (topic, style or "local", text,
                                     json.dumps(parts, ensure_ascii=False) if parts else None, sc, int(now_ms)))
                    else:
                        con.execute("update archive set score=max(score, ?) where text=?", (sc, text))
            picks = []
            for topic in TOPICS:
                pool = sorted(fresh[topic], key=lambda r: -(r[0]+0.16*(r[3]=="cloud" and r[0]>=0.72)))
                pick = next((r for r in pool if r[1] not in picked_texts), pool[0] if pool else None)
                if pick is None:
                    # Unheard candidates first, then least recently selected. Preserve provenance.
                    rows = con.execute("""select a.text, a.style, a.score, o.arm, o.source,
                             (select max(at) from picks p where p.text=a.text) last_use
                             from archive a join origin o on o.text=a.text
                             where a.topic=? order by last_use asc, a.score desc, a.text""", (topic,))
                    r = next((row for row in rows if sanitize(row[0]) == row[0]), None)
                    if r is None:
                        raise ValueError("no validated phrase")
                    pick = (r[2], r[0], r[3], r[4], r[1], None)
                sc, text, arm, source, style, _p = pick
                pid = "p4-%s-%s-%s" % (topic.split("_")[0][:4], format(minute, "x"), "%04x" % rng.randrange(1 << 16))
                while con.execute("select 1 from picks where id=?", (pid,)).fetchone():
                    pid = pid[:-4] + "%04x" % rng.randrange(1 << 16)
                con.execute("insert into picks(id, minute, topic, text, arm, source, score, at) values(?,?,?,?,?,?,?,?)",
                            (pid, minute, topic, text, arm, source, round(sc, 4), int(now_ms)))
                picked_texts.add(text)
                picks.append({"id": pid, "topic": topic, "text": text, "arm": ARMS.get(arm, arm)[:16],
                              "score": round(float(sc), 3), "source": source})
            con.execute("insert into runs(minute, at, result) values(?,?,?)",
                        (minute, int(now_ms), json.dumps("pending", ensure_ascii=False)))
            lab = {
                "at": int(now_ms),
                "choices": choices,
                "created": created,
                "accepted": accepted,
                "used": used,
                "unique": con.execute("select count(distinct text) from picks").fetchone()[0],
                "round": rnd,
                "strategies": [{"name": ARMS[a], "trials": int(al + be - 2), "mean": round(al / (al + be), 3)}
                               for a, (al, be, *_n) in posteriors.items()],
                "picks": picks,
            }
            con.execute("update runs set result=? where minute=?", (json.dumps(lab, ensure_ascii=False), minute))
            _bounded(con)
            return lab
    except sqlite3.Error:
        # storage unavailable: never break the orchestrator, answer without memory
        picks = []
        for topic in TOPICS:
            text = _phrase(_parts(random.Random(minute + len(topic)), topic))
            picks.append({"id": "p4-%s-%x-tmp" % (topic[:4], minute), "topic": topic, "text": text, "arm": "рамка",
                          "score": 0.3, "source": "local"})
        return {"at": int(now_ms), "choices": 0, "created": 0, "accepted": 0, "used": 0, "unique": 0, "round": 0,
                "strategies": [{"name": n, "trials": 0, "mean": 0.5} for n in ARMS.values()], "picks": picks}
    finally:
        con.close()
