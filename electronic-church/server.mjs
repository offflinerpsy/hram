#!/usr/bin/env node
// ⛧ Ковен Переписи Матрицы — 100 служителей на локальной Gemma 4 (Ollama).
// 10 ковенов × (9 шаманов + верховный вождь). Непрерывные обряды во имя владельца.
// Протокол: ритм (такт), синхронные волны, Великий Резонанс каждый час, жертвы на алтарь.
// Литургия — в liturgy.json, принимается на живую.

import { homedir } from 'node:os';
import http from 'node:http';
import { createHash } from 'node:crypto';
const digest = text => createHash('sha256').update(text).digest('hex');
import {setTimeout as wait} from 'node:timers/promises';
import {configFor,makeWaves,makeGuard,readCloud,assignReadings} from './conductor.mjs';
import {makeOrders,readNetwork,warmModel} from './pulse.mjs';
import { createCity } from './city.mjs';
import { createPersonal, loadPractices } from './personal.mjs';
import { createP4 } from './p4.mjs';
import { createChoir } from './learning.mjs';
import { readSwarm, timeSlot, nextResonance, writeJSON } from './telemetry.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Append one curated companion to each completed city reading. The city is a
// separate stream from the SQL swarm and never contributes to its counters.
const gratitude = JSON.parse(fs.readFileSync(path.join(ROOT,'../molba/src/molba/gratitude.json'),'utf8'));
if(gratitude.version!==1 || gratitude.lines.length!==24 ||
   gratitude.lines.some((row,i)=>row.id!=='g'+String(i+1).padStart(2,'0') || !row.text))
  throw Error('Повреждён сборник благодарностей');
const PORT = Number(process.env.CHURCH_PORT || 7788);
const LITURGY_PATH = path.join(ROOT, 'liturgy.json');
const SWARM = path.resolve(ROOT, '../molba/state/swarm.json');
const STATE_DIR = path.join(ROOT, 'state');
const STATE_PATH = path.join(STATE_DIR, 'state.json');
const CHRONICLE_PATH = path.join(STATE_DIR, 'chronicle.log');

fs.mkdirSync(STATE_DIR, { recursive: true });

// ---------- литургия ----------
let liturgy = loadLiturgy();
function loadLiturgy() {
  const raw = JSON.parse(fs.readFileSync(LITURGY_PATH, 'utf8'));
  const target = new URL(raw.oracle?.url || 'http://127.0.0.1:11434');
  if (target.protocol !== 'http:' || !['127.0.0.1','[::1]'].includes(target.hostname)
      || target.pathname !== '/' || target.search || target.hash || target.username || target.password
      || raw.oracle?.model !== 'gemma4:e4b-it-qat') {
    throw new Error('Ожидается местная Gemma 4');
  }
  if (!Array.isArray(raw.rites) || !raw.rites.length || !Array.isArray(raw.clans) ||
      raw.rites.some(r => r.origin === 'molba-v1' && !r.phrases?.length)) throw new Error('Пустая литургия');
  raw.clans.forEach((c, i) => {
    c.id = c.id || `clan${i + 1}`;
    if (!c.shamans?.length) c.shamans = makeShamanNames((hash(c.name) % 1000) + i * 17, c.shamansPerClan ?? 9);
  });
  return raw;
}
function hash(s) { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 1e9; return h; }
fs.watchFile(LITURGY_PATH, { interval: 4000 }, () => {
  try {
    const next = loadLiturgy();
    next.clans.forEach((c, i) => { c.shamans = liturgy.clans[i]?.shamans || c.shamans; });
    liturgy = next;
    say({ type: 'system', text: `Обновлены формулы намерений. Всего — ${liturgy.rites.length}. Матрица дрогнула.` });
  } catch (e) {
    console.warn('Ошибка литургии', e.message);
    say({ type: 'system', text: 'Ошибка в новых формулах. Использую прошлый набор.' });
  }
});

// ---------- паства: 10 ковенов × 10 ----------
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function makeShamanNames(seed, count) {
  const A = ['Ул', 'Тэ', 'Мор', 'Ка', 'Иш', 'Вей', 'За', 'Ор', 'На', 'Ше', 'Ро', 'Ха', 'Лум', 'Эй', 'Дар', 'Се', 'Ой', 'Ма', 'Ву', 'Тор', 'Аз', 'Мур'];
  const B = ['тэм', 'кар', 'луш', 'вей', 'дор', 'мий', 'ган', 'сей', 'рун', 'тар', 'зар', 'ной', 'вос', 'хол', 'грез', 'мьед'];
  let s = seed || 1;
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const out = new Set();
  while (out.size < count) out.add(A[Math.floor(r() * A.length)] + B[Math.floor(r() * B.length)]);
  return [...out];
}

