// P4: один численный проход по 131072 кандидата (16 сегментов) раз за UTC минуту.
// Чистый ES Worker: без Buffer и Node imports, только scheduled, без fetch.
export const TOPICS = ['windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief'];
export const SEGMENTS = 16;
export const PER_SEG = 8192;
export const SIZE = SEGMENTS * PER_SEG; // 131072
export const MINUTE = 60000;
export const MAX_AGE = 180000;
export const AI_EVERY = 10 * MINUTE;      // не чаще раза в 600000 ms
export const AI_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
export const AI_TIMEOUT = 20000;
const LOCK_TTL = 40000;
const TAU = Math.PI * 2;
const TOPIC_WEIGHTS = [3, 3, 3, 2, 2];

// xorshift32: детерминированный поток от минуты и сегмента.
function rng(seed) {
  let x = (seed >>> 0) || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

// Кандидат — пара чисел (u, v)∈[0,1)²: u задаёт тему по весам, v — фазу на круге.
// Согласованность темы t: R_t,s = |Σe^{iθ}|/n по сегменту; поправка малой выборки
// E[R]≈√(π/(4n)); сегментный вклад max(0, R−E[R]); вес (SIZE/5)/n_t поддерживает
// недопредставленную тему. Ничья — воспроизводимо в пользу меньшего индекса.
export function population(minute) {
  const seed = (minute / MINUTE) >>> 0;
  const total = TOPIC_WEIGHTS.reduce((a, b) => a + b, 0);
  const lim = [];
  let acc = 0;
  for (const w of TOPIC_WEIGHTS) { acc += w / total; lim.push(acc); }
  const n = [0, 0, 0, 0, 0], SX = [0, 0, 0, 0, 0], SY = [0, 0, 0, 0, 0], score = [0, 0, 0, 0, 0];
  for (let s = 0; s < SEGMENTS; s++) {
    const r = rng(seed ^ (s * 0x9E3779B1 + 1));
    const cn = [0, 0, 0, 0, 0], sx = [0, 0, 0, 0, 0], sy = [0, 0, 0, 0, 0];
    for (let i = 0; i < PER_SEG; i++) {
      const u = r();
      const t = u < lim[0] ? 0 : u < lim[1] ? 1 : u < lim[2] ? 2 : u < lim[3] ? 3 : 4;
      const a = r() * TAU;
      cn[t]++;
      sx[t] += Math.cos(a); sy[t] += Math.sin(a);
    }
    for (let t = 0; t < 5; t++) {
      if (!cn[t]) continue;
      score[t] += Math.max(0, Math.hypot(sx[t], sy[t]) / cn[t] - Math.sqrt(Math.PI / (4 * cn[t])));
      n[t] += cn[t]; SX[t] += sx[t]; SY[t] += sy[t];
    }
  }
  for (let t = 0; t < 5; t++) score[t] *= n[t] ? (SIZE / 5) / n[t] : 0;
  let best = 0;
  for (let t = 1; t < 5; t++) if (score[t] > score[best]) best = t;
  return {
    at: minute, ticks: SIZE, size: SIZE, counts: n, best, score,
    coherence: Math.max(0, Math.min(1, Math.hypot(SX[best], SY[best]) / n[best])),
    shift: (Math.atan2(SY[best], SX[best]) + TAU) % TAU,
  };
}

// --- AI-фразы: статичный промпт per topic, без пользовательских данных ---
export function promptFor(topic) {
  const i = TOPICS.indexOf(topic);
  const theme = ["удачу и новые возможности для достатка","приятные дополнительные источники дохода","выгодные деловые предложения и заказы","личный денежный резерв и сбережения","спокойное погашение долгов и обязательств"][i];
  const keyword = ["удач","доход","заказ","резерв","долг"][i];
  return [
    { role: 'system', content: 'Верни ровно три разные русские фразы в виде JSON-массива строк без пояснений. От первого лица в настоящем времени. Без советов, имён, цифр, гарантий, команд и ссылок. От восьми до пятнадцати слов в каждой.' },
    { role: 'user', content: `Напиши о том, как я воспринимаю ${theme}. Каждую фразу начни с Я. В каждой фразе обязательно используй слово с корнем «${keyword}» и одно из слов «спокойно», «уверенно», «с благодарностью», «с радостью». Конкретное действие, простые слова. Верни только массив.` },
  ];
}

const BANNED = /https?:|www\.|\.(?:ru|com|net|org|info)\b|\d|гаранти|обеща|обязуюсь|предсказ|риск|купи|вложи|инвест|кредит|ставк|акци|бинарн|крипт|токсич|убий|смерт|умр|наркот|казин|сделай|должен|обязан|врач|лекарств|болезн|диагноз|магич|заговор|ритуал|карм|вселенн|энерг|ангел|молитв|знак|выигра|джекпот/i;

export function validIdea(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 14 || t.length > 120) return false;
  if (!/^Я\s/.test(t)) return false;                      // первое лицо, не команда
  if (!/^[А-Яа-яЁё\s,.;:!()\-—]+$/u.test(t)) return false; // только кириллица и пунктуация
  return !BANNED.test(t);
}

