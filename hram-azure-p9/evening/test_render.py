"""Optional offline end-to-end render. Requires Node, ffmpeg and ffprobe."""
import datetime as dt
import hashlib
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
from contextlib import closing, chdir
from zoneinfo import ZoneInfo


def check():
    cwd = Path.cwd()
    try:
        import send  # the production entry point sets its own cwd
    finally:
        os.chdir(cwd)
    send.tz = ZoneInfo("Europe/Minsk")
    start = dt.datetime(2026, 12, 24, tzinfo=send.tz)
    with tempfile.TemporaryDirectory() as temp, chdir(temp):
        shutil.copyfile(send.here / "mix.cjs", "mix.cjs")
        Path("state").mkdir()
        with closing(sqlite3.connect("state/scores.db")) as db, db:
            db.execute("CREATE TABLE events(key TEXT PRIMARY KEY, at INTEGER, theme INTEGER, hash TEXT, heard INTEGER)")
            db.executemany("INSERT INTO events VALUES(?,?,?,?,?)", (
                (str(i), int(start.timestamp()) * 1000 + i * 60000, i % 5,
                 hashlib.sha256(str(i).encode()).hexdigest(), i % 2)
                for i in range(-1, 1441)
            ))
        audio, meta = send.render(start.date(), Path("tracks"))
        assert (meta["events"], meta["read"], meta["themes"]) == (1440, 720, 5)
        assert (meta["seconds"], meta["channels"]) == (60, 2)
        assert meta["first"] == int(start.timestamp()) * 1000
        assert meta["last"] == meta["first"] + 1439 * 60000
        assert hashlib.sha256(audio.read_bytes()).hexdigest() == meta["sha256"]
        print("PASS: Minsk day cutoff, MP3 duration, stereo and digest. Temporary synthetic data only.")


if __name__ == "__main__":
    check()