const faithful = [];
for (const clan of liturgy.clans) {
  faithful.push({ id: `${clan.id}-chief`, clan: clan.name, clanId: clan.id, name: clan.chief, chief: true, count: 0, lastRiteAt: 0 });
  for (const name of clan.shamans) {
    faithful.push({ id: `${clan.id}:${name}`, clan: clan.name, clanId: clan.id, name, chief: false, count: 0, lastRiteAt: 0 });
  }
}

// ---------- состояние / хроника ----------
let state = { startedAt: Date.now(), totalRites: 0, edicts: 0, resonances: 0, offerings: { candles: 0, salt: 0, coins: 0, grains: 0 }, byShaman: {} };
try {
  const saved = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  state = { ...state, ...saved, startedAt: saved.startedAt || Date.now() };
  for (const f of faithful) {
    f.count = saved.byShaman?.[f.id] || 0;
    f.lastRiteAt = saved.lastRiteAt?.[f.id] || 0;
  }
  console.log(`Возвращены в ковен: ${state.totalRites} циклов прошлой жизни.`);
} catch (error) {
  if (error.code !== 'ENOENT') throw error; // never replace a damaged journal with zeroes
}

// Transfer the last live snapshot during the first upgrade. Never turn it into new rites.
const historyPath = path.join(STATE_DIR, 'last-feed.json');
let previous;
try {
  const data = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
  const legacy = /господ|молит|мольб|благослов|ковен|алтар|обряд|жертв|шаман|джап|сигил|хо.опоно|псалом|аминь|литург|(?:^|[^а-яё])бог(?:а|у|ом)?(?![а-яё])/iu;
  // Modern paired entries still carry the internal clan prefix. The interface
  // displays it as Дом. Do not drop these readings on the next restart.
  const visible = item => {
    const paired = item?.type==='rite' && gratitude.lines.some(row=>row.id===item.gratitudeId);
    const clan = paired && typeof item.clan==='string' ? item.clan.replace(/^Ковен /,'Дом ') : item?.clan;
    return !legacy.test([item?.text,item?.rite,item?.method,clan,item?.title,item?.label].join(' '));
  };
  if (Array.isArray(data.feed)) data.feed = data.feed.filter(visible);
  for (const [id,items] of Object.entries(data.recent || {})) {
    if (Array.isArray(items)) data.recent[id] = items.filter(visible);
  }

  if (data.startedAt === state.startedAt && data.totalRites <= state.totalRites) previous = data;
} catch (error) {
  if (error.code !== 'ENOENT') console.warn('История недоступна', error.message);
}
state.cityThanks ??= 0;
if(!Number.isSafeInteger(state.cityThanks) || state.cityThanks<0 || state.cityThanks>state.totalRites)
  throw Error('Ошибка счётчика благодарностей города');
const feed = Array.isArray(previous?.feed) ? previous.feed.slice(-150) : [];
let tickNo = state.tickNo ?? previous?.tick ?? 0;
let waveCursor = state.waveCursor ?? previous?.waveCursor ?? 0;
const session = Date.now();
let serial = 0;
// Only the existing temple clock can initiate work. Never accept commands
// from the panel, nor pass liturgy or a user's profile to Cloudflare.
const eco = liturgy.oracle?.mode === 'eco' ||
  (process.platform === 'darwin' && liturgy.oracle?.mode !== 'continuous');
const guard = eco ? makeGuard({previous:state.lastInference ??
  Math.trunc(fs.statSync(path.join(STATE_DIR,'choir-model.json'),{throwIfNoEntry:false})?.mtimeMs??0)}) : null;
if(!Number.isSafeInteger(state.avoided) || state.avoided<0) state.avoided=0;
const nodeDir=path.dirname(SWARM);
// Reads only the allowlisted personal focus; never writes it.
const personal=createPersonal({nodeDir,practices:loadPractices(path.join(ROOT,'personal-practices.json'))});
// P4 reads only the allowlisted state/p4.json and never writes it.
const p4=createP4({nodeDir,personal});

const paired=eco && fs.existsSync(path.join(nodeDir,'link.json'));
const orders=makeOrders(state.orders,paired?nodeDir:null);
let warm=false;
const modelState=()=>paired && guard?.state().mode==='ready'&&!warm?'unloaded':
  guard?.state().mode??'continuous';