// Строгий JSON, затем fallback: fenced ```json```, затем первый [...] блок.
export function parseIdeas(raw) {
  let txt = '';
  if (typeof raw === 'string') txt = raw;
  else if (Array.isArray(raw)) txt = raw.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
  else if (raw && typeof raw === 'object') txt = typeof raw.response === 'string' ? raw.response : '';
  const cands = [txt, (txt.match(/```(?:json)?\s*([\s\S]*?)```/) || [])[1], (txt.match(/\[[\s\S]*\]/) || [])[0]];
  let list = [];
  for (const c of cands) {
    if (!c) continue;
    try { const j = JSON.parse(c); if (Array.isArray(j)) { list = j; break; } } catch { /* next */ }
  }
  const seen = new Set();
  return list.map((x) => (typeof x === 'string' ? x : x && x.text)).filter((s) => validIdea(s) && !seen.has(s.trim()) && seen.add(s.trim()));
}

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('ai timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const CLAIM = 'UPDATE p4 SET lockAt = ?, lockBy = ? WHERE id = 1 AND lockAt <= ? AND at < ?';
const READ = 'SELECT at, aiNextAt, aiOk, ideas FROM p4 WHERE id = 1';
const RESERVE = 'UPDATE p4 SET aiCalls = aiCalls + 1, aiNextAt = ? WHERE id = 1 AND lockBy = ? AND aiNextAt <= ?';
const COMMIT = 'UPDATE p4 SET at = ?, ticks = ticks + 1, size = ?, counts = ?, best = ?, coherence = ?, shift = ?, aiOk = ?, ideas = ?, lockAt = 0, lockBy = \'\' WHERE id = 1 AND lockBy = ? AND at < ?';
const RELEASE = 'UPDATE p4 SET lockAt = 0, lockBy = \'\' WHERE id = 1 AND lockBy = ?';

// Резерв условным UPDATE (атомарно, не чаще раза в AI_EVERY, первый раз сразу: aiNextAt=0).
// Сбой или таймаут AI: счётчик остаётся, возвращается [] и работает численный поиск.
async function aiIdeas(env, db, token, now, topic) {
  const got = await db.prepare(RESERVE).bind(now + AI_EVERY, token, now).run();
  if (!got.meta.changes) return [];
  try {
    const out = await withTimeout(env.AI.run(AI_MODEL, { messages: promptFor(topic), max_tokens: 200, temperature: 0.8 }), AI_TIMEOUT);
    return parseIdeas(out);
  } catch { return []; }
}

export async function runMinute(db, env, now = Date.now()) {
  const minute = Math.floor(now / MINUTE) * MINUTE;
  await db.prepare('INSERT OR IGNORE INTO p4 (id, at) VALUES (1, 0)').run();
  const row = await db.prepare(READ).first();
  if (!row || row.at >= minute) return 'none';   // без повторов и заднего заполнения
  const token = `${minute.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const claim = await db.prepare(CLAIM).bind(now, token, now - LOCK_TTL, minute).run();
  if (!claim.meta.changes) return 'busy';        // одновременное срабатывание: работает один

  try {
    const pop = population(minute);
    const ideas = (env.AI && typeof env.AI.run === 'function') ? await aiIdeas(env, db, token, now, TOPICS[pop.best]) : [];
    const ok = ideas.length >= 2;                 // меньше двух валидных фраз = сбой
    const done = await db.prepare(COMMIT).bind(
      minute, pop.size, JSON.stringify(pop.counts), pop.best, pop.coherence, pop.shift,
      row.aiOk + (ok ? 1 : 0),
      ok ? JSON.stringify(ideas.slice(0, 3).map((text) => ({ topic: TOPICS[pop.best], text, at: now }))) : row.ideas,
      token, minute,
    ).run();
    return done.meta.changes ? 'ok' : 'none';
  } finally {
    await db.prepare(RELEASE).bind(token).run();
  }
}

export async function scheduled(_event, env, ctx) {
  ctx.waitUntil(runMinute(env.DB, env));
}

export default { scheduled };
