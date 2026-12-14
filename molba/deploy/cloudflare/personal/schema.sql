-- One row, id=1. Numbers only: no text, names, identifiers or logs.
CREATE TABLE IF NOT EXISTS pulse (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL,            -- ms UTC, floored to the 5-minute slot of the last true run
  ticks INTEGER NOT NULL,         -- true runs counted
  slot INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 4),
  kp REAL CHECK (kp IS NULL OR (kp >= 0 AND kp <= 9)),  -- last valid Kp, NULL until one arrives
  sky_at INTEGER NOT NULL,        -- ms UTC of the last valid Kp read, 0 if never
  gaps INTEGER NOT NULL,          -- 5-minute slots missed between true runs
  sky_try INTEGER NOT NULL        -- ms UTC of the last Kp attempt (throttles to 15 minutes)
);