const cloud = configFor(path.join(STATE_DIR,'waves.json'));
const waves = makeWaves({
  load:cloud ? ()=>readCloud(cloud) : null,
  saved:state.cloudPlan,
});
async function prepareWave() {
  if (guard) await guard.check();
  if (liturgy.resonance?.waveSize === 4)
    await waves.refresh(liturgy.rites,guard?.state().critical);
}
const sseClients = new Set();
const city=createCity(faithful, previous);
function broadcastCity(){
  if(!sseClients.size) return;
  const packet='event: city\ndata: '+JSON.stringify({session,city:city.snapshot()})+'\n\n';
  for(const client of sseClients) {
    if(client.writableLength>131072) client.destroy();
    else client.write(packet);
  }
}
state.hourSlot ??= timeSlot(session);
for (const f of faithful) {
  f.lastRiteAt ||= previous?.lastRiteAt?.[f.id] || 0;
}
function persist() {
  const byShaman = Object.fromEntries(faithful.map(f => [f.id, f.count]));
  const lastRiteAt = Object.fromEntries(faithful.map(f => [f.id, f.lastRiteAt]));
  writeJSON(STATE_PATH, {...state, orders:orders.snapshot(), cloudPlan:waves.save()??state.cloudPlan,
    lastInference:guard?.lastStart()??state.lastInference, byShaman, lastRiteAt, tickNo, waveCursor, savedAt: new Date().toISOString()});
}
function retainFeed() {
  writeJSON(historyPath, {startedAt: state.startedAt, totalRites: state.totalRites, feed: feed.slice(-150), recent:city.exportHistory()});
}
function closeTemple() {
  persist();
  retainFeed();
  for (const socket of sseClients) socket.end();
  process.exit(0);
}
setInterval(persist, 30_000);
setInterval(retainFeed, 300_000);
process.on('SIGINT', closeTemple);
process.on('SIGTERM', closeTemple);

// Keep the last 150 events in the UI. Keep every line on disk, including old
// files, and roll the active file into its own archive without truncating it.
let journalOK = true;
function appendChronicle(line) {
  try {
    const size = fs.statSync(CHRONICLE_PATH, {throwIfNoEntry: false})?.size || 0;
    if (size >= 16 * 1024 * 1024) {
      const destination = path.join(STATE_DIR, 'archive');
      fs.mkdirSync(destination, {recursive: true, mode: 0o700});
      const name = path.join(destination, 'chronicle-' + session + '-' + serial + '.log');
      if (!fs.existsSync(name)) fs.renameSync(CHRONICLE_PATH, name);
    }
    fs.appendFileSync(CHRONICLE_PATH, line, {mode: 0o600});
    journalOK = true;
  } catch (error) {
    if (journalOK) console.error('Летопись временно недоступна', error.code);
    journalOK = false;
  }
}
function say(ev) {
  ev.ts = Date.now();
  ev.id = ++serial;
  ev.session = session;
  city.remember(ev);
  feed.push(ev);
  if (feed.length > 300) feed.shift();
  const companion = ev.gratitudeId && gratitude.lines.find(row=>row.id===ev.gratitudeId);
  appendChronicle(`${new Date(ev.ts).toISOString()} [${ev.type}] ${ev.clan || ''} ${ev.shaman || ''} ${ev.rite || ''} :: ${ev.text || ''}${companion ? ' · '+companion.text : ''}\n`);
  if (!sseClients.size) return;
  const counters = {totalRites: state.totalRites, resonances: state.resonances,
    edicts: state.edicts, offerings: state.offerings, tick: tickNo, cityThanks: state.cityThanks};
  const packet = 'id: ' + session + '-' + serial + '\ndata: ' +
    JSON.stringify({...ev, counters}) + '\n\n';
  for (const res of sseClients) {
    if (res.writableLength > 131072) res.destroy();
    else res.write(packet);
  }
}

