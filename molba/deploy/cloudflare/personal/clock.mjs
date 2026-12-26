// Numerical pulse only: one D1 row, no routes, no text, no model calls.
// scheduled() runs every 5 UTC minutes. Exported for the offline test.
const MINUTE = 60_000;
const SLOT = 5 * MINUTE;
const KP_EVERY = 15 * MINUTE;
const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
const KP_MAX_BYTES = 262_144;
const KP_TIMEOUT = 8_000;

const int = x => Number.isSafeInteger(x) && x >= 0;

export function slotFor(at, previous) {
  const base = Math.floor(at / SLOT) % 5;
  return base === previous ? (base + 1) % 5 : base;
}

// Missed slots between two real runs. A replay or a late call adds nothing.
export function gapsBetween(previousAt, at) {
  if (!int(previousAt) || previousAt <= 0 || at <= previousAt) return 0;
  return Math.max(0, Math.floor((at - previousAt) / SLOT) - 1);
}

export function parseKpTime(tag) {
  if (typeof tag !== 'string') return NaN;
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.\d+)?Z?$/.exec(tag.trim());
  if (!m) return NaN;
  const stamp = m[1]+'T'+m[2]+':'+m[3]+':'+m[4]+'Z';
  const at = Date.parse(stamp);
  return Number.isFinite(at) && new Date(at).toISOString().replace('.000Z','Z') === stamp ? at : NaN;
}

// Official feed: array of rows, either objects {"time_tag":"…T06:00:00","Kp":0.0,…} or
// legacy arrays after a header. The newest valid measurement wins; 0 and 0.0 are valid.
export function parseKp(text, now) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(data)) return null;
  let best = null;
  for (const row of data) {
    const item = Array.isArray(row) ? (typeof row[0] === 'string' && row.length >= 2 ? {time_tag: row[0], Kp: row[1]} : null) :
      (row && typeof row === 'object') ? row : null;
    if (typeof item?.Kp !== 'number' && !(typeof item?.Kp === 'string' &&
        /^[0-9]+(?:\.[0-9]+)?$/.test(item.Kp.trim()))) continue;
    const kp = Number(item.Kp);
    const at = parseKpTime(item?.time_tag);
    if (!item || item.Kp == null || item.Kp === '' || !Number.isFinite(kp) || kp < 0 || kp > 9 ||
        !Number.isFinite(at) || at > now + 10 * MINUTE || now - at >= 48 * 60 * MINUTE) continue;
    if (!best || at > best.at) best = {kp, at};
  }
  return best;
}

export async function fetchKp(fetchImpl, now) {
  const res = await fetchImpl(KP_URL, {signal: AbortSignal.timeout(KP_TIMEOUT)});
  if (!res.ok || !res.body) throw Error('Kp unavailable');
  if (Number(res.headers.get('content-length')) > KP_MAX_BYTES) throw Error('Kp too large');
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > KP_MAX_BYTES) { await reader.cancel(); throw Error('Kp too large'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const parsed = parseKp(new TextDecoder().decode(bytes), now);
  if (!parsed) throw Error('Kp invalid');
  return parsed;
}

export async function tick({DB, fetch: fetchImpl = globalThis.fetch}, now = Date.now()) {
  const at = Math.floor(now / SLOT) * SLOT;
  const prev = await DB.prepare('SELECT at,ticks,slot,kp,sky_at,gaps,sky_try FROM pulse WHERE id=1').first();
  const previousAt = prev ? prev.at : 0;
  // Same or older slot: already counted. Nothing is written, nothing is fabricated.
  if (prev && previousAt >= at) return {at, ran: false, sky: 'skipped'};
  const ticks = (prev ? prev.ticks : 0) + 1;
  const slot = slotFor(at, prev ? prev.slot : -1);
  const gaps = (prev ? prev.gaps : 0) + gapsBetween(previousAt, at);
  let kp = prev ? prev.kp : null, skyAt = prev ? prev.sky_at : 0;
  const tried = prev ? prev.sky_try : 0;
  let sky = 'kept';
  if (now - tried >= KP_EVERY) {
    sky = 'offline';
    try {
      const got = await fetchKp(fetchImpl, now);
      kp = got.kp; skyAt = got.at; sky = 'live';
    } catch { /* previous value stays; the attempt itself is throttled */ }
  }
  const values = [at, ticks, slot, kp, skyAt, gaps, sky === 'kept' ? tried : now];
  if (prev) {
    const r = await DB.prepare(
      'UPDATE pulse SET at=?,ticks=?,slot=?,kp=?,sky_at=?,gaps=?,sky_try=? WHERE id=1 AND at<?')
      .bind(...values, at).run();
    if (r.meta.changes !== 1) return {at, ran: false, sky};
  } else {
    const r = await DB.prepare(
      'INSERT OR IGNORE INTO pulse(id,at,ticks,slot,kp,sky_at,gaps,sky_try) VALUES (1,?,?,?,?,?,?,?)')
      .bind(...values).run();
    if (r.meta.changes !== 1) return {at, ran: false, sky};
  }
  return {at, ran: true, sky, slot, ticks, gaps, kp};
}

export default {
  async scheduled(_controller, env) {
    await tick({DB: env.DB});
  }
};
