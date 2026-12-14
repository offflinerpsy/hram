/* Night watch. The model is a pure, local simulation; neither a click nor a
 * recovered save can submit a command to an external runner. Movement uses
 * animation time. Only accepted decisions advance the story clock. */
function startLivingShift(doc, win) {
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
    archive:'Архив', quarantine:'Карцер', altar:'Алтарь', exit:'Выход'
  };
  const role = {
    guard:'Караул', chief:'Начальник смены', trainer:'Наставница',
    cell:'Показания', archive:'Записи', quarantine:'Режим изоляции',
    altar:'Служба', exit:'Сдача смены'
  };
  const historyKey = 'hram.warden.shift.v1';
  const makeEngine = (history = []) => createTempleShift('ru', history);
  let engine = makeEngine(), state = engine.view(), world;
  let overlay = '', generation = 0, destroyed = false, hidden = false;
  let frame = 0, stamp = null, elapsed = 0, lastDraw = -Infinity;
  let held = null, replay = null, toastUntil = 0, heard = false;
  const live = () => !destroyed && !doc.hidden && !hidden;
  const walking = () => live() && !talk.open;
  const manual = () => walking() && !replay;
  const station = id => own(state.stations, id) ? state.stations[id] : null;
  const nearId = () => world.position().id || world.position().near || '';
  const firstLine = () => {
    const opening = state.opening || 'В журнале пусто. А я слышал молитву.';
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

  // Silent until explicitly enabled. Footfalls and each depth of the bell are
  // synthesized here; there are no audio files or background network requests.
  let audio = null;
  function note(hz, duration, level, delay = 0) {
    if (!heard || !audio || !live() || audio.state !== 'running') return;
    try {
      const oscillator = audio.createOscillator(), gain = audio.createGain();
      const at = audio.currentTime + delay;
      oscillator.type = 'sine';
      oscillator.frequency.value = hz;
      gain.gain.setValueAtTime(.0001,at);
      gain.gain.exponentialRampToValueAtTime(level,at+.009);
      gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(at); oscillator.stop(at+duration+.01);
    } catch { mute(); }
  }
  function bell() {
    note(392,1.4,.043); note(588,1.16,.021,.022); note(795,1.25,.015,.055);
  }
  // Each robot that joins the service adds a distinct interval to the
  // cadence. This is a local musical cue, not speech or a remote audio job.
  function respond(previous) {
    const singers = state.cases.filter(b => b.stage === 'singing');
    if (singers.length > previous.cases.filter(b => b.stage === 'singing').length) {
      singers.forEach((b,i) => {
        const root = {aster:220,beryl:277.18,cinder:329.63}[b.id] || 220;
        note(root,1.6,.034,i*.12);
        note(root*2,.88,.011,i*.12+.02);
        note(root*1.5,1.34,.022,i*.12+.54);
      });
    } else if (Math.floor(state.minute/45) === Math.floor(previous.minute/45)) {
      note(392,.19,.026); note(494,.28,.022,.08);
    }
    if (Math.floor(state.minute/45) > Math.floor(previous.minute/45)) bell();
  }
  function mute() {
    heard = false;
    soundButton?.setAttribute('aria-pressed','false');
    if (soundButton) soundButton.title = 'Включить звук';
    const a = audio;
    audio = null;
    a?.close?.()?.catch?.(() => {});
  }
  async function toggleSound() {
    if (heard || audio) return mute();
    try {
      const a = new (win.AudioContext || win.webkitAudioContext)();
      audio = a;
      await a.resume();
      if (audio !== a || destroyed) return;
      heard = true;
      soundButton.setAttribute('aria-pressed','true');
      soundButton.title = 'Выключить звук';
      bell();
    } catch {
      mute();
      toast('Звук недоступен в этом браузере.');
    }
  }
  listen(soundButton, 'click', toggleSound);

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
        note((p.x+p.y)%2 ? 119 : 99,.074,.018);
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
    note(329,.15,.033);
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
    generation++;
    talk.dataset.face = face;
    talk.dataset.scene = face;
    talk.dataset.panel = kind;
    text('speaker', title);
    text('speech', speech);
    text('effect', effect);
    byId('effect').hidden = !effect;
    choices.replaceChildren();
    if (!talk.open) talk.showModal();
    talk.scrollTop = 0;
    choices.scrollTop = 0;
    closeButton.focus({preventScroll:true});
    byId('pause').setAttribute('aria-pressed', String(kind === 'pause'));
  }
  function afterClose() {
    if (talk.open || destroyed || !overlay) return;
    generation++;
    overlay = '';
    if (!world.position().moving) world.leave?.();
    held = null;
    talk.scrollTop = 0;
    byId('pause').setAttribute('aria-pressed','false');
    if (live()) canvas.focus({preventScroll:true});
    schedule();
  }
  function closePanel() {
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
  function pause() {
    if (!walking()) return;
    if (replay) return stopReplay();
    openPanel('pause','pause','Передышка',
      'Шаги и разговоры не отнимают времени. Часы идут только после приказа. ' +
      'В полночь караул сменится. Подойдите к человеку или нажмите на него на карте.\n\n' +
      'Уроки меняют веса маленьких местных классификаторов. Внешние боты и большие языковые модели не подключены.');
    option('resume','Продолжить обход','Esc',closePanel);
    option('routes','Посты и комнаты','M',routes);
    option('journal','Открыть журнал','J',journal);
    option('reset','Начать заново','Потребуется подтверждение.',requestReset);
  }
  function resume() {
    if (overlay === 'pause') closePanel();
  }
  function routes() {
    if (replay) return stopReplay();
    openPanel('routes','routes','Посты и комнаты',
      'Выберите, куда идти. По дороге можно свернуть. Приказ отдаётся только на месте.');
    const plan = ['chief','altar','cell','archive','guard','quarantine','trainer','exit'];
    const ids = new Set([...plan,...Object.keys(state.stations)]);
    for (const id of ids) {
      const p = station(id);
      if (!p) continue;
      const hint = [nearId() === id ? 'Вы здесь' : '', p.speaker !== p.name ? p.speaker : '',
        id === state.nextStation ? 'Следующая зацепка' : ''].filter(Boolean);
      const btn = option('walk',p.name || names[id],hint.join(' · ') || role[id],
        () => { closePanel(); walkTo(id); },{route:id});
      if (nearId() === id) btn.dataset.here = 'true';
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
    respond(before);
    const fresh = state.log.slice(0,Math.max(0,state.log.length-before.log.length));
    const extra = actionId === 'recite' ? [] :
      fresh.filter(line => line.text !== result.message).slice(0,2).reverse();
    const effect = [[state.clock,result.message].filter(Boolean).join(' · '),
      ...extra.map(line => line.text)].join('\n');
    if (state.ended) debrief(effect);
    else converse(id,effect);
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
      grade(b), b.prayer].filter(Boolean);
    openPanel('file',b.station || 'journal',b.name,info.join('\n'));
    option('back','Журнал смены','',journal);
    if (b.weights) option('weights','Как изменились правила','Веса до и после уроков.',() => weights(b));
    if (b.order && b.until) entry('Пересмотр в '+b.until, 'До пересмотра: '+b.left+' мин. Истечение срока не означает допуск в хор.');
    for (const clue of b.clues || []) entry('Свидетельство',clue);
    if (!b.evidence?.length) {
      entry('Дело ещё не изучено','Соберите показания и проверьте записи на месте.');
      return;
    }
    for (const [label,rows] of [['Контроль',b.control],['Проба',b.evidence]]) {
      for (const r of rows || []) {
        const verdict = r.ok ? 'Зачёт' : 'Ошибка';
        const baseline = label === 'Проба' && b.initial?.find(x => x.key === r.key);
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
      'пауза, чужая задача, пустой лист, дубль. Правило срабатывает, когда сумма по активным признакам выше нуля.';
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
    openPanel('journal','journal','Журнал смены',firstLine());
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
    const before = state;
    const result = engine.act(id,action,{approve:Boolean(op.confirm)});
    if (!result.ok) return stopReplay(result.message);
    r.index++;
    r.next = elapsed + 2200;
    r.caption = progress+' · '+op.label;
    refresh();
    respond(before);
    toast(state.clock+' · '+p.name,1900);
  }
  function stopReplay(effect = '') {
    if (!replay) return;
    const {source,position} = replay;
    world.stop();
    engine = source;
    state = engine.view();
    replay = null;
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

  world = createShiftWorld(canvas,{
    state:() => ({...state,paused:!walking(),reduced:!!reduced?.matches}),
    near:atPost,interact:arrive
  });
  recover();
  refresh();
  paint();
  if (state.ended) debrief();
  else if (!engine.save().length) toast(firstLine(),0);
  else toast('Продолжаем с '+state.clock+'. Журнал смены: J.');
  schedule();

  return {
    view:() => engine.view(), position:() => world.position(),
    save:() => { persist(); return (replay?.source || engine).save(); },
    step, use, walkTo, pause, resume,
    destroy() {
      if (destroyed) return;
      if (unsettled) persist();
      destroyed = true;
      generation++;
      stopFrame();
      world.stop();
      mute();
      for (const off of listeners.splice(0)) off();
      if (talk.open) talk.close();
    }
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' &&
    document.getElementById('walk')) startLivingShift();
