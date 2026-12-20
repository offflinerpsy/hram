"""Локальный обмен с Gemma. Журнал владельца и семейные данные не экспортируются."""
import hashlib
import re

RELIGIOUS = re.compile(r"\b(?:бог(?:а|у|и|ов|е|ом)?\b|бож|господ|всевыш|молит|молюсь|аминь|псал|свят|благослов|ангел|аллах|христ|мольб|жертв|шаман|церк|алтар|god\b|lord\b|pray|amen\b)", re.I)
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from .engine import atomic_write

ROOT = Path(__file__).resolve().parents[2]
GEMMA_LAB = Path.home() / "Projects" / "gemma-rsi-lab"
OUT = ROOT / "gemma_out"
VALID_INTENTS = {"money_surprise", "windfall", "business_offer", "lucky_match",
                 "health", "mood", "synchronicity", "protection", "reserve", "debt_relief"}


def export_training_data() -> Path:
    """Выборка по стабильному идентификатору, по одному примеру на текст и намерение."""
    texts = {}
    for path in sorted((ROOT / "data" / "spells").glob("*.json")):
        for spell in json.loads(path.read_text(encoding="utf-8"))["spells"]:
            texts[spell["id"]] = (spell["title"], spell["text"])
    rows = {}
    path = ROOT / "state" / "molba.db"
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as conn:
        for intent, title, freq, moon, hour, sid in conn.execute(
                "SELECT intention,spell_title,freq_hz,moon,planet_hour,spell_id "
                "FROM events ORDER BY id DESC LIMIT 20000"):
            if sid not in texts or (sid, intent) in rows:
                continue
            title, current_text = texts[sid]
            if RELIGIOUS.search(title + " " + current_text):
                continue
            rows[sid, intent] = {
                "prompt": (f"Намерение: {intent}. Луна: {moon}. Планетарный час: {hour}. "
                           f"Условная частота: {freq} Гц. Сформулируй светское намерение от первого лица. Обращаться можно только к Вселенной."),
                "completion": f"[{title}] {current_text}",
            }
    OUT.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    out_path = OUT / f"incantations_train_{stamp}.jsonl"
    with out_path.open("x", encoding="utf-8") as out:
        for record in rows.values():
            out.write(json.dumps(record, ensure_ascii=False) + "\n")
    print(f"Экспортировано {len(rows)} записей → {out_path}")
    return out_path


def import_incantations(path: Path) -> int:
    """Повторный импорт тех же строк не добавляет дубли и не меняет старые ID."""
    raw = [json.loads(line) for line in Path(path).read_text(encoding="utf-8").splitlines()
           if line.strip()]
    out_file = ROOT / "data" / "spells" / "gemma.json"
    data = json.loads(out_file.read_text(encoding="utf-8")) if out_file.exists() else {
        "tradition": "gemma-generated · авторские варианты модели",
        "source_note": "Проверены формат и длина. Редакторская проверка проводится отдельно.",
        "spells": []}
    seen = {(intent, s["text"].strip().casefold())
            for s in data["spells"] for intent in s["intentions"]}
    accepted = 0
    for row in raw:
        if not isinstance(row, dict):
            continue
        text = row.get("text") or row.get("completion")
        intent = row.get("intention")
        if not isinstance(text, str) or not isinstance(intent, str):
            continue
        text = text.strip()
        key = (intent, text.casefold())
        if not text or RELIGIOUS.search(text) or len(text) > 400 or intent not in VALID_INTENTS or key in seen:
            continue
        seen.add(key)
        suffix = hashlib.sha256((intent + "\n" + text).encode("utf-8")).hexdigest()[:16]
        data["spells"].append({"id": f"gemma-{suffix}", "title": "Намерение Gemma",
                               "intentions": [intent], "text": text, "cycles": 9})
        accepted += 1
    if accepted:
        atomic_write(out_file, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"Принято {accepted} из {len(raw)} формул → data/spells/gemma.json")
    return accepted
