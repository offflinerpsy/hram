"""P5 lab: phrase lab for the five P5 topics (personal affirmations only).

Independent copy of p4_lab (own DB state/p5-lab.db, ids p5-). Business vocabulary
is excluded from generation; fresh cloud ideas get priority in picks.

Contract (field ``lab`` of state/p5.json and GET /api/p5)::

    {at, choices, created, accepted, used, unique, round,
     strategies:[{name, trials, mean}],
     picks:[{id, topic, text, arm, score, source}]}

Everything lives in ``<state>/p5-lab.db`` (SQLite, bounded) and is idempotent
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
IDEA_MS = 90 * 60_000       # cloud ideas are valid for 90 minutes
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
    # P5: no business actions, clients, work or income hunting
    "клиент", "заказ", "сделк", "договор", "контракт", "оффер", "предложен", "партнёр", "партнер", "переговор",
    "доход", "подработ", "работ", "бизнес", "проект", "сотрудничеств", "предприним", "прибыл", "заработ",
    "источник", "фриланс", "портфел", "стартап", "поставщик", "покупат", "продаж", "продав", "услуг",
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
    "windfall": [['удач', 'везен', 'случайн', 'подар', 'сюрприз', 'знак', 'повез', 'интуиц'], ['радос', 'раду', 'благодар', 'лёгк', 'улыб', 'сердц', 'спокойн', 'свет', 'уверен', 'сил', 'внутренн', 'настроен'], ['мелоч', 'перемен', 'добр', 'щедрост', 'довер', 'жизн', 'чудес', 'пут', 'возможност', 'отклик', 'мгновен', 'ресурс', 'нов', 'шаг', 'удобн', 'темп', 'момент', 'хорош', 'отдых', 'спешк', 'перегружа', 'вперед', 'вперёд', 'польз', 'тёпл', 'тепло']],
    "money_surprise": [['достат', 'прибав', 'нужн', 'имел', 'имею', 'ресурс', 'необходим', 'денег', 'благополуч', 'изобил', 'хватает', 'средств', 'учет', 'учёт'], ['спокойн', 'ритм', 'лёгк', 'удобн', 'размерен', 'баланс', 'напряжен', 'сует', 'согласи', 'течени'], ['благодар', 'радос', 'раду', 'улыб', 'уверен', 'довер', 'щедрост', 'ценю', 'дом', 'опор', 'созда', 'решен', 'тревог', 'дорог', 'сокровиш', 'удобн', 'темп', 'момент', 'мгновен', 'хорош', 'отдых', 'спешк', 'перегружа', 'вперед', 'вперёд', 'польз', 'нов', 'перемен', 'шаг', 'тёпл', 'тепло']],
    "business_offer": [['путь', 'выбира', 'выбор', 'реша', 'свобод', 'прав', 'хочу', 'позволя', 'слыш', 'желан', 'подходит'], ['спокойн', 'довер', 'лёгк', 'уверен', 'внутренн', 'опор', 'опира', 'границ', 'курс', 'ценност', 'компас', 'отдых', 'ритм', 'темп'], ['благодар', 'радос', 'раду', 'улыб', 'возможност', 'душе', 'отклика', 'пространств', 'интерес', 'поворот', 'польз', 'нов', 'объяснен', 'соглаша', 'удобн', 'темп', 'момент', 'мгновен', 'хорош', 'отдых', 'спешк', 'перегружа', 'вперед', 'вперёд', 'перемен', 'шаг', 'тёпл', 'тепло']],
    "reserve": [['запас', 'резерв', 'сбережен', 'подушк', 'пополня', 'средств', 'накопл', 'прибавл', 'ресурс'], ['спокойн', 'порядок', 'контрол', 'бережн', 'размерен', 'надёж', 'устойчив', 'довер', 'опор', 'уверен', 'баланс', 'план', 'сил', 'продумыва', 'систем', 'дыш', 'защищ', 'тревог', 'голов', 'ясн'], ['благодар', 'лёгк', 'шаг', 'будущ', 'терпен', 'предусмотр', 'забот', 'близк', 'польз', 'готов', 'нов', 'действи', 'раду', 'удобн', 'темп', 'момент', 'мгновен', 'хорош', 'отдых', 'спешк', 'перегружа', 'вперед', 'вперёд', 'перемен', 'тёпл', 'тепло']],
    "debt_relief": [['долг', 'обязательств', 'освобожда', 'расста', 'сбрасыва', 'закрыт', 'закрыва', 'отпуск'], ['свобод', 'облегчен', 'лёгк', 'дыш', 'выдых', 'груз', 'тяжесть', 'легче', 'свет', 'простор', 'расслаб', 'пут', 'двигаюс', 'продвижен'], ['спокойн', 'по плану', 'благодар', 'бережн', 'шаг', 'финал', 'решимост', 'страниц', 'порядок', 'раду', 'отмеча', 'понемног', 'вперёд', 'ритм', 'план', 'перемен', 'переста', 'успех', 'улыб', 'довер', 'нов', 'сил', 'удобн', 'темп', 'момент', 'мгновен', 'хорош', 'отдых', 'спешк', 'перегружа', 'вперед', 'польз', 'тёпл', 'тепло']],
}

MIN_INTENT = 0.6          # a phrase must touch at least two intent groups of its topic


def on_topic(topic: str, text: str) -> bool:
    """Double-checked cloud phrases only need the main (first) intent group of their topic."""
    groups = _INTENT.get(topic)
    plain = _norm(text).replace("ё", "е")
    return bool(groups) and any(k.replace("ё", "е") in plain for k in groups[0])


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
        ("readiness", "Я с радостью замечаю удачу даже в мелочах"),
        ("gratitude", "Я благодарю жизнь за её тихую щедрость"),
        ("intention", "Я верю в свою удачу и слежу за добрыми знаками"),
        ("readiness", "Я встречаю каждый день с лёгким сердцем"),
        ("readiness", "Я узнаю подарок судьбы в простых вещах"),
        ("readiness", "Я замечаю удачные случайности вокруг себя"),
        ("gratitude", "Я с благодарностью принимаю нежданные подарки судьбы"),
        ("intention", "Я доверяю, что везение приходит ко мне в свой час"),
        ("gratitude", "Я улыбаюсь нежданным сюрпризам этого дня"),
        ("gratitude", "Я приветствую каждый добрый знак с благодарностью"),
        ("intention", "Я слушаю свою интуицию и следую за удачей"),
        ("readiness", "Я помню, что везение любит спокойных"),
        ("gratitude", "Я радуюсь каждой приятной случайности"),
        ("gratitude", "Я благодарю день за его маленькие чудеса"),
        ("intention", "Я впускаю удачу в свою жизнь с лёгкостью"),
        ("readiness", "Я замечаю, как добрые знаки складываются в мой путь"),
        ("intention", "Я верю, что подарок судьбы уже ждёт меня рядом"),
    ],
    "money_surprise": [
        ("intention", "Я ценю свой достаток и живу в спокойном ритме"),
        ("gratitude", "Я с благодарностью принимаю приятные прибавки к тому, что имею"),
        ("readiness", "Я замечаю, как всё нужное приходит ко мне в срок"),
        ("gratitude", "Я благодарю жизнь за её щедрые сюрпризы"),
        ("readiness", "Я встречаю приятные новости о деньгах с лёгким сердцем"),
        ("intention", "Я доверяю, что в моём доме будет всё необходимое"),
        ("gratitude", "Я радуюсь тому, что у меня уже есть"),
        ("readiness", "Я знаю, что мне хватает на всё важное"),
        ("intention", "Я живу с ощущением достатка и не тороплю события"),
        ("intention", "Я разрешаю себе иметь больше хорошего"),
        ("intention", "Я забочусь о своём благополучии с удовольствием"),
        ("readiness", "Я замечаю изобилие в простых вещах"),
        ("gratitude", "Я благодарю себя за разумные решения"),
        ("readiness", "Я чувствую опору в том, что уже создано"),
        ("gratitude", "Я встречаю прибавления с благодарностью и без тревоги"),
        ("intention", "Я верю, что мои ресурсы пополняются в нужный час"),
        ("gratitude", "Я наслаждаюсь тем, что имею, и делюсь этим с близкими"),
    ],
    "business_offer": [
        ("intention", "Я спокойно выбираю свой путь и берегу свободу решать самому"),
        ("intention", "Я выбираю то, что мне действительно по душе"),
        ("readiness", "Я доверяю своему внутреннему выбору и своим решениям"),
        ("intention", "Я оставляю за собой право сказать нет"),
        ("gratitude", "Я благодарю жизнь за свободу выбирать"),
        ("readiness", "Я замечаю, сколько возможностей вокруг меня"),
        ("intention", "Я выбираю спокойствие вместо суеты"),
        ("readiness", "Я слышу свои желания и отношусь к ним бережно"),
        ("intention", "Я решаю, что для меня важно, и не спорю с этим"),
        ("intention", "Я иду своим путём и не подстраиваюсь под чужие ожидания"),
        ("intention", "Я говорю да только тому, что мне откликается"),
        ("readiness", "Я чувствую внутреннюю свободу и легко дышу"),
        ("intention", "Я выбираю лёгкость вместо напряжения"),
        ("readiness", "Я доверяю себе в каждом решении"),
        ("gratitude", "Я благодарю себя за смелость выбрать своё"),
        ("intention", "Я оставляю себе пространство для манёвра"),
        ("intention", "Я живу по своим правилам и в своём темпе"),
    ],
    "reserve": [
        ("gratitude", "Я с благодарностью пополняю резерв для спокойной жизни"),
        ("intention", "Я спокойно откладываю часть своих средств в запас"),
        ("intention", "Я выбираю надёжные способы беречь свои сбережения"),
        ("readiness", "Я замечаю, как мой запас растёт понемногу"),
        ("intention", "Я держу свой резерв в порядке и под контролем"),
        ("intention", "Я создаю спокойную подушку для себя и близких"),
        ("gratitude", "Я благодарю себя за предусмотрительность и терпение"),
        ("intention", "Я пополняю свой запас шаг за шагом"),
        ("intention", "Я забочусь о своём будущем уже сегодня"),
        ("readiness", "Я чувствую опору в своём запасе"),
        ("intention", "Я накапливаю спокойно и без напряжения"),
        ("intention", "Я строю свой резерв маленькими шагами"),
        ("readiness", "Я доверяю своей подушке безопасности"),
        ("readiness", "Я сохраняю спокойствие, даже когда вокруг суета"),
        ("intention", "Я отношусь к своим сбережениям бережно и с уважением"),
        ("intention", "Я заранее готовлю место для своего запаса"),
        ("readiness", "Я знаю, что за мной стоит мой запас, и это даёт уверенность"),
    ],
    "debt_relief": [
        ("intention", "Я спокойно освобождаюсь от долгов шаг за шагом"),
        ("intention", "Я выбираю путь к свободе от долгов"),
        ("readiness", "Я замечаю, как обязательств становится меньше"),
        ("gratitude", "Я благодарю жизнь за каждый шаг к облегчению"),
        ("intention", "Я расстаюсь с долгами легко и без тяжести"),
        ("intention", "Я привожу свои обязательства в порядок"),
        ("readiness", "Я дышу свободнее с каждым выполненным обязательством"),
        ("intention", "Я сбрасываю груз старых обязательств"),
        ("intention", "Я закрываю свои долги спокойно и по плану"),
        ("readiness", "Я чувствую, как становится легче с каждым месяцем"),
        ("gratitude", "Я благодарю себя за решимость довести дело до финала"),
        ("intention", "Я отпускаю старые долги без сожалений"),
        ("intention", "Я иду к новой странице без старого груза"),
        ("readiness", "Я живу свободнее, чем вчера"),
        ("intention", "Я управляю своими обязательствами, а не они мной"),
        ("intention", "Я выбираю лёгкость вместо напряжения"),
        ("gratitude", "Я отмечаю каждый закрытый долг как маленькую победу"),
    ]
}
_TAILS = {
    "windfall": ['действую уверенно и без спешки', 'выбираю возможности, которые мне по душе', 'готовлю место для нового и приятного', 'иду навстречу приятным переменам', 'живу в удобном для себя темпе', 'вижу пользу в каждом небольшом шаге', 'ценю тёплые моменты рядом со мной', 'радуюсь каждому тёплому мгновению', 'дышу ровно и смотрю вперёд', 'держу при себе светлое настроение', 'отпускаю лишнее и берегу силы', 'считаю свои ресурсы с уверенностью', 'следую за тем, что откликается внутри', 'позволяю хорошему приходить без усилий', 'открываюсь новому и приятному', 'берегу внутренний свет и тепло', 'двигаюсь вперёд маленькими шагами'],
    "money_surprise": ['действую размеренно и без спешки', 'веду учёт своим средствам с уверенностью', 'выбираю размеренность вместо суеты', 'улыбаюсь каждому хорошему моменту', 'готовлю место для большего и хорошего', 'живу в удобном для себя темпе', 'иду навстречу хорошим переменам', 'позволяю себе отдыхать и восстанавливаться', 'держу баланс между тратами и желаниями', 'двигаюсь по течению без лишнего напряжения', 'вижу пользу в каждом небольшом шаге', 'берегу то, что мне дорого', 'открываюсь новому с радостью', 'дышу свободно и смотрю вперёд', 'храню тёплые моменты как сокровище', 'беру от дня лучшее и двигаюсь дальше', 'живу в согласии с собой'],
    "business_offer": ['действую в удобном для себя ритме', 'готовлю место для нового в моей жизни', 'радуюсь каждому своему шагу вперёд', 'иду навстречу интересным переменам', 'вижу пользу в каждом небольшом шаге', 'позволяю себе передумать без лишних объяснений', 'останавливаюсь и спрашиваю себя, чего я хочу', 'берегу свои границы с уважением', 'открываюсь интересным сюжетам и людям', 'живу в удобном для себя темпе', 'дышу глубже и двигаюсь дальше', 'держу свой курс ровно', 'опираюсь на свои ценности', 'отдыхаю без лишних объяснений и чувства долга', 'улыбаюсь каждому новому повороту', 'соглашаюсь только на то, что мне подходит', 'следую за своим компасом'],
    "reserve": ['действую размеренно и без спешки', 'выбираю устойчивость вместо спешки', 'считаю свои ресурсы с ясной головой', 'иду навстречу завтрашнему дню без тревоги', 'радуюсь каждому прибавлению', 'вижу пользу в каждом небольшом действии', 'живу в удобном для себя темпе', 'освобождаю место для нового', 'держу баланс между тратами и отдыхом', 'заранее продумываю свои траты', 'полагаюсь на свои силы и опыт', 'следую простому плану и не перегружаю себя', 'позволяю себе не торопиться', 'привожу в систему свои мысли и дела', 'дышу ровно и смотрю вперёд', 'улыбаюсь своему устойчивому пути', 'наслаждаюсь ощущением защищённости'],
    "debt_relief": ['действую размеренно и по плану', 'считаю свои силы реалистично и бережно', 'двигаюсь вперёд понемногу', 'радуюсь каждому маленькому продвижению', 'готовлю место для нового в моей жизни', 'вижу свет в конце этого пути', 'держу ровный ритм и не перегружаю себя', 'выдыхаю и расслабляю плечи', 'следую простому плану без спешки', 'открываюсь переменам к лучшему', 'перестаю тревожиться о том, что уже решено', 'считаю свои успехи по-доброму', 'улыбаюсь своему продвижению вперёд', 'просыпаюсь с ощущением простора', 'доверяю процессу и не тороплю события', 'берегу свои силы для главного', 'наслаждаюсь ощущением простора и движения вперёд'],
}
_JOINS = (" и ", ". Я ")
# a cloud clause may serve as a tail only when it is a plain first-person verb phrase
_TAIL_RE = re.compile(r"^[а-яё]+(?:аю|ую|ю|юсь|усь|ою|ею|му|рчу|жу|шлю|ошу|ншу|щу|ем|им)\b [а-яё ,\-]+$")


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
                and c.split()[0].endswith(("аю", "ую", "ю", "юсь", "усь", "ою", "ею", "му", "рчу", "жу", "шлю", "ошу", "ншу", "щу")):
            out.append(c)
    return out


def _fitness_update(con, arm: str, accepted: bool, quality: float) -> None:
    """Per-arm fitness = share of accepted fresh variants (rate) and their quality*novelty.
    Both are EWMAs in ``meta``; they steer exploration, completion posteriors stay separate."""
    for key, value in (("fitr:" + arm, 1.0 if accepted else 0.0), ("fitq:" + arm, quality if accepted else 0.0)):
        row = con.execute("select v from meta where k=?", (key,)).fetchone()
        old = row[0] / 1000.0 if row else (0.5 if key.startswith("fitr") else 0.0)
        con.execute("insert into meta(k, v) values(?,?) on conflict(k) do update set v=excluded.v",
                    (key, int(round((0.85 * old + 0.15 * value) * 1000))))


def _cloud_leads(text: str) -> list:
    """Complete first-person sentences of an accepted cloud text (hybrid leads)."""
    out = []
    for sent in re.split(r"(?<=[.!?])\s+", text):
        c = _norm(sent).strip(" .")
        if c.startswith("я ") and 5 <= len(c.split()) <= 14 and not _BANNED_TEST(c):
            out.append(c[0].upper() + c[1:])
    return out


def _BANNED_TEST(plain: str) -> bool:
    return any(b in plain.replace("ё", "е") for b in _BANNED)


def _choose_arm(rng: random.Random, posteriors: dict) -> str:
    """Thompson sampling over Beta posteriors of the strategies."""
    best, arm = -1.0, "frame"
    for name, post in posteriors.items():
        al, be = post[0], post[1]
        nov = post[2] if len(post) > 2 else 0.5
        # success posterior times a fitness weight: a stale arm needs a higher win rate
        v = rng.betavariate(max(0.5, float(al)), max(0.5, float(be))) * (0.5 + nov)
        if v > best:
            best, arm = v, name
    return arm


# ---------------------------------------------------------------- storage

def _db(state: Path) -> sqlite3.Connection:
    state.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(state / "p5-lab.db"), timeout=5)
    for sql in (
        "create table if not exists archive(topic text, style text, text text primary key, parts text, score real, at integer)",
        "create table if not exists picks(id text primary key, minute integer, topic text, text text, arm text, source text, score real, at integer, lead text)",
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
    fit = {}
    for k, v in con.execute("select k, v from meta where k like 'fitr:%' or k like 'fitq:%'"):
        fit.setdefault(k[5:], {})[k[:4]] = v / 1000.0
    for name in out:
        f = fit.get(name, {})
        rate, q = f.get("fitr", 0.5), f.get("fitq", 0.5)
        out[name].append(0.5 * rate + 0.5 * q)  # fitness: fresh share + quality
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
    """Build the ``lab`` field. Pure with respect to everything but p5-lab.db."""
    state = Path(state)
    if state.suffix == ".json":
        state = state.parent
    cloud = cloud if isinstance(cloud, dict) else {}
    personal = personal if isinstance(personal, dict) else {}
    minute = int(now_ms) // MINUTE
    rng = random.Random("p5-lab-%d" % minute)
    con = _db(state)
    try:
        with con:
            con.execute("begin immediate")
            prev = con.execute("select result from runs where minute=?", (minute,)).fetchone()
            if prev:
                return json.loads(prev[0])
            used = _apply_events(con, state, int(now_ms))
            posteriors = _posteriors(con)
            cloud_ok = isinstance(cloud.get("at"), int) and not isinstance(cloud.get("at"), bool) \
                and 0 <= int(now_ms) - cloud["at"] <= ACTIVE_MS and cloud.get("status", "live") == "live"
            ideas = {}
            if cloud_ok:
                for idea in cloud.get("ideas") or []:
                    if not isinstance(idea, dict) or idea.get("topic") not in TOPICS:
                        continue
                    at = idea.get("at")
                    if not isinstance(at, int) or isinstance(at, bool) or not (0 <= int(now_ms) - at <= IDEA_MS):
                        continue
                    text = sanitize(idea.get("text"))
                    if text and on_topic(idea["topic"], text) \
                            and text not in {x["text"] for x in ideas.get(idea["topic"], [])}:
                        ideas.setdefault(idea["topic"], []).append({"text": text, "at": at, "method": idea.get("method")})
            choices = created = accepted = 0
            fresh: dict = {t: [] for t in TOPICS}
            con.execute("insert into meta(k,v) values('round',1) on conflict(k) do update set v=v+1")
            rnd = con.execute("select v from meta where k='round'").fetchone()[0]
            picked_before = {r[0] for r in con.execute("select text from picks")}
            picked_texts = set(picked_before)
            leads_pool_by_topic = {}
            for topic in TOPICS:
                leads_pool_by_topic[topic] = []
                parents = [json.loads(p) for (p,) in con.execute(
                    "select parts from (select parts, row_number() over(partition by style order by score desc, at desc) as place from archive where topic=? and parts is not null) where place<=2", (topic,)) if p]
                # duplicates are judged against what was really picked, not the unused archive
                seen = [_shingles(r[0]) for r in con.execute("select text from picks where topic=?", (topic,))]
                recent_leads = [r[0] for r in con.execute(
                    "select lead from picks where topic=? and lead is not null order by at desc, rowid desc limit 3", (topic,))]
                idea_texts = [i["text"] for i in ideas.get(topic, [])]
                tails_pool = [x for t in idea_texts for x in _cloud_tails(t)]
                leads_pool = [x for t in idea_texts for x in _cloud_leads(t)]
                leads_pool_by_topic[topic] = leads_pool
                extra = 8 if (cloud_ok and isinstance(cloud.get("best"), int) and 0 <= cloud["best"] <= 4
                              and topic == TOPICS[cloud["best"]] and ideas.get(topic)) else 0
                for _i in range(PER_TOPIC + extra):
                    choices += 1
                    arm = _choose_arm(rng, posteriors)
                    _arm0 = arm
                    untried = [i["text"] for i in ideas.get(topic, []) if i["text"] not in picked_before]
                    if _i == 0 and untried:
                        arm = _arm0 = "cloud"
                    style, text, parts, source = None, None, None, "local"
                    if arm == "cloud" and not untried:  # ideas exhausted: no random re-pick
                        _fitness_update(con, arm, False, 0.0)
                        arm = _arm0 = ("hybrid" if (tails_pool or leads_pool) else "frame")
                    if arm == "hybrid" and not tails_pool and not leads_pool:
                        _fitness_update(con, arm, False, 0.0)
                        arm = _arm0 = "mutation"
                    if arm == "cloud":
                        text = untried[0]
                        style, source = "cloud", "cloud"
                    elif arm == "hybrid":
                        # one cloud sentence only: its clauses never mix with another cloud text
                        parts = _parts(rng, topic)
                        if leads_pool and (not tails_pool or rng.random() < 0.5):
                            parts["lead"] = rng.choice(leads_pool)
                            parts["join"] = 1 if "," in parts["lead"] else 0
                        else:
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
                        if parts["tail"] not in _TAILS[topic] or parts["lead"] not in {l for _s, l in _LEADS[topic]}:
                            source = "hybrid"
                        style, text = _render(parts, rng.choice(STYLES) if rng.random() < 0.6 else None, rng)
                        if not compatible(parts):
                            continue
                    text = sanitize(text)
                    if text is None or text in picked_texts:
                        continue
                    if source == "cloud":
                        if not on_topic(topic, text):
                            continue
                    elif intent_coverage(topic, text, personal) < MIN_INTENT:
                        continue
                    sh = _shingles(text)
                    if any(_sim(sh, k) > 0.95 for k in seen):
                        continue
                    if source != "cloud" and parts["lead"] in recent_leads and arm != "cloud":
                        continue  # avoid a start repeated among the last three picks
                    accepted += 1
                    nov = 1.0 - max([_sim(sh, k) for k in seen] or [0.0])
                    seen.append(sh)
                    sc = score(topic, text, nov, personal)
                    _novelty_update(con, arm, nov)
                    _fitness_update(con, arm, True, sc * nov)
                    _arm0 = None
                    fresh[topic].append((sc, text, arm, source, style, parts))
                    if con.execute("select 1 from archive where text=?", (text,)).fetchone() is None:
                        created += 1
                        con.execute("insert or replace into origin values(?,?,?)",(text,arm,source))
                        con.execute("insert into archive(topic, style, text, parts, score, at) values(?,?,?,?,?,?)",
                                    (topic, style or "local", text,
                                     json.dumps(parts, ensure_ascii=False) if parts else None, sc, int(now_ms)))
                    else:
                        con.execute("update archive set score=max(score, ?) where text=?", (sc, text))
                if _arm0 is not None:
                    _fitness_update(con, _arm0, False, 0.0)
            picks = []
            for topic in TOPICS:
                # priority: exact fresh cloud idea of the topic, never picked before
                pick = None
                recent_leads = [r[0] for r in con.execute(
                    "select lead from picks where topic=? and lead is not null order by at desc, rowid desc limit 3", (topic,))]
                local_all = fresh[topic]
                cloud_first = [r for r in fresh[topic] if r[3] == "cloud" and r[1] not in picked_texts]
                local = [r for r in fresh[topic] if r[3] != "cloud" and r[1] not in picked_texts]
                cloud_first.sort(key=lambda r: -r[0])
                local.sort(key=lambda r: -r[0])
                fresh[topic].sort(key=lambda r: -r[0])
                pick = (cloud_first or local or [None])[0]
                if pick is None:
                    # Unheard candidates first, then least recently selected. Preserve provenance.
                    leads_all = [l for _st, l in _LEADS[topic]] + leads_pool_by_topic.get(topic, [])
                    not_recent = [l for l in leads_all if l not in recent_leads] or leads_all
                    r = None
                    for allowed in (not_recent, leads_all):
                        marks = ",".join("?" * len(allowed))
                        rows = con.execute("""select a.text, a.style, a.score, o.arm, o.source,
                                 (select max(at) from picks p where p.text=a.text) last_use
                                 from archive a join origin o on o.text=a.text
                                 where a.topic=? and (""" + " or ".join("a.text like ?" for _ in allowed) + """)
                                 order by last_use asc, a.score desc, a.text""",
                                      (topic, *["%" + l + "%" for l in allowed]))
                        r = next((row for row in rows if sanitize(row[0]) == row[0]), None)
                        if r:
                            break
                    if r is None:
                        raise ValueError("no validated phrase")
                    pick = (r[2], r[0], r[3], r[4], r[1], None)
                sc, text, arm, source, style, _p = pick
                pid = "p5-%s-%s-%s" % (topic.split("_")[0][:4], format(minute, "x"), "%04x" % rng.randrange(1 << 16))
                while con.execute("select 1 from picks where id=?", (pid,)).fetchone():
                    pid = pid[:-4] + "%04x" % rng.randrange(1 << 16)
                lead = _p.get("lead") if isinstance(_p, dict) else None
                if lead is None:
                    known_leads = [l for _st, l in _LEADS[topic]] + leads_pool_by_topic.get(topic, [])
                    lead = next((l for l in sorted(known_leads, key=len, reverse=True) if text.startswith(l)), text[:24])
                con.execute("insert into picks(id, minute, topic, text, arm, source, score, at, lead) values(?,?,?,?,?,?,?,?,?)",
                            (pid, minute, topic, text, arm, source, round(sc, 4), int(now_ms), lead))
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
            picks.append({"id": "p5-%s-%x-tmp" % (topic[:4], minute), "topic": topic, "text": text, "arm": "рамка",
                          "score": 0.3, "source": "local"})
        return {"at": int(now_ms), "choices": 0, "created": 0, "accepted": 0, "used": 0, "unique": 0, "round": 0,
                "strategies": [{"name": n, "trials": 0, "mean": 0.5} for n in ARMS.values()], "picks": picks}
    finally:
        con.close()
