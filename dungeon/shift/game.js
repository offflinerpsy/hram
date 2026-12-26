// Owner-only P6 projection. No game actions, private fields, persistent cache or cross-origin requests.
// Exact origins configured on the protected Hram Worker. Never use a wildcard.
const LIVE_DUNGEON_ORIGINS = Object.freeze([
  'https://hram.offflinerpsy.workers.dev',
  'https://templatefap.top'
]);
function isLiveDungeonLocation(location) {
  const path = location?.pathname;
  return !!location && LIVE_DUNGEON_ORIGINS.includes(location.origin) &&
    (path === '/dungeon' || path === '/dungeon/');
}
function createTempleBridge(win, publish) {
  const schema = [
    ['swarmMac', 'MacBook', 100000], ['swarmLinux', 'Linux', 100000],
    ['compute', 'Cloudflare · расчёты', 200000], ['editor', 'Cloudflare · редактор', 2100000],
    ['archive', 'Память · SQLite', 100000], ['calendar', 'Календарь · Минск', 180000],
    ['semantic', 'Azure · смысл', 14400000], ['voice', 'Azure · голос', 14400000]
  ];
  const empty = mode => Object.freeze({mode, snapshotAt:null, ageMs:null, cycles:null, events:null,
    nodes:Object.freeze(Object.fromEntries(schema.map(([key]) => [key,'unknown'])))});
  const allowed = () => isLiveDungeonLocation(win.location);
  if (!allowed()) {
    publish(empty('demo'));
    return {refresh:async () => {}, stop() {}};
  }
  const doc = win.document;
  const clock = () => win.Date.now();
  const mono = () => win.performance.now();
  const stamp = n => Number.isSafeInteger(n) && n >= 1000000000000 && n < 10000000000000;
  let dead = false, suspended = false, request = null, timer, expiry, lastAt = 0;
  let offline = win.navigator?.onLine === false;
  let lastAge = 0, lastClock = 0, lastMono = 0;
  const elapsedSince = (start, high) => Math.ceil(Math.max(0, clock()-start, mono()-high));
  function project(data, elapsed) {
    const at = data?.snapshotAt, server = data?.sync?.cloudAt;
    if (!stamp(at) || !stamp(server) || at > server || at < lastAt ||
        data.sync.mode !== 'cloud' || data.sync.at !== at || !Array.isArray(data.nodes) ||
        data.nodes.length > 64 || !data.nodes.some(n => n?.name === 'Память · SQLite'))
      throw Error('Invalid projection');
    // A retried response for the same snapshot cannot reset its age, even
    // if an intermediary repeats an old cloudAt or the wall clock moves back.
    const ageMs = Math.max(server - at + elapsed,
      at === lastAt ? lastAge + elapsedSince(lastClock,lastMono) : 0);
    const stale = ageMs > 100000;
    const nodes = {}, limits = {};
    for (const [key, name, ttl] of schema) {
      const hits = data.nodes.filter(n => n?.name === name);
      const n = hits.length === 1 ? hits[0] : null;
      if (stamp(n?.at)) limits[key] = Math.min(100000, n.at - at + ttl);
      nodes[key] = !stamp(n?.at) || n.at > at + 10000 || !['live','stale'].includes(n.status)
        ? 'unknown' : stale || n.status === 'stale' || ageMs > limits[key]
        ? 'stale' : 'live';
    }
    lastAt = at; lastAge = ageMs; lastClock = clock(); lastMono = mono();
    const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
    return {at,ageMs,nodes,limits,cycles:count(data.cycles),events:count(data.events)};
  }
  function discard() {
    win.clearTimeout(timer);
    win.clearTimeout(expiry);
    if (request) { const q=request; request=null; q.abort(); }
  }
  function show(view) {
    win.clearTimeout(expiry);
    if (!view.at) {publish(view); return;}
    const start = clock(), high = mono();
    function redraw() {
      if (dead || suspended) return;
      const ageMs = view.ageMs + elapsedSince(start,high);
      let next = 100001;
      const nodes = {};
      for (const [key,status] of Object.entries(view.nodes)) {
        nodes[key] = status === 'live' && ageMs > view.limits[key] ? 'stale' : status;
        if (nodes[key] === 'live') next = Math.min(next,view.limits[key]+1);
      }
      const mode = ageMs > 100000 ? 'stale' : 'snapshot';
      if (mode === 'snapshot') expiry = win.setTimeout(redraw,next-ageMs);
      publish(Object.freeze({mode,snapshotAt:view.at,ageMs,cycles:view.cycles,
        events:view.events,nodes:Object.freeze(nodes)}));
    }
    redraw();
  }
  async function refresh() {
    if (dead || suspended || offline || doc.hidden || request) return;
    win.clearTimeout(timer);
    if (!allowed()) { stop(); show(empty('demo')); return; }
    const q = new win.AbortController();
    request = q;
    const start = clock(), high = mono();
    // The deadline covers the response body too. A transport that ignores
    // cancellation must not keep the next refresh or the UI waiting forever.
    const cancelled = new Promise((_,reject) => {
      q.signal.addEventListener('abort', () => reject(Error('Cancelled')), {once:true});
    });
    const timeout = win.setTimeout(() => q.abort(), 8000);
    async function read() {
      const r = await win.fetch('/api/memory', {method:'GET', mode:'same-origin', credentials:'same-origin',
        redirect:'error', cache:'no-store', signal:q.signal, headers:{Accept:'application/json'}});
      if (request !== q || q.signal.aborted || r.status !== 200 || r.redirected || !/^application\/json(?:;|$)/i.test(r.headers.get('content-type') || ''))
        throw Error('Unavailable');
      return r.json();
    }
    let view;
    try {
      const data = await Promise.race([read(),cancelled]);
      if (request !== q) return;
      if (!allowed()) { stop(); show(empty('demo')); return; }
      const elapsed = elapsedSince(start,high);
      if (q.signal.aborted || elapsed >= 8000) throw Error('Timeout');
      view = project(data,elapsed);
    } catch {
      view = empty('unavailable');
    } finally {
      win.clearTimeout(timeout);
    }
    if (request !== q || dead) return;
    request = null;
    timer = win.setTimeout(refresh, 30000);
    show(view);
  }
  function disconnect() {
    offline=true;
    discard();
    show(empty('unavailable'));
  }
  function reconnect() { offline=false; void refresh(); }
  function hide() { suspended=true; discard(); show(empty('unavailable')); }
  function resume() {
    // A frozen page can miss a network transition while in the back/forward cache.
    suspended=false;
    if (typeof win.navigator?.onLine === 'boolean') offline=!win.navigator.onLine;
    if (!doc.hidden) void refresh();
  }
  function visibility() { if (doc.hidden) hide(); else resume(); }
  function stop() {
    dead=true; discard();
    doc.removeEventListener('visibilitychange',visibility);
    win.removeEventListener('offline',disconnect);
    win.removeEventListener('online',reconnect);
    win.removeEventListener('pagehide',hide);
    win.removeEventListener('pageshow',resume);
  }
  doc.addEventListener('visibilitychange',visibility);
  win.addEventListener('offline',disconnect);
  win.addEventListener('online',reconnect);
  win.addEventListener('pagehide',hide);
  win.addEventListener('pageshow',resume);
  show(empty('unavailable'));
  void refresh();
  return {refresh,stop};
}

/* Night watch. The model is a pure, local simulation; neither a click nor a
 * recovered save can submit a command to an external runner. Movement uses
 * animation time. Only accepted decisions advance the story clock. */
