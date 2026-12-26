"""One text per completed intention. No new scheduler, event or model call."""
import json
from pathlib import Path

from . import feedback

CATALOG = json.loads(Path(__file__).with_name("gratitude.json").read_text(encoding="utf-8"))
LINES = CATALOG["lines"]
if (CATALOG["version"] != 1 or len(LINES) != 24 or
        [row["id"] for row in LINES] != [f"g{i:02d}" for i in range(1, 25)] or
        len({row["text"] for row in LINES}) != len(LINES) or
        any(not row["text"].startswith("Вселенная, ") or "благодарю тебя" not in row["text"]
            or row["theme"] not in CATALOG["prompts"] for row in LINES)):
    raise ValueError("Invalid gratitude collection")


def process(ordinal, cycles, previous, batch):
    """Apply exactly the same cycle operation on a separate digest chain."""
    row = LINES[ordinal % len(LINES)]
    digest = feedback.reading(row["text"], cycles, previous)
    n, c = batch.get(row["id"], (0, 0))
    batch[row["id"]] = n + 1, c + cycles
    return digest
