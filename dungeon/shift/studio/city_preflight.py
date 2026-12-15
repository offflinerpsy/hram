"""Offline preflight. No service, browser, profile, or live D1 access."""
import base64
import gzip
import hashlib
import json
import re
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FILES = {"ui": "electronic-church/public/index.html", "dungeon": "dungeon/shift/index.html"}


def require(ok, name):
    if not ok:
        raise RuntimeError(name)


def preflight():
    bodies, artifacts = {}, {}
    for key, path in FILES.items():
        raw = (ROOT / path).read_bytes()
        require(raw.decode("utf-8") and b"</html>" in raw.lower(), key + ": incomplete")
        data = base64.b64encode(gzip.compress(raw, compresslevel=4, mtime=0))
        require(len(data) < 1_999_000, key + ": oversized D1 row")
        require(gzip.decompress(base64.b64decode(data, validate=True)) == raw, key + ": gzip")
        bodies[key] = data.decode("ascii")
        artifacts[key] = dict(path=path, sha256=hashlib.sha256(raw).hexdigest(),
                              bytes=len(raw), packedBytes=len(data))
    require(sqlite3.sqlite_version_info >= (3, 35), "need SQLite >= 3.35")
    book = Path(__file__).with_name("WEB-RELEASE.ru.md").read_text(encoding="utf-8")
    sql, = re.findall(r"\x60{3}sql\n(.*?)\n\x60{3}", book, re.S)
    require(len(sql.encode()) < 100_000, "statement size")
    # Run the exact documented statement against in-memory fixtures only.
    for stamp in (int, str):
        db = sqlite3.connect(":memory:")
        try:
            db.execute("CREATE TABLE current(name TEXT PRIMARY KEY, at INTEGER NOT NULL, body TEXT NOT NULL)")
            db.executemany("INSERT INTO current VALUES(?,?,?)", [
                ("ui", 1800000000001, "city-old"), ("dungeon", 1800000000002, "room-old"),
                ("memory", 1800000000003, "unchanged")])

            def snapshot():
                return {k: (at, body) for k, at, body in db.execute("SELECT name,at,body FROM current")}

            def exchange(params, n):
                prior = db.total_changes
                db.execute(sql, params)
                require(db.total_changes - prior == n, "unexpected changed count")

            before = snapshot()
            args = [stamp(1800000000001), "city-old", stamp(1800000000002), "room-old",
                    stamp(1800000000004), bodies["ui"], bodies["dungeon"]]
            for position, value in [(0, stamp(1800000000000)), (1, "city-changed"),
                                    (2, stamp(1800000000000)), (3, "room-changed"),
                                    (4, stamp(1800000000002))]:
                wrong = args.copy()
                wrong[position] = value
                exchange(wrong, 0)
                require(snapshot() == before, "conflict touched data")
            exchange(args, 2)
            after = snapshot()
            require(after["memory"] == before["memory"], "unrelated snapshot changed")
            for key in FILES:
                require(after[key] == (1800000000004, bodies[key]), "wrong artifact")
            exchange(args, 0)
            require(snapshot() == after, "retry rewrote data")
            exchange([args[4], args[5], args[4], args[6], stamp(1800000000005), args[1], args[3]], 2)
            restored = snapshot()
            for key in FILES:
                require(restored[key] == (1800000000005, before[key][1]), "wrong rollback")
            require(restored["memory"] == before["memory"], "rollback touched memory")
        finally:
            db.close()
    return {"scope": "offline-only", "sqlite": sqlite3.sqlite_version, "artifacts": artifacts}


if __name__ == "__main__":
    print(json.dumps(preflight(), indent=2))