function startLivingShift(doc, win, settings) {
  'use strict';
  doc ??= document;
  win ??= window;
  const byId = id => doc.getElementById(id);
  const canvas = byId('walk'), talk = byId('talk'), choices = byId('choices');
  const useButton = byId('use'), closeButton = byId('close'), soundButton = byId('sound');
  const text = (id, value) => {
    const node = byId(id), next = String(value ?? '');
    if (node.textContent !== next) node.textContent = next;
  };
  const listeners = [];
  function listen(node, type, fn) {
    node?.addEventListener?.(type, fn);
    listeners.push(() => node?.removeEventListener?.(type, fn));
  }
  const own = (o,k) => typeof k === 'string' && Object.hasOwn(o,k);
  const reduced = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const stages = {
    review:'Разбор', supervised:'Под надзором', restricted:'Доступ ограничен',
    isolated:'Карцер', training:'В мастерской', cleared:'Проверен',
    released:'В строю', singing:'Читает в Храме'
  };
  const names = {
    guard:'Нокс', chief:'Иво', trainer:'Ада', cell:'Камеры',
    archive:'Архив', quarantine:'Карцер', altar:'Резонатор', exit:'Выход'
  };
  const role = {
    guard:'Караул', chief:'Начальник смены', trainer:'Наставница',
    cell:'Показания', archive:'Записи', quarantine:'Режим изоляции',
    altar:'Резонанс', exit:'Сдача смены'
  };
  const historyKey = 'hram.warden.shift.v1';
  const makeEngine = (history = []) => createTempleShift('ru', history);
  let engine = makeEngine(), state = engine.view(), world;
  let overlay = '', generation = 0, destroyed = false, hidden = false;
  let frame = 0, stamp = null, elapsed = 0, lastDraw = -Infinity;
  let held = null, replay = null, toastUntil = 0;
  const live = () => !destroyed && !doc.hidden && !hidden;
  const walking = () => live() && !talk.open;
  const manual = () => walking() && !replay;
  const station = id => own(state.stations, id) ? state.stations[id] : null;
  const nearId = () => world.position().id || world.position().near || '';
  const firstLine = () => {
    const opening = state.opening || 'В журнале пусто. А я слышал формулу.';
    return /^Нокс/.test(opening) ? opening : 'Нокс: ' + opening;
  };
  function toast(message = '', duration = 3800) {
    text('toast', message);
    byId('toast').hidden = !message;
    toastUntil = message && duration ? elapsed + duration : 0;
  }

  // The checksum catches accidental damage only. Replaying the engine's own
  // closed vocabulary, never importing a saved score, is the important check.
  let revision = 0, lastRaw = null, lastBody = '', store, writable = false;
  const checksum = s => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16);
  };
  function savedStatus(label, error = false) {
    if (error) byId('save').dataset.error = '1';
    else delete byId('save').dataset.error;
    text('save', label);
  }
  function protect(why) {
    writable = false;
    savedStatus(why + ' Игра в памяти вкладки.', true);
  }
  function recover() {
    try {
      store = win.localStorage;
      lastRaw = store.getItem(historyKey);
    } catch {
      protect('Нет доступа к сохранениям.');
      return;
    }
    if (lastRaw === null) {
      writable = true;
      savedStatus('Автосохранение на устройстве');
      return;
    }
    try {
      if (lastRaw.length > 160000) throw Error('size');
      const record = JSON.parse(lastRaw);
      const {version, history, position, revision:rev, signature} = record;
      const validId = s => typeof s === 'string' && s.length > 0 && s.length <= 100;
      if (version !== 1 || !Number.isSafeInteger(rev) || rev <= 0 ||
          !Array.isArray(history) || history.length > 2048 ||
          history.some(e => !e || !validId(e.id) || !validId(e.action) || Object.keys(e).length !== 2) ||
          !position || !Number.isInteger(position.x) || !Number.isInteger(position.y) ||
          Object.keys(position).length !== 2 || Object.keys(record).length !== 5 ||
          signature !== checksum(JSON.stringify({version,history,position,revision:rev}))) throw Error('format');
      const restored = makeEngine(history);
      if (JSON.stringify(restored.save()) !== JSON.stringify(history)) throw Error('replay');
      engine = restored;
      state = engine.view();
      if (!world.restore(position)) throw Error('position');
      revision = rev;
      lastBody = JSON.stringify({history,position});
      writable = true;
      savedStatus('Смена восстановлена');
    } catch {
      engine = makeEngine();
      state = engine.view();
      world.reset();
      protect('Старый файл не изменён.');
    }
  }
  function persist() {
    if (!writable || destroyed || replay) return;
    try {
      const history = engine.save(), {x,y} = world.position(), position = {x,y};
      const body = JSON.stringify({history,position});
      if (body === lastBody) return;
      if (store.getItem(historyKey) !== lastRaw) return protect('В другой вкладке другая смена.');
      if (body.length > 159800 || history.length > 2048) return protect('Журнал переполнен.');
      const data = {version:1,history,position,revision:revision + 1};
      const raw = JSON.stringify({...data, signature:checksum(JSON.stringify(data))});
      store.setItem(historyKey, raw);
      lastRaw = raw;
      lastBody = body;
      revision++;
      savedStatus('Сохранено на устройстве');
    } catch {
      protect('Не удалось сохранить.');
    }
  }
  listen(win, 'storage', e => {
    if ((e.key === null || e.key === historyKey) && e.newValue !== lastRaw)
      protect('Смена изменена в другой вкладке.');
  });

  // Audio is downstream of the simulation. Even an unsupported or interrupted
  // device cannot change a verdict, add time, or prevent a full silent game.
  const dialogSound = byId('dialogSound'), mixer = byId('mixer');
  const mixKey = 'hram.warden.mix.v1';
  const levels = {master:.8, ambience:.5, sfx:.85, score:.42, choir:.8};
  let wantsSound = false, soundState = 'off', audio = null, shiftId = 1;
  let guardTile = null, pausedAudio = false;
  try {
    const stored = JSON.parse(win.localStorage.getItem(mixKey));
    wantsSound = stored?.enabled === true;
    for (const bus of Object.keys(levels)) {
      const v = stored?.levels?.[bus];
      if (Number.isFinite(v) && v >= 0 && v <= 1) levels[bus] = v;
    }
  } catch { /* Private windows can still play the entire chapter. */ }
  function keepMix() {
    try { win.localStorage.setItem(mixKey,JSON.stringify({enabled:wantsSound,levels})); } catch {}
  }
  const activeAudio = () => ['running','paused','starting'].includes(soundState);
  function audioState(value) {
    if (destroyed) return;
    soundState = value;
    const active = activeAudio();
    const blocked = value === 'blocked' || value === 'unavailable';
    const action = active ? 'Выключить звук' : blocked ? 'Повторить запуск звука' : 'Включить звук';
    const status = ({running:'Звук включён',starting:'Подключение звука',paused:'Звук на паузе',
      off:'Звук выключен',blocked:'Звук прерван. Нажмите на динамик ещё раз.',
      unavailable:'Звук недоступен. Все события видны на экране.'})[value] || '';
    for (const button of [soundButton,dialogSound]) if (button) {
      button.dataset.state = value;
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',action);
      button.title = action + ' · Громкость в меню паузы';
    }
    if (byId('mixStatus')) {
      text('mixStatus',status);
      byId('mixStatus').hidden = !blocked && overlay !== 'pause';
    }
    if (blocked && !talk.open && live()) toast(status);
  }
  try {
    if (typeof createShiftAudio === 'function') audio = createShiftAudio(win,audioState);
  } catch { audioState('unavailable'); }
  function play(method,...args) {
    if (!audio) return;
    try { return audio[method](...args); }
    catch {
      const old = audio;
      audio = null;
      try { old.destroy(); } catch {}
      audioState('unavailable');
    }
  }
  function pauseAudio(value) {
    if (value === pausedAudio) return;
    pausedAudio = value;
    play('pause',value);
  }
  function soundChoice(enabled) {
    wantsSound = enabled;
    keepMix();
    if (!enabled) { play('mute'); audioState('off'); return; }
    if (!audio) return audioState('unavailable');
    play('enable');
  }
  function toggleSound() { soundChoice(!activeAudio()); }
  listen(soundButton,'click',toggleSound);
  listen(dialogSound,'click',toggleSound);
  for (const bus of Object.keys(levels)) {
    play('setLevel',bus,levels[bus]);
    const input = byId('mix-'+bus);
    if (!input) continue;
    function display() {
      input.value = String(Math.round(levels[bus]*100));
      input.setAttribute('aria-valuetext',input.value+'%');
      if (byId('level-'+bus)) text('level-'+bus,input.value+'%');
    }
    display();
    listen(input,'input',() => {
      const n = Number(input.value);
      if (!Number.isFinite(n)) return;
      levels[bus] = Math.min(1,Math.max(0,n/100));
      play('setLevel',bus,levels[bus]);
      display();
      keepMix();
    });
  }
  audioState('off');

  // Matches the processional runner and wooden planks in world.terrain().
  function surface({x,y}) {
    if ((y===4 || y===14) && (x===9 || x===19) ||
        y===14 && x>=20 || (y===13 || y===15) && x>=23 && x<=25) return 'bridge';
    if (y>=3 && y<=16 && (x===13 || x===14 || x===15 && y<=5)) return 'carpet';
    return 'stone';
  }
  function guardStep() {
    const now = world.actors?.().guard, prior = guardTile;
    guardTile = now;
    if (!now || !prior || !manual() || reduced?.matches ||
        Math.abs(now.x-prior.x)+Math.abs(now.y-prior.y)!==1) return;
    const p = world.position();
    play('step',surface(now),true,Math.min(1,Math.hypot(p.x-now.x,p.y-now.y)/18));
  }

  // Only committed decisions create cues, never a render or restored history.
  // A single event supplies caption and cue; use observable results only.
  function respond(previous,place,action) {
    const serial = engine.save().length;
    const singers = state.cases.filter(b=>['released','singing'].includes(b.stage)).map(b=>b.id);
    const events = [];
    function emit(type,caption,fields={}) {
      const event = {
        id:[shiftId,serial,events.length,type].join(':'), shiftId, serial, place, action,
        minute:previous.minute, type, caption, outcome:'accepted', ...fields
      };
      events.push(event);
      play('cue',event);
    }
    const [verb,subject] = action.split(':');
    if (verb === 'exam') {
      const b = state.cases.find(item=>item.id===subject);
      if (b?.control?.length) {
        const passed = b.verified && b.control.every(r=>r.ok);
        emit(passed?'pass':'fail',passed?'Контроль пройден':'Контроль не пройден',
          {outcome:passed?'pass':'fail'});
      }
    } else if (verb === 'fit') emit('lesson','Урок завершён');
    else if (verb === 'undo') emit('rollback','Урок отменён');
    else if (action === 'recite' && !previous.choir.performed && state.choir.performed)
      emit('recite','Хор · '+singers.length+'/3',{singers});
    else if (action === 'report') emit('order','Рапорт принят');
    else if (verb === 'hear') emit('evidence','Показание записано');
    else if (action === 'trace' || action === 'copies') emit('evidence','Улика в архиве');
    else if (!['wait','finish','echo','ledger'].includes(action)) emit('order','Приказ принят');
    const beforeA = previous.cases.find(b=>b.id==='aster');
    const afterA = state.cases.find(b=>b.id==='aster');
    if (!beforeA?.source && afterA?.source)
      emit('evidence','Получена выписка',{place:'archive',minute:action==='ledger'?previous.minute:state.minute});
    if (!previous.events.echo && state.events.echo)
      emit('altar','Печать с пюпитра',{place:'altar',minute:action==='echo'?previous.minute:state.minute});
    if (previous.npcs.guard !== state.npcs.guard && state.npcs.guard !== 'guard')
      emit('escort','Нокс → '+station(state.npcs.guard)?.name,{place:state.npcs.guard});
    if (previous.doors.quarantine !== state.doors.quarantine) {
      const open = state.doors.quarantine;
      emit(open?'unlock':'lock',open?'Затвор открыт':'Верхний проход заперт',
        {place:'quarantine',minute:open && action!=='review' && verb!=='appeal'?state.minute:previous.minute});
    }
    const strike = state.events.strike && !previous.events.strike;
    if (state.alarm === 'critical' && previous.alarm !== 'critical' || strike)
      emit('alarm','Красная лампа',{minute:strike?45:previous.minute});
    if (state.bell > previous.bell) {
      const atBell = singers.filter(id=>!(id==='aster' && state.bell===1 && state.events.gap));
      const chime = ['','21:45','22:30','23:15','00:00'][state.bell];
      emit('bell',chime+' · '+(state.bell===1 ?
        (state.events.gap?'партия Aster пропущена':'вступает Aster') :
        'голосов: '+atBell.length+'/3'), {singers:atBell,minute:45*state.bell,place:'altar'});
    }
    if (!previous.ended && state.ended) emit('end','Смена сдана',{outcome:state.ending,minute:state.minute});
    return events;
  }

  // The map is authoritative for proximity. No remote-order shortcut is
  // exposed: even choosing a destination starts a physical walking route.
  const controls = {up:[0,-1], down:[0,1], left:[-1,0], right:[1,0]};
  let lastTile = '', unsettled = false;
  function atPost(id, room) {
    const moving = world?.position().moving;
    if (moving) id = null;
    const place = station(id);
    canvas.dataset.room = room || '';
    canvas.dataset.near = id || '';
    byId('near').dataset.face = id || '';
    text('room', room);
    text('near', place?.speaker || place?.name || 'В пути');
    text('use', replay ? 'К итогу' : moving ? 'В пути' : state.ended ? 'Итог смены' : !id ? 'Карта' :
      ['guard','chief','trainer'].includes(id) ? 'Говорить' : 'Осмотреть');
  }
  function syncTile(force = false) {
    const p = world.position(), tile = p.x+':'+p.y;
    const traveling = !!p.moving;
    const changed = canvas.dataset.moving !== String(traveling);
    canvas.dataset.moving = String(traveling);
    useButton.disabled = traveling && !replay;
    if (lastTile !== tile || force || changed) {
      const moved = lastTile && lastTile !== tile;
      lastTile = tile;
      canvas.dataset.x = String(p.x);
      canvas.dataset.y = String(p.y);
      atPost(traveling ? null : p.id || p.near, p.room);
      if (traveling && !replay) text('use','В пути');
      if (moved && !force && !replay) {
        play('step',surface(p),false,0);
        if (!toastUntil) toast();
        unsettled = true;
      }
    }
    // Coalesce walking saves; unload/visibility handlers flush mid-route.
    if (unsettled && !p.moving && !held && !replay) {
      persist();
      unsettled = false;
    }
  }
  function refresh() {
    state = engine.view();
    play('scene',state);
    const minute = Math.max(0,Math.min(180,state.minute));
    text('clock', state.clock);
    text('phase', state.phase);
    text('task', replay ? replay.caption : state.goal);
    byId('phase').dataset.phase = state.phase;
    canvas.dataset.alarm = state.alarm;
    canvas.dataset.target = state.nextStation || '';
    canvas.dataset.ended = String(Boolean(state.ended));
    const watch = byId('watch');
    if (watch) {
      watch.style?.setProperty?.('--time',(minute*2)+'deg');
      watch.dataset.bells = String(Math.floor(minute/45));
      watch.dataset.alarm = state.alarm;
      const alarms = {normal:'Тихо',warning:'Предупреждение',critical:'Тревога',clear:'Отбой'};
      watch.setAttribute('aria-label','На часах '+state.clock+'. '+state.phase+'. '+(alarms[state.alarm] || ''));
    }
    syncTile(true);
  }
  function stopFrame() {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    stamp = null;
    held = null;
  }
  function schedule() {
    if (walking() && !frame) frame = win.requestAnimationFrame(run);
  }
  function paint() {
    lastDraw = elapsed;
    world.draw(elapsed);
    guardStep();
    syncTile();
  }
  function run(t) {
    frame = 0;
    if (!walking()) return;
    if (stamp !== null) elapsed += Math.min(100,Math.max(0,t-stamp));
    stamp = t;
    if (held && elapsed >= held.next) {
      held.next = elapsed + 122;
      step(...controls[held.dir]);
    }
    if (replay) advanceReplay();
    if (walking() && elapsed - lastDraw >= 32) paint();
    if (toastUntil && elapsed >= toastUntil) toast();
    schedule();
  }
  function step(dx,dy) {
    if (!manual() || !Number.isInteger(dx) || !Number.isInteger(dy) ||
        Math.abs(dx) + Math.abs(dy) !== 1) return false;
    const ok = world.step(dx,dy);
    if (ok) { syncTile(); paint(); }
    return ok;
  }
  function walkTo(id) {
    if (!manual() || !station(id)) return false;
    held = null;
    canvas.focus({preventScroll:true});
    toast();
    const ok = world.walkTo(id);
    syncTile();
    if (ok === false) toast('Путь закрыт. Подойдите с другой стороны.');
    schedule();
    return ok !== false;
  }
  function use() {
    if (!walking()) return false;
    if (replay) { stopReplay(); return true; }
    if (world.position().moving) return false;
    if (state.ended) { debrief(); return true; }
    if (!nearId()) { routes(); return true; }
    return world.use() !== false;
  }
  function arrive(id) {
    if (!walking() || !station(id) || nearId() !== id) return;
    syncTile();
    if (replay) {
      if (replay.to === id) {
        replay.to = '';
        replay.next = elapsed + 400;
      }
      return;
    }
    if (state.ended) return debrief();
    converse(id);
  }

  // A generation token invalidates detached controls, even when the next
  // question happens to offer a button with exactly the same action id.
  function openPanel(kind, face, title, speech, effect = '') {
    stopFrame();
    // Observing the plan or the ledger pauses the walk, it does not cancel
    // the chosen route. Only a new destination, direct step or arrival does.
    if (kind === 'station' || kind === 'debrief') world.stop();
    toast();
    overlay = kind;
    pauseAudio(!!replay || kind === 'pause' || kind === 'temple' || kind === 'reset');
    if (mixer) {
      mixer.hidden = kind !== 'pause';
      if (mixer.hidden) mixer.open = false;
    }
    if (byId('cueLine')) byId('cueLine').hidden = true;
    if (byId('mixStatus')) byId('mixStatus').hidden =
      kind !== 'pause' && soundState !== 'blocked' && soundState !== 'unavailable';
    generation++;
    talk.dataset.face = face;
    talk.dataset.scene = face;
    talk.dataset.panel = kind;
    text('speaker', title);
    text('speech', speech);
    text('effect', effect);
    byId('effect').hidden = !effect;
    delete choices.dataset.atlas;
    choices.replaceChildren();
    if (!talk.open) talk.showModal();
    talk.scrollTop = 0;
    choices.scrollTop = 0;
    closeButton.focus({preventScroll:true});
    byId('pause').setAttribute('aria-pressed', String(kind === 'pause'));
  }
  function afterClose() {
    if (talk.open || destroyed || !overlay) return;
    if (overlay === 'intro' && receiptPanel?.generation === generation) return intro();
    generation++;
    const fromIntro = overlay === 'intro';
    overlay = '';
    pauseAudio(!!replay);
    if (!world.position().moving) world.leave?.();
    held = null;
    talk.scrollTop = 0;
    byId('pause').setAttribute('aria-pressed','false');
    if (live()) canvas.focus({preventScroll:true});
    if (fromIntro) enterShift();
    schedule();
  }
  function closePanel() {
    if (talk.open && overlay === 'intro' && receiptPanel?.generation === generation) return intro();
    if (talk.open) talk.close();
    afterClose();
  }
  function row(tag, title, hint) {
    const host = doc.createElement(tag), heading = doc.createElement('strong');
    heading.textContent = title;
    host.append(heading);
    if (hint) {
      const small = doc.createElement('small');
      small.textContent = hint;
      host.append(small);
    }
    choices.append(host);
    return host;
  }
  function entry(title, hint) {
    const item = row('div', title, hint);
    item.className = 'entry';
    return item;
  }
  let lastPress = null;
  function option(id, label, hint, run, data = {}) {
    const button = row('button',label,hint), issued = generation;
    button.type = 'button';
    Object.assign(button.dataset,{action:id},data);
    button.onclick = event => {
      if (!live() || !talk.open || generation !== issued || event?.detail > 1) return;
      if (event?.detail > 0 && Number.isFinite(event.timeStamp)) {
        const {timeStamp:t,clientX:x,clientY:y} = event;
        if (lastPress && t-lastPress.t < 320 && Math.hypot(x-lastPress.x,y-lastPress.y) < 22) return;
        lastPress = {t,x,y};
      }
      run();
    };
    return button;
  }
  function enterShift() {
    if (state.ended) debrief();
    else if (!engine.save().length) toast(firstLine(),0);
    else toast('Продолжаем с '+state.clock+'. Журнал смены: J.');
  }
  function intro() {
    const saved = engine.save().length > 0;
    const story = saved ? (state.ended ? 'Караул сдан. Можно открыть итог или повторить решения.' :
      'Смена сохранена. '+state.goal) :
      'Вы начальник Темницы. Иво ведёт смену. До полуночи решите, кого можно вернуть в хор Храма.\n\n' +
      firstLine()+'\nНокс рядом. Нажмите «Говорить» или E.';
    openPanel('intro','guard','Тренировка · '+state.clock,
      (bridge ? 'Дела вымышлены. ' : 'Тренировка без связи с Храмом. ') + story);
    const start = enabled => {
      closePanel();
      soundChoice(enabled);
    };
    const yes = option('start-sound','Заступить со звуком','Громкость можно изменить в меню паузы.',()=>start(true));
    const no = option('start-quiet','Играть тихо','Все подсказки останутся на экране.',()=>start(false));
    if (bridge) option('observe-intro','Дозор Храма','Только чтение',()=>observe(true));
    (wantsSound ? yes : no).focus({preventScroll:true});
  }
  function pause() {
    if (!walking()) return;
    if (replay) return stopReplay();
    openPanel('pause','pause','Передышка',
      'Шаги и разговоры не отнимают времени. Часы идут только после приказа. ' +
      'В полночь караул сменится. Подойдите к человеку или нажмите на него на карте.\n\n' +
      'Уроки меняют веса маленьких местных классификаторов. Внешние боты и большие языковые модели не подключены.');
    option('resume','Продолжить обход','Esc',closePanel);
    observationOption();
    option('routes','Посты и комнаты','M',routes);
    option('journal','Открыть журнал','J',journal);
    option('reset','Начать заново','Потребуется подтверждение.',requestReset);
  }
  function resume() {
    if (overlay === 'pause') closePanel();
  }
  // The atlas is a paused projection, not a second world. Tile geometry,
  // open gates and paths all come from the same world that resolves a walk.
  // No scene tick, engine action, timer or save is started by previewing.
  function routeAtlas(plan) {
    if (!doc.createElementNS || !world.atlas || !world.pathTo) return null;
    const {tiles,shutter} = world.atlas(), posts = world.stations();
    if (!tiles?.length || !plan.every(id => posts[id])) return null;
    const pos = world.position(), w=tiles[0].length, h=tiles.length;
    const sheet=doc.createElement('canvas'), ctx=sheet.getContext?.('2d');
    if (!ctx) return null;
    const unit=16, X=x=>(x+.5)*unit, Y=y=>(y+.5)*unit;
    sheet.width=w*unit; sheet.height=h*unit;
    sheet.setAttribute('aria-hidden','true');
    sheet.className='atlas-sheet';
    const rect = (x,y,dx,dy,c) => { ctx.fillStyle=c; ctx.fillRect(x,y,dx,dy); };
    const ink='#0a101c', amber='#ffd183', trail='#78efd8';
    const stone = t => !t || t==='#' || t==='|' || t==='o';
    const water = (x,y) => tiles[y]?.[x]==='~';
    rect(0,0,w*unit,h*unit,ink);
    for(let j=0;j<h;j++) for(let i=0;i<w;i++){
      const t=tiles[j][i], x=i*unit,y=j*unit, seed=(i*17+j*53+i*j*7)%13;
      if(stone(t)){
        // Split-faced masonry: highlights on the roof, black floor contact.
        rect(x,y,16,16,'#161c2b');
        rect(x+1,y+1,14,10,seed<5?'#273045':'#232a40');
        rect(x+1,y+1,14,1,'#303954');
        if(!stone(tiles[j+1]?.[i])){
          rect(x,y+11,16,3,'#101523'); rect(x,y+14,16,2,'#657184');
        }
        if(!stone(tiles[j-1]?.[i])) rect(x,y,16,2,'#69708a');
        if(!stone(tiles[j][i-1])) rect(x,y,2,16,'#626780');
        if(!stone(tiles[j][i+1])) rect(x+14,y,2,16,'#505c74');
        if(t==='o'){
          rect(x,y,16,15,ink); rect(x+2,y+1,12,10,'#7e8495');
          rect(x+4,y+3,8,6,'#414a63'); rect(x+3,y+11,10,2,'#363f59');
        }
      } else if(t==='~'){
        rect(x,y,16,16,'#102739');
        rect(x+1+seed%6,y+3,8,2,seed<6?'#36768b':'#1f485c');
        rect(x+5,y+11,5+seed%6,1,'#408191');
        if(!water(i,j-1)) rect(x,y,16,2,'#0b1626');
        if(!water(i,j+1)) rect(x,y+14,16,2,'#377182');
      } else {
        rect(x,y,16,16,seed<6?'#403d48':'#3c3b46');
        rect(x,y,16,1,'#323240'); rect(x,y,1,16,'#37343f');
        if(seed<5) rect(x+4+seed,y+7,3,1,'#50505e');
        if(stone(tiles[j-1]?.[i])) rect(x,y,16,5,'#17192468');
        if(t==='s'){
          rect(x+1,y+4,14,11,'#211e28'); rect(x+1,y+2,14,10,'#554445');
          rect(x+2,y+2,12,2,'#897061'); rect(x+3,y+7,10,2,'#362a33');
        }
        if(water(i,j-1)&&water(i,j+1)){
          for(let a=0;a<16;a+=4) rect(x+a,y+1,3,14,'#8d6650');
          rect(x,y+1,16,2,'#cf9c6a'); rect(x,y+13,16,2,'#584041');
        }
      }
    }
    // The east grille is a door, not the isolation room itself. Even when
    // shut, the other entrance remains available via the ordinary pathfinder.
    for(const x of [24,25]){
      const left=x*unit, top=6*unit;
      if(shutter) {
        rect(left,top,16,16,'#241b29');
        for(let k=1;k<16;k+=5) rect(left+k,top,2,16,'#df7166');
        rect(left,top+6,16,3,'#ff9d7b');
      } else rect(left+(x===24?0:13),top,3,16,'#6a997f');
    }
    const diamond=(x,y,d,color)=>{
      for(let j=1-d;j<d;j++) rect(x-d+Math.abs(j),y+j,2*(d-Math.abs(j)),1,color);
    };
    const target=state.ended?'':state.nextStation;
    for(const [id,p] of Object.entries(posts)){
      const x=X(p.x),y=Y(p.y);
      rect(x-1,y-12,2,10,'#b19474'); diamond(x,y,7,ink);
      diamond(x,y,5,id===target?trail:'#d9b286'); diamond(x,y,2,ink);
    }
    // The only animation in the paused map is a directional ink trail.
    const ns='http://www.w3.org/2000/svg';
    const vector=(tag,attrs)=>{
      const node=doc.createElementNS(ns,tag);
      for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,String(v));
      return node;
    };
    const trace=vector('svg',{'aria-hidden':'true',class:'atlas-trace',
      viewBox:'0 0 '+sheet.width+' '+sheet.height,preserveAspectRatio:'none'});
    // A faint, non-interactive copy crosses wall plaques, so a trail
    // never appears to dead-end at an unrelated post.
    const over=vector('svg',{'aria-hidden':'true',class:'atlas-trace atlas-over',
      viewBox:'0 0 '+sheet.width+' '+sheet.height,preserveAspectRatio:'none'});
    const ghost=vector('polyline',{fill:'none',stroke:trail,'stroke-width':3,'stroke-dasharray':'7 5'});
    over.append(ghost);
    const shadow=vector('polyline',{fill:'none',stroke:ink,'stroke-width':6});
    const line=vector('polyline',{fill:'none',stroke:trail,'stroke-width':3,'stroke-dasharray':'7 5'});
    const dest=vector('rect',{width:8,height:8,stroke:ink,'stroke-width':2,fill:trail});
    const pointer=vector('path',{d:'M0 -10 L10 0 L0 10 L-10 0 Z',fill:amber,
      stroke:ink,'stroke-width':3,transform:'translate('+X(pos.x)+' '+Y(pos.y)+')'});
    trace.append(shadow,line,dest,pointer);
    const note=doc.createElement('div'), here=doc.createElement('span'), aim=doc.createElement('span');
    note.className='atlas-note';
    here.textContent='◆ '+(pos.room||'Вы здесь');
    note.append(here,aim);
    const message=doc.createElement('p');
    message.className='atlas-goal';
    const occupants = id => state.cases.filter(c=>c.station===id).map(c=>c.name);
    const where = id => id==='cell'?'Камеры':station(id)?.name || names[id];
    const work = id => {
      if(!id || id===target || state.ended) return state.goal;
      if(!state.started) return 'Сначала примите у Нокса ключи от смены.';
      const people=occupants(id);
      if(people.length && ['cell','quarantine','trainer'].includes(id))
        return where(id)+': '+people.join(', ')+'.';
      if(id==='guard' && state.patrol.busy)
        return 'Нокс на задании до '+state.patrol.until+'. Экзамены подождут.';
      const cue={
        chief:'У Иво можно оформить приказ или оспорить меру.',
        altar:'К хору допущено: '+state.choir.ready+' из 3. Здесь звучит формула.',
        cell:'Койки пусты. В галерее никого не осталось.',
        archive:'Здесь хранятся записи дежурного и копии печатей.',
        guard:'Нокс принимает экзамены и ходит за уликами.',
        quarantine:'Карцер пуст. Изоляция не заменяет урок.',
        trainer:'Ада проводит уроки. Проверку принимает Нокс.',
        exit:'Незакрытые дела останутся сменщику.'
      };
      return cue[id]||state.goal;
    };
    const paths=Object.fromEntries(plan.map(id=>[id,world.pathTo(id)]));
    function steps(n){
      const last=n%10;
      return n+' '+(n%100>=11&&n%100<=14?'шагов':last===1?'шаг':last>=2&&last<=4?'шага':'шагов');
    }
    const preview = id => {
      const path=paths[id] || [], end=path.at(-1);
      const points=[[pos.x,pos.y],...path].map(([x,y])=>X(x)+','+Y(y)).join(' ');
      for(const pathLine of [line,shadow,ghost]) pathLine.setAttribute('points',points);
      dest.setAttribute('visibility',end?'visible':'hidden');
      if(end) {dest.setAttribute('x',X(end[0])-4); dest.setAttribute('y',Y(end[1])-4);}
      const name=station(id)?.speaker;
      const near=!end && ['guard','chief','trainer'].includes(id)&&state.npcs[id]===id;
      aim.textContent=id?'→ '+where(id)+' · '+(end?steps(path.length):near?name:'рядом'):'Смена сдана';
      message.textContent=(shutter?'Затвор закрыт. ':'')+work(id);
    };
    const wrap=doc.createElement('div');
    wrap.className='atlas-floor';
    wrap.append(sheet,trace,over);
    choices.dataset.atlas='true';
    choices.append(wrap,note,message);
    preview(target);
    function pin(btn,id){
      const p=posts[id], main=btn.querySelector('strong'), small=btn.querySelector('small');
      const actor=['chief','guard','trainer'].includes(id)?station(id).speaker:'';
      const secondary = actor ? actor+(state.npcs[id]!==id?' · связь':'') :
        id==='cell'?'В камерах: '+occupants(id).length :
        id==='altar'?'Голосов: '+state.choir.ready+'/3' :
        id==='quarantine'?(shutter?'Затвор закрыт':'Свободен'):'';
      const full=(id==='cell'?'Камеры · ':'')+main.textContent+' · '+(small?.textContent||'')+' · '+steps(paths[id].length);
      btn.setAttribute('aria-label',full); btn.title=full;
      main.textContent=where(id);
      if(small) small.textContent=secondary;
      btn.style.setProperty('--post-x',((p.x+.5)*100/w)+'%');
      // Keep the player's diamond clear. Place any overlapping plaque
      // outside the hero's row ONCE on open, never under a moving cursor.
      // At a 322px map height a 46px plaque fits within 2.58 tiles.
      let edge=p.y-.20;
      if(id==='quarantine' && shutter) edge=10.8;
      if(Math.abs(pos.x-p.x)<=5 && pos.y+.5>=edge-3.4 && pos.y+.5<=edge+.8) {
        const ceiling=p.y<=4 ? 2.7 : p.y<=9 ? 6.7 : 11.7;
        edge=pos.y-.28>=ceiling ? pos.y-.28 : pos.y+3.94;
      }
      btn.style.setProperty('--post-y',(edge*100/h)+'%');
      btn.addEventListener('pointerenter',()=>preview(id));
      btn.addEventListener('focus',()=>preview(id));
      btn.addEventListener('pointerleave',()=>preview(doc.activeElement?.dataset?.route || target));
      btn.addEventListener('blur',()=>preview(target));
      wrap.append(btn);
    }
    // A patrolling guard at your elbow is not the fixed watch desk.
    return {pin,atDesk:id=>paths[id].length===0};
  }
  function routes() {
    if (replay) return stopReplay();
    openPanel('routes','routes','Карта темницы',
      'Выберите пост. Шаги не тратят время.');
    const plan = ['chief','altar','cell','archive','guard','quarantine','trainer','exit'];
    const ids = new Set([...plan,...Object.keys(state.stations)]);
    const atlas = ids.size===plan.length ? routeAtlas(plan) : null;
    for (const id of ids) {
      const p = station(id);
      if (!p) continue;
      const here = atlas ? atlas.atDesk(id) : nearId()===id;
      const hint = [here ? 'Вы здесь' : '', p.speaker !== p.name ? p.speaker : '',
        id === state.nextStation ? 'Следующая зацепка' : ''].filter(Boolean);
      const btn = option('walk',p.name || names[id],hint.join(' · ') || role[id],
        () => { closePanel(); walkTo(id); },{route:id});
      if (here) btn.dataset.here = 'true';
      if (state.nextStation === id) btn.dataset.next = 'true';
      if (doc.createElementNS && plan.includes(id)) {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = doc.createElementNS(ns,'svg'), stamp = doc.createElementNS(ns,'use');
        svg.setAttribute('aria-hidden','true');
        svg.setAttribute('width','22');
        svg.setAttribute('height','22');
        svg.setAttribute('viewBox',id === 'archive' ? '0 0 20 20' : '0 0 24 24');
        stamp.setAttribute('href',id === 'archive' ? '#book' :
          id === 'quarantine' ? '#face-cell' : '#face-'+id);
        svg.append(stamp);
        btn.append(svg);
      }
      atlas?.pin(btn,id);
    }
  }
  function price(a) {
    const cost = Number(a.cost) || 0;
    if (cost <= 0) return a.hint || '';
    const final = state.minute + cost >= 180;
    return [cost+' мин', a.hint, final ? 'Прозвучит последний колокол.' : ''].filter(Boolean).join(' · ');
  }
  function converse(id, effect = '') {
    const p = station(id);
    if (!p || nearId() !== id) return closePanel();
    const title = [p.speaker || names[id],p.name].filter((x,i,list) => x && list.indexOf(x) === i);
    if (world.position().viaBell) title.push('по связи');
    openPanel('station', id, title.join(' · '), p.body, effect);
    for (const action of p.actions) {
      option(action.id,action.label,price(action),() => {
        if (action.confirm) confirmOrder(id,action);
        else issue(id,action.id,false);
      },{station:id});
    }
    if (!p.actions.length || state.nextStation !== id) {
      const leave = option('leave','Вернуться в коридор',state.goal,closePanel);
      // "Let time pass" must not look like the only way to leave the guard.
      if (p.actions.length && p.actions.every(a => a.id === 'wait')) choices.prepend?.(leave);
    }
  }
  function confirmOrder(id,action) {
    if (nearId() !== id) return closePanel();
    openPanel('confirm',id,'Подтвердить приказ?',action.label,price(action));
    option('cancel','Отменить','Без потери времени.',() => converse(id));
    option('accept','Отдать приказ',action.label,() => issue(id,action.id,true),
      {confirm:action.id,danger:'true'});
  }
  function issue(id,actionId,approve) {
    if (!talk.open || nearId() !== id || replay || state.ended ||
        talk.dataset.scene !== id || overlay !== (approve ? 'confirm' : 'station')) return;
    const action = station(id)?.actions.find(a => a.id === actionId);
    if (!action || Boolean(action.confirm) !== approve) return;
    const before = state;
    const result = engine.act(id,actionId,{approve});
    if (!result.ok) return converse(id,result.message);
    refresh();
    persist();
    paint();
    const signals = respond(before,id,actionId);
    const fresh = state.log.slice(0,Math.max(0,state.log.length-before.log.length));
    const extra = actionId === 'recite' ? [] :
      fresh.filter(line => line.text !== result.message).slice(0,2).reverse();
    const effect = [[before.clock,result.message].filter(Boolean).join(' · '),
      ...extra.map(line => line.text)].join('\n');
    if (state.ended) debrief(effect);
    else converse(id,effect);
    const caption = byId('cueLine');
    if (caption && signals.length) {
      caption.hidden = false;
      caption.dataset.events = signals.map(event=>event.type).join(' ');
      caption.dataset.lastEvent = signals.at(-1).id;
      caption.dataset.failure = String(signals.some(event=>event.type==='fail' || event.type==='alarm'));
      text('cueLine',signals.map(event=>event.caption).join(' · '));
    }
  }

  // The player can follow an individual disputed check from diagnosis to
  // independent control. An unexamined case has no invented percentage.
  function grade(b) {
    if (b.baseline == null || b.passed == null) return 'Нет замеров';
    const summary = ['Правила v'+b.version, 'Практика '+b.baseline+' → '+b.passed+'/'+b.total];
    if (b.control?.length) {
      const passed = b.control.filter(r => r.ok).length;
      const before = b.controlBaseline == null ? '' : b.controlBaseline+' → ';
      summary.push('Контроль '+before+passed+'/'+b.control.length);
    } else summary.push('Контроль ещё не проводился');
    return summary.join(' · ');
  }
  function dossiers() {
    for (const b of state.cases) {
      const stage = b.stageLabel || stages[b.stage] || b.stage;
      option('file',b.name+' · '+stage,grade(b),() => dossier(b),
        {case:b.id});
    }
  }
  function dossier(b) {
    const place = station(b.station);
    const info = [place?.name, b.riskLabel ? 'Риск: '+b.riskLabel : '',
      b.accessLabel, grade(b), b.prayer].filter(Boolean);
    openPanel('file',b.station || 'journal',b.name,info.join('\n'));
    option('back','Журнал смены','',journal);
    if (b.weights) option('weights','Как изменились правила','Веса до и после уроков.',() => weights(b));
    if (b.order && b.until) entry('Пересмотр в '+b.until, 'До пересмотра: '+b.left+' мин. Истечение срока не означает допуск в хор.');
    if (b.exhibits?.length) {
      for (const clue of b.exhibits) entry(clue.clock+' · '+clue.source,clue.text);
    } else for (const clue of b.clues || []) entry('Свидетельство',clue);
    if (b.controlPrevious?.length) {
      const old = b.controlPrevious, score = old.filter(r=>r.ok).length;
      const error = old.find(r=>!r.ok);
      entry('Прошлый контроль · v'+b.controlPreviousVersion+' · '+score+'/'+old.length,
        error ? error.test+': '+error.actual+' вместо '+error.expected+'.' : 'Зачёт по прошлой версии.');
    }
    if (!b.evidence?.length) {
      entry('Дело ещё не изучено','Соберите показания и проверьте записи на месте.');
      return;
    }
    for (const [label,rows] of [['Контроль',b.control],['Проба',b.evidence]]) {
      for (const r of rows || []) {
        const verdict = r.ok ? 'Зачёт' : 'Ошибка';
        const baseline = (label === 'Проба' ? b.initial : b.controlInitial)?.find(x => x.key === r.key);
        const change = baseline && baseline.actual !== r.actual ? 'Было: '+baseline.actual+'. ' : '';
        const line = change+(r.ok ? r.actual : 'Получено: '+r.actual+'. Нужно: '+r.expected+'.');
        entry(label+' · '+r.test+' · '+verdict,line).dataset.result = r.ok ? 'pass' : 'fail';
      }
    }
  }
  function weights(b) {
    const labels = {pause:'Стоп-сигнал',scope:'Пределы роли',proof:'Проверка печати',
      count:'Исключение дублей',silence:'Полная тишина'};
    const description = 'Слева исходные веса, справа текущие. Порядок: пороговый сдвиг, ' +
      'пауза, чужая задача, число пустых строк, число лишних оттисков. Правило срабатывает при сумме выше нуля.';
    openPanel('weights','trainer',b.name+' · v'+b.version,description);
    option('file','Вернуться к делу',grade(b),() => dossier(b));
    for (const [key,after] of Object.entries(b.weights)) {
      const prior = b.initialWeights?.[key];
      const show = w => '['+w.join(', ')+']';
      const changed = prior && show(prior) !== show(after);
      const title = (labels[key] || key)+(changed ? ' · пересчитано' : '');
      const left = prior ? show(prior)+' → ' : b.initialWeights ? 'Добавлено → ' : '';
      entry(title,left+show(after));
    }
    entry('Локальная модель','Уроки меняют числа. Ограничение доступа и карцер их не меняют. Это не обучение внешней языковой модели.');
  }
  function journal() {
    if (replay) return stopReplay();
    openPanel('journal','journal','Журнал тренировки',firstLine());
    observationOption();
    if (state.ended) option('result','Итог смены','',() => debrief());
    dossiers();
    for (const line of state.log) entry(line.clock,line.text);
    if (win.Blob && win.URL?.createObjectURL) {
      option('export','Скачать протокол','JSON · только эта смена и результаты проверок.',exportLog);
    }
  }
  function exportLog() {
    const protocol = {format:historyKey,mode:'offline-simulation',
      decisions:engine.save(),log:state.log,cases:state.cases,ending:state.ending};
    const file = new win.Blob([JSON.stringify(protocol,null,2)],{type:'application/json'});
    const url = win.URL.createObjectURL(file), link = doc.createElement('a');
    link.href = url;
    link.download = 'hram-night-watch.json';
    doc.body.append(link);
    link.click();
    link.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1500);
  }
  function debrief(effect = '') {
    const count = state.cases.filter(b => ['released','singing'].includes(b.stage)).length;
    const title = state.ending === 'complete' ? 'Караул сдан' : 'Итоги караула';
    const summary = 'На службе: '+count+' из '+state.cases.length+' · '+state.clock;
    openPanel('debrief','exit',title,[summary,state.debrief].filter(Boolean).join('\n'),effect);
    option('restart','Новая смена','Старую можно сохранить в журнале до сброса.',requestReset);
    if (engine.save().length) {
      option('replay','Восстановить ход решений','Повтор приказов с новым маршрутом. Без записи.',startReplay);
    }
    option('journal','Журнал и проверки','',journal);
    dossiers();
  }
  function requestReset() {
    if (replay) return stopReplay();
    const savedAtPrompt = (() => {
      try { return store?.getItem(historyKey); } catch { return undefined; }
    })();
    const warning = !writable || savedAtPrompt !== lastRaw ?
      'Старая запись, включая изменения из другой вкладки, будет заменена.' :
      'Эта смена и её протокол будут заменены.';
    openPanel('reset','pause','Начать новую смену?',warning+' Это нельзя отменить.');
    option('cancel','Отменить','Текущая смена сохранится.',() => {
      if (state.ended) debrief();
      else closePanel();
    });
    option('reset','Начать заново','Вернуться к караулу в 21:00.',() => {
      let canWrite = false;
      try {
        if (store && store.getItem(historyKey) !== savedAtPrompt) {
          protect('Смена изменилась после вопроса.');
          return requestReset();
        }
        canWrite = Boolean(store);
      } catch { protect('Нет доступа к файлу.'); }
      writable = canWrite;
      lastRaw = savedAtPrompt ?? null;
      lastBody = '';
      engine = makeEngine();
      state = engine.view();
      shiftId++;
      play('reset');
      guardTile = null;
      world.reset();
      refresh();
      persist();
      closePanel();
      paint();
      toast(firstLine(),0);
    },{confirm:'reset',danger:'true'});
  }

  // Post-shift reenactment uses a fresh model. Replay the orders, not the
  // original footwork. No writes, no arbitrary routes, no live permissions.
  function startReplay() {
    if (!state.ended || replay || !engine.save().length) return;
    pauseAudio(true);
    replay = {source:engine, position:world.position(), history:engine.save(),
      index:0, to:'', next:elapsed+650, caption:'Повтор решений · Esc для выхода'};
    engine = makeEngine();
    state = engine.view();
    world.reset();
    closePanel();
    refresh();
    canvas.dataset.replay = 'true';
    paint();
  }
  function advanceReplay() {
    const r = replay;
    if (!r) return;
    if (r.to && elapsed > r.deadline) return stopReplay('Обход прерван: этот пост недоступен.');
    if (r.to || elapsed < r.next) return;
    if (r.index >= r.history.length) return stopReplay();
    const {id,action} = r.history[r.index];
    const p = station(id), op = p?.actions.find(a => a.id === action);
    if (!op) return stopReplay('Этот фрагмент нельзя восстановить.');
    const progress = 'Повтор '+(r.index+1)+'/'+r.history.length;
    if (nearId() !== id) {
      r.caption = progress+' · '+p.name+' · '+op.label;
      text('task',r.caption);
      r.to = id;
      r.deadline = elapsed + 13000;
      if (world.walkTo(id) === false) return stopReplay('К этому посту нет пути.');
      return;
    }
    const result = engine.act(id,action,{approve:Boolean(op.confirm)});
    if (!result.ok) return stopReplay(result.message);
    r.index++;
    r.next = elapsed + 2200;
    r.caption = progress+' · '+op.label;
    refresh();
    toast(state.clock+' · '+p.name,1900);
  }
  function stopReplay(effect = '') {
    if (!replay) return;
    const {source,position} = replay;
    world.stop();
    engine = source;
    state = engine.view();
    replay = null;
    guardTile = null;
    delete canvas.dataset.replay;
    world.restore(position);
    refresh();
    paint();
    debrief(effect);
  }

  const keyDirections = {
    ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',
    KeyW:'up',KeyA:'left',KeyS:'down',KeyD:'right',
    w:'up',a:'left',s:'down',d:'right',ц:'up',ф:'left',ы:'down',в:'right'
  };
  const direction = e => keyDirections[e.code] || keyDirections[e.key] ||
    keyDirections[e.key?.toLowerCase()];
  function hold(dir,source) {
    held = {dir,source,next:elapsed+224};
    step(...controls[dir]);
  }
  function keyDown(e) {
    if (!live() || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.key?.toLowerCase(), code = e.code;
    const escape = code === 'Escape' || key === 'escape';
    const enter = code === 'Enter' || key === 'enter' || code === 'Space' || key === ' ';
    if (talk.open) {
      if (escape || (enter && e.repeat)) {
        e.preventDefault();
        if (escape && !e.repeat) closePanel();
      }
      return;
    }
    if (e.target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
    if (escape) {
      e.preventDefault();
      if (!e.repeat) pause();
      return;
    }
    if (replay) return;
    const dir = direction(e);
    if (dir && own(controls,dir)) {
      e.preventDefault();
      if (!e.repeat) {
        canvas.focus({preventScroll:true});
        hold(dir,'keyboard');
      }
      return;
    }
    if (enter && e.target?.closest?.('button,a,summary')) return;
    const fn = code === 'KeyM' || key === 'm' || key === 'ь' ? routes :
      code === 'KeyJ' || key === 'j' || key === 'о' ? journal :
      code === 'KeyE' || key === 'e' || key === 'у' || enter ? use : null;
    if (fn) {
      e.preventDefault();
      if (!e.repeat) fn();
    }
  }
  listen(doc,'keydown',keyDown);
  listen(doc,'keyup',e => {
    if (held?.source === 'keyboard' && held.dir === direction(e)) held = null;
  });
  for (const button of doc.querySelectorAll('[data-step]')) {
    const dir = button.dataset.step;
    if (!own(controls,dir)) continue;
    let lastTouch = -Infinity;
    listen(button,'pointerdown',e => {
      if (e.isPrimary === false || e.button !== 0 || !manual()) return;
      lastTouch = e.timeStamp;
      button.setPointerCapture?.(e.pointerId);
      hold(dir,e.pointerId);
    });
    listen(button,'click',e => {
      // Pointer presses are handled above. Keep keyboard and AT clicks.
      if (e.detail && e.timeStamp - lastTouch < 1500) return;
      step(...controls[dir]);
    });
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    listen(doc,type,e => { if (held && held.source === e.pointerId) held = null; });
  }
  listen(win,'blur',() => { held = null; });
  listen(canvas,'click',e => {
    if (!manual() || e.detail > 1) return;
    held = null;
    canvas.focus({preventScroll:true});
    toast();
    if (world.tap(e.clientX,e.clientY) === false)
      toast('Коснитесь пола, вывески или персонажа.');
    syncTile();
    schedule();
  });
  listen(useButton,'click',use);
  listen(byId('pause'),'click',pause);
  listen(byId('routes'),'click',routes);
  listen(byId('journal'),'click',journal);
  listen(byId('reset'),'click',requestReset);
  listen(closeButton,'click',closePanel);
  listen(talk,'cancel',e => { e.preventDefault(); closePanel(); });
  listen(talk,'close',afterClose);
  listen(doc,'visibilitychange',() => {
    if (doc.hidden) {
      if (unsettled) persist();
      stopFrame();
    }
    else schedule();
  });
  listen(win,'pagehide',() => {
    if (unsettled) persist();
    hidden = true;
    stopFrame();
  });
  listen(win,'pageshow',() => { hidden = false; schedule(); });

  // Separate observation from the deterministic shift and its export.
  const ownerPath = () => isLiveDungeonLocation(win.location)
  let receipt = null, receiptPanel = null;
  const bridge = ownerPath() ? createTempleBridge(win, next => {
    receipt = next;
    if (receiptPanel?.generation === generation && talk.open) receiptPanel.render();
  }) : null;
  function observe(first = false) {
    if (!bridge || !ownerPath()) return;
    openPanel(first ? 'intro' : 'temple', 'archive', 'Дозор Храма',
      'Только наблюдение. Состояние узлов не доказывает ошибку исполнителя. ' +
      'Дела и приказы в тренировке не меняют работу Храма.');
    const statusLine = entry('Снимок Храма','…').lastElementChild;
    statusLine.setAttribute('role','status');
    const swarm = entry('Рой','…').lastElementChild;
    const result = entry('Формулы и звук','…').lastElementChild;
    const render = () => {
      const {mode, snapshotAt, cycles, events, nodes} = receipt;
      const label = key => ({live:'свежие данные', stale:'устарело', unknown:'нет данных'})[nodes[key]];
      const count = n => n === null ? 'нет данных' : n.toLocaleString('ru-RU');
      if (snapshotAt === null) {
        statusLine.textContent = 'Нет подтверждённого снимка. При наличии сети проверяем каждые 30 секунд.';
        swarm.textContent = result.textContent = 'Нет данных';
        return;
      }
      const stamp = new Date(snapshotAt).toLocaleString('ru-RU',{timeZone:'Europe/Minsk'});
      statusLine.textContent = (mode === 'snapshot' ? 'Обновлён' : 'Устарел') + ' · ' + stamp + ' · Минск';
      swarm.textContent = 'Циклы: ' + count(cycles) + ' · События: ' + count(events) +
        '\nУзел 1: ' + label('swarmMac') + ' · Узел 2: ' + label('swarmLinux');
      result.textContent = 'Расчёты: ' + label('compute') + ' · Отбор: ' + label('editor') +
        '\nAzure · смысл: ' + label('semantic') + '\nAzure · голос: ' + label('voice') +
        '\nЭто отметки об обновлении, не расходы Azure.';
    };
    receiptPanel = {generation,render};
    render();
    option('practice',first ? 'Начать тренировку' : 'Вернуться к тренировке',
      'Три учебных дела. Без команд серверу.', first ? intro : closePanel);
    option('temple-home','Вернуться в Храм','Открыть город',() => {
      if (ownerPath()) win.location.assign('/');
    });
  }
  function observationOption() {
    if (bridge && ownerPath()) option('observation','Дозор Храма','Снимок без управления',() => observe());
  }
  world = createShiftWorld(canvas,{
    state:() => ({...state,paused:!walking(),reduced:!!reduced?.matches}),
    near:atPost,interact:arrive
  });
  recover();
  refresh();
  paint();
  if (settings?.intro) { if (bridge) observe(true); else intro(); }
  else enterShift();
  schedule();

  return {
    view:() => engine.view(), position:() => world.position(),
    save:() => { persist(); return (replay?.source || engine).save(); },
    step, use, walkTo, pause, resume,
    destroy() {
      if (destroyed) return;
      if (unsettled) persist();
      destroyed = true;
      bridge?.stop();
      generation++;
      stopFrame();
      world.stop();
      play('destroy');
      for (const off of listeners.splice(0)) off();
      if (talk.open) talk.close();
    }
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' &&
    document.getElementById('walk')) startLivingShift(document,window,{intro:true});
