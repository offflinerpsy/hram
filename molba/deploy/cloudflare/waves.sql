CREATE VIEW waves_v2 AS
WITH RECURSIVE
  sizes(slot, weight, n) AS (
    VALUES (0,3,2),(1,2,2),(2,2,2),(3,2,2),(4,2,2),(5,3,2),(6,2,2),(7,1,2),(8,1,2),
           (9,16,7),(10,9,6),(11,12,6),(12,10,7),(13,7,6)
  ),
  turn(k) AS (VALUES(0) UNION ALL SELECT k+1 FROM turn WHERE k<15),
  -- Freeze one shuffle and one initial phrase offset per slot for this SELECT.
  seeds AS MATERIALIZED (
    SELECT *, slot>=9 AS focus, random() AS rank, (random() & 65535) % n AS start
    FROM sizes
  ),
  -- Consecutive copies of each slot occupy different groups (weight <= 18).
  spread AS (
    SELECT slot, focus, n, start,
      (row_number() OVER (PARTITION BY focus ORDER BY rank, slot, k)-1) % 18 AS g
    FROM seeds CROSS JOIN turn WHERE k<weight
  ),
  -- Step five visits every group modulo 18 and spreads even the rarest slot.
  waves AS (
    SELECT slot, n, start,
      4*((g*5)%18) + row_number() OVER (PARTITION BY g ORDER BY focus DESC, random()) - 1 AS pos
    FROM spread
  )
SELECT pos, slot, (start+row_number() OVER (PARTITION BY slot ORDER BY pos)-1) % n AS first
FROM waves;
