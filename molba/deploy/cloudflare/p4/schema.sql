-- P4: одна строка (id=1). Времена — epoch ms; counts и ideas — JSON-текст (не HTML).
CREATE TABLE IF NOT EXISTS p4 (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL,                       -- UTC минута результата, кратна 60000
  ticks INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  counts TEXT NOT NULL DEFAULT '[0,0,0,0,0]',
  best INTEGER NOT NULL DEFAULT 0 CHECK (best BETWEEN 0 AND 4),
  coherence REAL NOT NULL DEFAULT 0 CHECK (coherence >= 0 AND coherence <= 1),
  shift REAL NOT NULL DEFAULT 0,             -- средняя фаза лучшего сегмента, рад 0..2π
  aiCalls INTEGER NOT NULL DEFAULT 0,
  aiOk INTEGER NOT NULL DEFAULT 0,
  aiNextAt INTEGER NOT NULL DEFAULT 0,       -- резерв счётчика AI до этого времени
  ideas TEXT NOT NULL DEFAULT '[]',
  lockAt INTEGER NOT NULL DEFAULT 0,         -- блокировка одновременных срабатываний
  lockBy TEXT NOT NULL DEFAULT ''
);