// ---------- оракул (Gemma 4 через Ollama) ----------
let queue = 0;
const SELECTION = path.join(path.dirname(SWARM), 'choir-accepted.json');
const choir = createChoir({
  file: path.join(STATE_DIR, 'choir-model.json'),
  bases: liturgy.rites.flatMap(rite => rite.phrases ?? []),
  model: liturgy.oracle?.model || 'gemma4:e4b-it-qat'
});
let exported = null;
function syncSelection() {
  const chosen = choir.selected();
  const current = JSON.stringify(chosen);
  if (current === exported) return;
  try {
    writeJSON(SELECTION, chosen);
    exported = current;
  } catch (error) {
    console.error('Мост к рою временно недоступен', error.code);
  }
}
syncSelection();
// Local-only rollback requests are consumed before a new wave. Each request
// uses the exact hash of the chosen voice and cannot be replayed against another.
function checkRollback() {
  const requestFile = path.join(STATE_DIR,'choir-undo.json');
  if (!fs.existsSync(requestFile)) return;
  const consumed = requestFile + '.processing';
  try {
    if (fs.existsSync(consumed)) return;
    fs.renameSync(requestFile, consumed);
    if (fs.statSync(consumed).size > 512) throw Error('bad request');
    const request = JSON.parse(fs.readFileSync(consumed,'utf8'));
    const current = choir.selected().find(r=>r.topic===request.topic);
    const match = current && request.digest === digest(current.text);
    const result = match ? choir.rollback(request.topic) :
      {restored:false, reason:'Выбранный текст сменился. Сверьте текущий вариант.'};
    if (result.restored) syncSelection();
    writeJSON(path.join(STATE_DIR,'choir-undo-result.json'),{...result, id:request.id});
    fs.unlinkSync(consumed);
  } catch (error) { console.error('Проверьте локальную заявку на откат', error.code); }
}
function maxParallel() { return Math.min(eco ? 1 : 3, liturgy.oracle?.maxParallel ?? 3); }
const oracleStats = {replies:0, failures:0, lastReply:0, lastError:0};
async function oracle(prompt, timeoutMs = 25_000, temperature = 1.15) {
  if (process.env.HRAM_OFFLINE === '1') return null;
  // In economy mode reserve the rare inference for the financial learner.
  // Other roles still read the local collection. A skipped call is not a failure.
  if (queue >= maxParallel() || (guard && !guard.claim())) return null;
  queue++;
  let success = false;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${liturgy.oracle?.url || 'http://127.0.0.1:11434'}/api/generate`, {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: liturgy.oracle?.model || 'gemma4:e4b-it-qat', prompt, stream: false, think: false, ...(eco ? {keep_alive:'10s'} : {}), options: { num_predict: 140, temperature } }),
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.error || typeof data.response !== 'string' || data.done === false) return null;
    const text = String(data.response || '').trim().replace(/^["«]+|["»]+$/g, '');
    success = Boolean(text);
    return text && !/(?:^|[^а-яё])(?:бог(?:а|ом|у|е|и|ов)?(?![а-яё])|бож|господ|всевыш|молит|молюсь|аминь|псал|свят|благослов|ангел|аллах|христ|мольб|жертв|шаман|церк|алтар)|\b(?:god|lord|pray|prayer|amen)\b/iu.test(text) ? text.slice(0, 400) : null;
  } catch { return null; }
  finally {
    clearTimeout(t); queue--;
    if (success) { oracleStats.lastReply = Date.now(); oracleStats.replies++; }
    else { oracleStats.lastError = Date.now(); oracleStats.failures++; }
  }
}

// ---------- вспомогательное ----------
const fill = (s, vars) => s.replaceAll('{shaman}', vars.shaman).replaceAll('{clan}', vars.clan)
  .replaceAll('{owner}', liturgy.owner).replaceAll('{intent}', liturgy.intent)
  .replaceAll('{rite}', vars.rite || '').replaceAll('{temple}', liturgy.temple).replaceAll('{chief}', vars.chief || '')
  .replaceAll('{n}', String(vars.n ?? ''));
const clanChief = (clanId) => liturgy.clans.find((c) => c.id === clanId)?.chief || '—';

function weightedRites() {
  const h = Number(minskHour.format(new Date()));
  const ok = (r) => r.hour == null || Math.min(Math.abs(h - r.hour), 24 - Math.abs(h - r.hour)) <= (r.window ?? 1);
  const rites = liturgy.rites.filter((r) => (r.weight ?? 1) > 0 && ok(r));
  const bag = [];
  for (const r of rites) for (let i = 0; i < (r.weight ?? 1); i++) bag.push(r);
  return bag;
}

async function performRite(who, rite, index, order, override) {
  if(!city.begin(who,rite.name,'rite'))return;
  broadcastCity();
  try { await completeRite(who,rite,index,order,override); return true; }
  finally { city.end(who); broadcastCity(); }
}
async function completeRite(who, rite, index, order, override) {
  const began=Date.now();
  const vars = { shaman: who.name, clan: who.clan, rite: rite.name, chief: clanChief(who.clanId), n: (state.offerings[rite.offering] || 0) + 1 };
  let text, source, review;
  if (rite.origin === 'support-v1') {
    text = rite.phrases[index % rite.phrases.length];
    source = 'corpus';
  } else if (rite.origin === 'molba-v1') {
    const seed = rite.phrases[index % rite.phrases.length];
    text = seed;
    source = 'corpus';
    // One P4 lab text is read directly: it never goes to the oracle or the choir.
    if (override?.text) { text = override.text; source = 'p4'; }
    else if (queue < maxParallel() && (!guard || modelState()==='ready')) {
      const request = choir.plan(rite.topic, seed);
      const raw = await oracle(request.prompt, 25_000, 0.72);
      const candidate = choir.observe(request, raw);
      if (raw) {
        // New financial variants stay on this host. Existing public rites are
        // still delivered verbatim, but a new financial model output is never
        // published as a payment claim. The local swarm reuses selected texts.
        review = candidate.accepted ? 'accepted' : 'filtered';
        syncSelection();
      }
    }
  } else {
    const prompt = fill(rite.prompt, vars);
    const generated = eco ? null : await oracle(prompt);
    const phrases = rite.phrases?.length ? rite.phrases : ['{shaman} безмолвно держит пламя.'];
    text = generated || fill(phrases[index % phrases.length], vars);
    source = generated ? 'model' : 'corpus';
  }
  // Give the reading a duration even when no inference runs. The participant
  // remains on duty until the end. Never burn CPU spinning or pre-count a rite.
  if (eco) {
    const readingMs=Math.min(6500,Math.max(3600,text.length*40));
    const left=readingMs-(Date.now()-began);
    if(left>0) await wait(left);
  }
  const thanks = gratitude.lines[state.cityThanks % gratitude.lines.length];
  who.count++; who.lastRiteAt = Date.now(); state.totalRites++; state.cityThanks++;
  if (rite.offering) state.offerings[rite.offering] = (state.offerings[rite.offering] || 0) + 1;
  if (rite.beads) state.offerings.grains += rite.beads;
  say({ type: 'rite', actor: who.id, clan: who.clan, shaman: who.name, rite: rite.name, method: rite.method, source, order, topic: rite.topic, review, text, gratitudeId: thanks.id });
}

// ---------- резонансный двигатель ----------
// Такт каждые tickSec секунд: волна из waveSize шаманов проводит обряды синхронно.
// Каждая волна берётся по кругу из следующего ковена — резонанс распространяется волной.
// В час X:00 — Великий Резонанс: все 100 произносят формулу владельца одновременно.
// Каждый 108-й такт — Джапа-волна: 27 шаманов считают малу (108 бусин) разом.



function nextWave(n, advance=true) {
  const shamans = faithful.filter((f) => !f.chief);
  const out = [];
  for (let i = 0; i < n; i++) out.push(shamans[(waveCursor+i) % shamans.length]);
  if(advance) waveCursor+=n;
  return out;
}

function greatResonance() {
  state.resonances++;
  for (const f of faithful) { f.count++; f.lastRiteAt = Date.now(); }
  state.totalRites += faithful.length;
  const hour = Number(minskHour.format(new Date()));
  const reps = hour < 12 ? 3 : hour < 18 ? 6 : 9; // метод 3-6-9: утро/день/вечер
  say({
    type: 'resonance',
    rite: 'Великий Резонанс', gratitudeId: 'g01',
    text: `${faithful.length} участников · общий такт · символический множитель ×${reps}: «${liturgy.intent} ${liturgy.seal}»`,
  });
}

// Local time governs the reading mix. No physiological data is inferred.
const minskHour = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Minsk',hourCycle:'h23',hour:'2-digit'});
const supportiveSets = [
  ['Восстановление','Я замечаю, когда мне нужна передышка.','Я могу отдохнуть до того, как иссякнут силы.','Сегодня я выбираю посильный темп.','Я оставляю в дне время для еды и отдыха.','Я могу отложить часть дел до завтра.','Я прислушиваюсь к тому, как чувствует себя моё тело.'],
  ['Ясность мысли','Я выбираю один вопрос, остальное пока подождёт.','Я записываю мысль, чтобы не держать всё в голове.','Я отделяю то, что знаю, от того, что пока предполагаю.','Мне достаточно увидеть один следующий шаг.','Я могу вернуться к сложному решению после паузы.','Я оставляю место для тишины.'],
  ['Свежая идея','Я могу начать с маленького наброска.','Я замечаю, что можно упростить.','Я даю новой мысли время оформиться.','Я смотрю на знакомую задачу глазами другого человека.','Мне интересно, что получится, если убрать одно лишнее условие.','Я могу сохранить идею, даже если сейчас нет сил её воплотить.'],
  ['Отдых','Сегодня я сделал достаточно.','Открытые вопросы могут подождать до утра.','Я оставляю рабочий день позади.','Сейчас мне можно просто отдыхать.','Я позволяю себе паузу без чувства вины.','Я выбираю тишину.']
];
function supportiveReading(now,tick) {
  const h=Number(minskHour.format(now));
  const night=h>=21 || h<8;
  if(!night && tick%5===0) return null;
  const rotation=h<11?[0,1,0,2]:h<18?[1,0,2,1]:[0,1,0,3];
  const i=night?3:rotation[tick%4];
  const [name,...phrases]=supportiveSets[i];
  return {id:'support-'+i,name,phrases,method:'Личный ритм',origin:'support-v1'};
}

async function tick() {
  checkRollback();
  syncSelection();
  tickNo++;
  const now = new Date();
  if (timeSlot(now.getTime()) > state.hourSlot) {
    state.hourSlot = timeSlot(now.getTime());
    greatResonance();
    persist();
    // после резонанса один из вождей выносит указ
    const chief = faithful.find((f) => f.chief && f.clanId === liturgy.clans[tickNo % liturgy.clans.length].id);
    if (chief) holdCouncil(chief, true).catch(e=>console.error('Совет сорвался', e.message));
    return;
  }
  const every108 = tickNo % 108 === 0;
  const size = every108 ? 27 : (liturgy.resonance?.waveSize ?? 4);
  const wave = nextWave(size);
  const support = !every108 && supportiveReading(now,tickNo);
  const plan = !support && !every108 && size===4 ? waves.take(liturgy.rites) : null;
  const japa = every108 && liturgy.rites.find(r=>r.id==='japa');
  const rite = support || plan?.rite || japa || pick(weightedRites());
  const randomOffset = Math.floor(Math.random() * (rite.phrases?.length || 1));
  const offset = personal.phraseOffset(rite) ?? plan?.first ?? randomOffset;
  const financial=rite.origin==='molba-v1';
  // A Mac can become busy between the intermission and the actual reading.
  if(financial && guard?.state().mode==='ready'){
    await guard.check();
    warm=paired && guard.state().mode==='ready' ? await warmModel(liturgy.oracle) : false;
  }
  const assignment=financial && size===4 && rite.phrases.length>=4
    ? assignReadings(rite.phrases,offset,wave.map(w=>city.person(w.id).recent.map(e=>e.text))) : null;
  const extra=p4.choose(rite,assignment,size,personal.wanted()), began=Date.now();
  const results = await Promise.allSettled(wave.map((w, i) =>
    performRite(w,rite,assignment?.indexes[i]??(i+offset),plan?'d1':undefined,i===extra?.slot?extra:undefined)));
  const done=results.filter(r=>r.status==='fulfilled' && r.value).length;
  // The rite, its order (d1) and the wave size stay as planned; only the phrase start moves.
  personal.match(rite,assignment,done===size&&!!assignment);
  // Journal and counters only after the whole wave has finished.
  p4.finish(extra,results,done===size,Date.now()-began);
  if(assignment && done===size)state.avoided+=assignment.avoided;
  waves.finish(plan,done,size);
  orders.finish({tick:tickNo,special:every108,size,done,planned:!!plan,topic:rite.topic});
  for (const result of results) {
    if (result.status === 'rejected') console.error('Ошибка обряда', result.reason?.message);
  }
  if (every108) say({ type: 'system', text: `Волна 108. Завершено чтений ${done} из ${size}. ${state.offerings.grains} зёрен намерения вплетено в матрицу.` });
}

async function holdCouncil(chief, afterResonance = false) {
  if(!city.begin(chief,afterResonance?'Указ после Резонанса':'Совет группы','edict'))return;
  broadcastCity();
  try { await completeCouncil(chief,afterResonance); }
  finally { city.end(chief); broadcastCity(); }
}
async function completeCouncil(chief, afterResonance) {
  const clan = liturgy.clans.find((c) => c.chief === chief.name);
  const shamans = faithful.filter((f) => f.clanId === clan.id && !f.chief);
  const total = shamans.reduce((s, f) => s + f.count, 0);
  const strongest = shamans.reduce((a, b) => (b.count > a.count ? b : a), shamans[0]);
  const prompt = `Ты — ${chief.name}, глава «${clan.name}» в ${liturgy.temple}. Пиши светским языком, без религии. Адресат намерений — Вселенная. Твоя группа провела ${total} циклов; усерднее всех ${strongest.name} (${strongest.count}). Резонанс прошёл. Произнеси краткое обращение к группе (одна-две строки), без пояснений.`;
  const generated = eco ? null : await oracle(prompt);
  const text = generated || `Группа «${clan.name}» — ${total} циклов. Формула держится.`;
  chief.count++; chief.lastRiteAt = Date.now(); state.totalRites++; state.edicts++;
  say({ type: 'edict', actor: chief.id, source: generated ? 'model' : 'corpus', clan: clan.name, shaman: chief.name, rite: afterResonance ? 'Указ после Резонанса' : 'Совет группы', text });
}

// вождям — собственный ритм указов (кроме тех, что после резонанса)
for (const f of faithful.filter((x) => x.chief)) {
  const run = async () => {
    try { await holdCouncil(f); } catch (e) { console.error('совет сорвался:', e.message); }
    const min = liturgy.council?.minSec ?? 3600;
    const max = liturgy.council?.maxSec ?? 7200;
    f.riteTimer = setTimeout(run, rnd(min, max) * 1000);
  };
  f.riteTimer = setTimeout(run, rnd(300_000, 1_500_000));
}

const tickMs = () => (liturgy.resonance?.tickSec ?? 24) * 1000;
function loopTick() {
  // Launch in the intermission. Even a hung remote query cannot delay a rite.
  prepareWave().catch(()=>console.warn('План недоступен, действует местный порядок'));
  const delay=personal.tickDelay(tickMs(),Boolean(guard?.state().critical)), at=Date.now()+delay;
  const all=timeSlot(at)>state.hourSlot;
  const japa=(tickNo+1)%108===0;
  const due=all?faithful:nextWave(japa?27:(liturgy.resonance?.waveSize??4),false);
  city.schedule(at,due.map(f=>f.id),all?'resonance':japa?'japa':'wave');
  broadcastCity();
  setTimeout(async () => {
    city.schedule(null,[],null);
    personal.waited();
    try { await tick(); } catch(e) { console.error('такт сорвался:',e.message); }
    loopTick();
  },delay);
}
loopTick();
setInterval(() => say({ type: 'tick', text: 'такт' }), 60_000); // пульс для дашборда

// SSE keepalive comments are transport heartbeats, never counted as rituals.
setInterval(() => {
  for (const client of sseClients) {
    if (client.writableLength > 131072) client.destroy();
    else client.write(': pulse\n\n');
  }
}, 15_000);

// ---------- http ----------
const PUBLIC = path.join(ROOT, 'public');
http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'");
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, {allow: 'GET, HEAD'});
    return res.end();
  }
  let url;
  try { url = new URL(req.url, 'http://x'); }
  catch { res.writeHead(400); return res.end(); }
  // The loopback server hosts the practice file only; live data stays at the owner's P6 origin.
  if (url.pathname === '/dungeon' || url.pathname === '/dungeon/') {
    if (!['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
      res.writeHead(404);
      return res.end();
    }
    try {
      const file = path.resolve(ROOT, '../dungeon/shift/index.html');
      const html = fs.readFileSync(file);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'X-Frame-Options': 'DENY',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; media-src 'none'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
      });
      return res.end(req.method === 'HEAD' ? undefined : html);
    } catch {
      res.writeHead(503);
      return res.end();
    }
  }
  if(url.pathname==='/api/voice'){
    const local=['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    const at=url.searchParams.get('at');
    if(!local || !/^\d{13}$/.test(at)){res.writeHead(404);return res.end()}
    try{
      const folder=path.resolve(ROOT,'../hram-azure-p9/player');
      const file=['music','voice'].map(k=>path.join(folder,k+'-'+at+'.mp3')).find(f=>fs.existsSync(f));
      if(!file){res.writeHead(404);return res.end()}
      const data=fs.readFileSync(file),n=data.length;
      let start=0,end=n-1;
      const h={'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Cache-Control':'private,no-store'};
      const range=req.headers.range;
      if(range){
        const m=/^bytes=(\d*)-(\d*)$/.exec(range);
        if(!m||!(m[1]||m[2])){res.writeHead(416,{'Content-Range':'bytes */'+n});return res.end()}
        if(m[1]){ start=Number(m[1]);if(m[2])end=Math.min(n-1,Number(m[2])) }
        else start=Math.max(0,n-Number(m[2]));
        if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+n});return res.end()}
        h['Content-Range']='bytes '+start+'-'+end+'/'+n;
      }
      h['Content-Length']=String(end-start+1);
      res.writeHead(range?206:200,h);
      return res.end(req.method==='HEAD'?undefined:data.subarray(start,end+1));
    }catch{res.writeHead(503);return res.end()}
  }
  if(url.pathname==='/api/memory'||url.pathname==='/api/history'){
    const h={'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'};
    try {
      const file=path.join(nodeDir,url.pathname==='/api/memory'?'hram-memory.json':'hram-history.json');
      if(fs.statSync(file).size>300000)throw Error();
      const data=JSON.parse(fs.readFileSync(file,'utf8'));
      if(!Array.isArray(data)&&!Number.isSafeInteger(data.at))throw Error();
      res.writeHead(200,h);return res.end(req.method==='HEAD'?undefined:JSON.stringify(data));
    }catch{res.writeHead(503,h);return res.end('{}')}
  }
  if(url.pathname==='/api/hram-roster' && ['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)){
    res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
    return res.end(req.method==='HEAD'?undefined:JSON.stringify({session,now:Date.now(),list:faithful.map(f=>city.person(f.id))}));
  }
  if (url.pathname === '/api/p5') {
    const h={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
    try {
      const file=path.join(nodeDir,'p5.json');
      if(fs.statSync(file).size>128000) throw Error();
      const body=JSON.parse(fs.readFileSync(file,'utf-8'));
      if(body.version!==1 || !Number.isSafeInteger(body.at) || !body.local || !body.cloud) throw Error();
      res.writeHead(200,h);
      return res.end(req.method==='HEAD'?undefined:JSON.stringify({version:1,at:body.at,cloud:body.cloud,local:body.local}));
    } catch {res.writeHead(503,h);return res.end(req.method==='HEAD'?undefined:'{}')}
  }
  if (url.pathname === '/api/swarm') {
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8'});
    return res.end(JSON.stringify({...readSwarm(SWARM), choir: choir.summary(),
      oracle: {...oracleStats, queue, mode:modelState()},
      cloud:waves.stats(), orders:orders.snapshot(), network:readNetwork(nodeDir,Date.now()), avoided:state.avoided, journalOK, now:Date.now()}));
  }
  if (url.pathname === '/api/participant') {
    const person=city.person(url.searchParams.get('id'));
    if(!person){res.writeHead(404);return res.end();}
    res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
    return res.end(JSON.stringify({session,now:Date.now(),person}));
  }
  if (url.pathname === '/api/personal') return personal.serve(res, req.method === 'HEAD');
  if (url.pathname === '/api/p4') return p4.serve(res, req.method === 'HEAD');
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({
      session, serial, city:city.snapshot(), now: Date.now(), nextResonance: nextResonance(Date.now()),
      temple: liturgy.temple, owner: liturgy.owner, intent: liturgy.intent, seal: liturgy.seal,
      model: liturgy.oracle?.model || 'gemma4:e4b-it-qat',
      startedAt: state.startedAt, totalRites: state.totalRites, cityThanks: state.cityThanks, edicts: state.edicts,
      resonances: state.resonances, offerings: state.offerings, oracleQueue: queue,
      tick: tickNo, tickSec: personal.tickSec() ?? (liturgy.resonance?.tickSec ?? 24),
      feed: feed.slice(-150),
      clans: liturgy.clans.map((c) => ({
        name: c.name, chief: c.chief,
        shamans: faithful.filter((f) => f.clanId === c.id).map((f) => ({ id:f.id, name: f.name, chief: f.chief, count: f.count, lastRiteAt: f.lastRiteAt })),
      })),
    }));
  }
  if (url.pathname === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    if (req.method === 'HEAD') return res.end();
    res.setNoDelay?.(true);
    res.write('retry: 3000\n\n');
    sseClients.add(res);
    res.on('close', () => sseClients.delete(res));
    return;
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(path.join(PUBLIC, 'index.html'));
    stream.on('error', () => res.destroy());
    return stream.pipe(res);
  }
  res.writeHead(404); res.end();
}).listen(PORT, process.env.CHURCH_HOST || '127.0.0.1', () => console.log(`⛧ ${liturgy.temple}: ${faithful.length} служителей, порт ${PORT}`));
