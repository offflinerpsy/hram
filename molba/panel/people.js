// Карточка жителя живого города. Один служитель: имя, роль, дело прямо сейчас
// и его последние настоящие записи. Источник — только публичное состояние храма
// и GET /api/participant. Чего в данных нет, показано как неизвестное или отсутствующее.
// Внешних глобалов нет: одна функция createPeople({getState, portrait, follow, showClan})
// возвращает {open(index), update(), close()}.
function createPeople(options) {
  'use strict';

  const opts = options || {};
  const hook = name => (typeof opts[name] === 'function' ? opts[name] : null);
  const getState = hook('getState');
  const portrait = hook('portrait');
  const follow = hook('follow');
  const showClan = hook('showClan');

  // Индекс жителя = номер ковена × 10 + место в списке ковена (вождь — место 0).
  const STEP = 10;
  const LIMIT = 6;                 // столько последних записей отдаёт храм
  const MAX_TEXT = 600;            // страховка от аномально длинной записи
  const FETCH_TIMEOUT = 12000;     // мс: после этого запрос снимается и предлагается повтор
  const REFRESH_AFTER = 60000;     // мс: тихая сверка записей не чаще, чем раз в минуту
  const RETRY_BASE = 2000;         // мс: первая пауза перед автоматическим повтором
  const RETRY_MAX = 60000;
  const SVG = 'http://www.w3.org/2000/svg';
  const MONTHS = ['янв.','фев.','мар.','апр.','мая','июн.','июл.','авг.','сент.','окт.','нояб.','дек.'];
  // Та же палитра, что у домов на карте (scene.js): стена, кровля, свет.
  const COVEN_COLORS = [
    ['#84474c','#d46c4b','#ffb268'], ['#215570','#3087a1','#6de3f2'], ['#80583e','#c18a52','#ffdd86'],
    ['#4d4482','#9373dd','#c4abff'], ['#35618b','#6999ac','#b4ecff'], ['#1a5653','#2c9782','#85ead7'],
    ['#373e74','#6064ba','#a7acff'], ['#866033','#c98c3a','#ffda7a'], ['#823654','#c04c6c','#ff92a1'],
    ['#502d6e','#8a4eb3','#d2a4ff']
  ];
  const STATE_LABEL = { work: 'В работе', prepare: 'Готовится', wait: 'Ждёт', unknown: 'Неизвестно' };
  const AIM = { wave: 'к волне обрядов', japa: 'к джапа-волне', resonance: 'к Великому Резонансу' };
  const KIND = { rite: 'Обряд', edict: 'Указ вождя', resonance: 'Великий Резонанс' };
  const SOURCE = { corpus: 'Текст из свода мольб', model: 'Текст написан моделью храма',
    archive: 'Из архива храма · полный текст хранится на Mac' };
  const MOLBA = ['windfall', 'money_surprise', 'business_offer', 'reserve', 'debt_relief'];
  const NOTICE = {
    off: 'Связь с храмом прервана. Показано последнее известное состояние.',
    none: 'Данные храма ещё не получены. Карточка наполнится при подключении.',
    gone: 'Этот служитель больше не в списке храма.'
  };
  const NOTES = {
    loading: 'Записи загружаются…',
    refresh: 'Сверяем записи с храмом…',
    empty: 'Записей пока нет. Сюда попадут обряды и указы этого служителя, как только они случатся.',
    lost: 'Записей пока нет. Храм не сохранил недавние записи этого служителя — здесь появятся новые.',
    warn: 'Не удалось обновить записи. Показаны полученные ранее.',
    error: 'Не удалось получить записи. Проверьте связь и повторите.',
    offline: 'Нет связи с храмом — записи недоступны.',
    nodata: 'Записи появятся после подключения к храму.'
  };
  const CROSS = ['M5 5l14 14M5 19 19 5'];
  const PREV = ['m15 5-7 7 7 7'];
  const NEXT = ['m9 5 7 7-7 7'];
  const PIN = ['M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Z', 'M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'];
  const COVEN = ['M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11Z', 'M3 20a6 6 0 0 1 12 0',
    'M16.5 10.6a2.6 2.6 0 1 0-1.3-4.9', 'M15.6 14.4A5 5 0 0 1 21 19'];
  const RETRY = ['M20 6v6h-6', 'M4 18v-6h6', 'M20 12a8 8 0 0 0-14.6-4.4', 'M4 12a8 8 0 0 0 14.6 4.4'];

  let dialog = null, ui = null;
  let current = null;          // {id, index, clanIndex, local, name}
  let marks = {};              // подписи уже нарисованных блоков
  let beats = [];              // строки «N минут назад» у записей
  let shown = null;            // какой массив записей сейчас в списке
  let pending = null;          // выполняющийся запрос {id, key, controller, timer}
  let lastFocus = null;        // куда вернуть фокус после закрытия
  let keepFocus = true;        // false, когда карточку закрывают ради «На карте» или «Весь ковен»
  let pushed = false;          // нажат «Повторить»
  const archive = new Map();   // id → {key, entries, ok, failed, at, retries, nextAt, stamp}

  // ---------- данные и время ----------

  function text(value) { return typeof value === 'string' ? value.trim() : ''; }
  function number(value) {
    return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8.64e15 ? value : null;   // пределы Date
  }
  function readState() {
    if (!getState) return null;
    try { const state = getState(); return state && typeof state === 'object' ? state : null; }
    catch (error) { return null; }
  }
  function clock(state) {
    const value = state ? number(state.now) : null;
    return value === null ? Date.now() : value;
  }
  function linkOf(state) {
    if (!state) return 'none';
    return state.connected === true ? 'on' : 'off';
  }
  function rosters(state) { return state && Array.isArray(state.clans) ? state.clans : []; }
  function mate(clan, local) {
    const one = clan && Array.isArray(clan.shamans) ? clan.shamans[local] : null;
    return one && typeof one === 'object' && typeof one.id === 'string' ? one : null;
  }
  function folk(clan) {
    let total = 0;
    for (let local = 0; local < STEP; local++) if (mate(clan, local)) total++;
    return total;
  }
  function locate(index, state) {
    if (!Number.isInteger(index) || index < 0) return null;
    const clanIndex = Math.floor(index / STEP), local = index % STEP;
    const clan = rosters(state)[clanIndex] || null;
    const person = mate(clan, local);
    return person ? { clan, clanIndex, local, index, person } : null;
  }
  function find(id, state) {
    const clans = rosters(state);
    for (let clanIndex = 0; clanIndex < clans.length; clanIndex++) {
      for (let local = 0; local < STEP; local++) {
        const person = mate(clans[clanIndex], local);
        if (person && person.id === id) return { clan: clans[clanIndex], clanIndex, local, index: clanIndex * STEP + local, person };
      }
    }
    return null;
  }
  function neighbour(state, clanIndex, local, delta) {
    for (let at = local + delta; at >= 0 && at < STEP; at += delta) {
      const found = locate(clanIndex * STEP + at, state);
      if (found) return found;
    }
    return null;
  }
  function isChief(person, clan) {
    if (typeof person.chief === 'boolean') return person.chief;
    const chief = text(clan && clan.chief);
    return !!chief && chief === text(person.name);
  }
  // Занятие прямо сейчас: работа из списка jobs важнее записи в ближайшей волне.
  function duty(state, person) {
    const city = state && state.city && typeof state.city === 'object' ? state.city : null;
    const jobs = city && Array.isArray(city.jobs) ? city.jobs : null;
    if (!jobs) return { status: 'unknown', rite: '', kind: '', since: null, at: null };
    const job = jobs.find(one => one && one.id === person.id) || null;
    if (job) return { status: 'work', rite: text(job.rite), kind: text(job.kind), since: number(job.since), at: null };
    const next = city.next && typeof city.next === 'object' ? city.next : null;
    if (next && Array.isArray(next.ids) && next.ids.includes(person.id))
      return { status: 'prepare', rite: '', kind: text(next.kind), since: null, at: number(next.at) };
    return { status: 'wait', rite: '', kind: '', since: null, at: null };
  }
  function historyKey(state, person) {
    const session = state ? number(state.session) : null;
    return (session === null ? '?' : session) + '|' + number(person.count) + '|' + number(person.lastRiteAt);
  }

  const pad = value => (value < 10 ? '0' : '') + value;
  function midnight(ms) { const date = new Date(ms); date.setHours(0, 0, 0, 0); return date.getTime(); }
  function clockAt(ms) { const date = new Date(ms); return pad(date.getHours()) + ':' + pad(date.getMinutes()); }
  // «14:20», «вчера, 14:20» или «12 дек., 14:20» по местному времени.
  function dayAt(ms, now) {
    const days = Math.round((midnight(now) - midnight(ms)) / 86400000);
    if (days <= 0) return clockAt(ms);
    const date = new Date(ms);
    return (days === 1 ? 'вчера' : date.getDate() + ' ' + MONTHS[date.getMonth()]) + ', ' + clockAt(ms);
  }
  function forms(n, one, few, many) {
    const tens = Math.abs(n) % 100, ones = tens % 10;
    if (tens > 10 && tens < 20) return many;
    if (ones === 1) return one;
    if (ones >= 2 && ones <= 4) return few;
    return many;
  }
  // «час назад», «2 часа»: единица пишется словом
  const span = (n, one, few, many) => (n === 1 ? one : n + ' ' + forms(n, one, few, many));
  function ago(ms, now) {
    const seconds = Math.floor((now - ms) / 1000);
    if (seconds < 10) return 'только что';
    if (seconds < 60) return span(seconds, 'секунду', 'секунды', 'секунд') + ' назад';
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return span(minutes, 'минуту', 'минуты', 'минут') + ' назад';
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return span(hours, 'час', 'часа', 'часов') + ' назад';
    const days = Math.floor(hours / 24);
    return days < 7 ? span(days, 'день', 'дня', 'дней') + ' назад' : dayAt(ms, now);
  }
  function lasted(ms, now) {
    const seconds = Math.max(0, Math.floor((now - ms) / 1000));
    if (seconds < 60) return 'уже ' + span(seconds, 'секунду', 'секунды', 'секунд');
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return 'уже ' + span(minutes, 'минуту', 'минуты', 'минут');
    const hours = Math.floor(minutes / 60);
    return hours < 48 ? 'уже ' + span(hours, 'час', 'часа', 'часов') : 'уже ' + span(Math.floor(hours / 24), 'день', 'дня', 'дней');
  }
  function until(ms, now) {
    const seconds = Math.ceil((ms - now) / 1000);
    if (seconds <= 0) return 'вот-вот';
    if (seconds < 60) return 'через ' + span(seconds, 'секунду', 'секунды', 'секунд');
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? 'через ' + span(minutes, 'минуту', 'минуты', 'минут') : 'в ' + clockAt(ms);
  }

  // ---------- DOM: только createElement и textContent, данные никогда не разбираются как HTML ----------

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = String(content);
    return node;
  }
  function setText(node, value) {
    const next = value == null ? '' : String(value);
    if (node.textContent !== next) node.textContent = next;
  }
  function clear(node) { if (node.firstChild) node.textContent = ''; }
  function icon(shapes) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const shape of shapes) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', shape);
      svg.appendChild(path);
    }
    return svg;
  }
  function button(className, shapes, content, hint) {
    const node = el('button', className);
    node.setAttribute('type', 'button');
    if (shapes) node.appendChild(icon(shapes));
    if (content != null) node.appendChild(el('span', 'person-label', content));
    if (hint) node.setAttribute('aria-label', hint);
    return node;
  }
  function inside(node, parent) {
    for (let at = node; at; at = at.parentElement) if (at === parent) return true;
    return false;
  }
  // Элемент внутри закрытого dialog не может принять фокус.
  function reachable(node) {
    for (let at = node; at; at = at.parentElement) if (at.tagName === 'DIALOG' && !at.open) return false;
    return true;
  }
  function mark(name, value) {
    if (marks[name] === value) return false;
    marks[name] = value;
    return true;
  }

  function build() {
    // Второй экземпляр на странице получает свои id для aria-labelledby.
    const n = createPeople.count = (createPeople.count | 0) + 1;
    const label = part => 'person-' + part + '-' + n;

    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 80;
    canvas.setAttribute('role', 'img');
    const dot = el('span', 'person-dot');
    dot.setAttribute('aria-hidden', 'true');
    const frame = el('span', 'person-portrait');
    frame.appendChild(canvas);
    frame.appendChild(dot);

    const role = el('p', 'person-eyebrow');
    const title = el('h2', 'person-title');
    title.id = label('title');
    title.setAttribute('tabindex', '-1');
    const heading = el('div', 'person-heading');
    heading.appendChild(role);
    heading.appendChild(title);
    const clanLine = el('p', 'person-clan');
    const closeButton = button('person-close', CROSS, null, 'Закрыть карточку');
    closeButton.title = 'Закрыть (Esc)';
    const head = el('header', 'person-head');
    head.appendChild(closeButton);
    head.appendChild(frame);
    head.appendChild(heading);
    head.appendChild(clanLine);

    const banner = el('p', 'person-banner');
    banner.setAttribute('role', 'status');
    banner.hidden = true;

    const nowLabel = el('span', 'person-eyebrow', 'Сейчас');
    nowLabel.id = label('now');
    const state = el('span', 'person-state');
    const nowHead = el('div', 'person-now-head');
    nowHead.appendChild(nowLabel);
    nowHead.appendChild(state);
    const nowTitle = el('p', 'person-now-title');
    const live = el('div', 'person-live');
    live.setAttribute('aria-live', 'polite');
    live.appendChild(nowHead);
    live.appendChild(nowTitle);
    const nowTime = el('p', 'person-now-time');
    const now = el('section', 'person-now');
    now.setAttribute('aria-labelledby', label('now'));
    now.appendChild(live);
    now.appendChild(nowTime);

    const totalLabel = el('dt');
    const totalValue = el('span', 'person-value');
    const totalData = el('dd');
    totalData.appendChild(totalValue);
    const totalBox = el('div', 'person-total');
    totalBox.appendChild(totalLabel);
    totalBox.appendChild(totalData);
    const lastLabel = el('dt');
    const lastValue = el('span', 'person-value');
    const lastAgo = el('span', 'person-sub');
    const lastData = el('dd');
    lastData.appendChild(lastValue);
    lastData.appendChild(lastAgo);
    const lastBox = el('div', 'person-total');
    lastBox.appendChild(lastLabel);
    lastBox.appendChild(lastData);
    const totals = el('dl', 'person-totals');
    totals.appendChild(totalBox);
    totals.appendChild(lastBox);

    const historyLabel = el('h3', '', 'Последние записи');
    historyLabel.id = label('history');
    const count = el('span', 'person-count');
    count.hidden = true;
    const retry = button('person-retry', RETRY, 'Повторить', 'Повторить загрузку записей');
    retry.hidden = true;
    const historyHead = el('div', 'person-history-head');
    historyHead.appendChild(historyLabel);
    historyHead.appendChild(count);
    historyHead.appendChild(retry);
    const note = el('p', 'person-note');
    note.setAttribute('role', 'status');
    note.hidden = true;
    const entries = el('ol', 'person-entries');
    entries.setAttribute('role', 'list');
    const fine = el('p', 'person-fine', 'Храм хранит по шесть последних записей каждого служителя.');
    fine.hidden = true;
    const history = el('section', 'person-history');
    history.setAttribute('aria-labelledby', label('history'));
    history.appendChild(historyHead);
    history.appendChild(note);
    history.appendChild(entries);
    history.appendChild(fine);

    const summary = el('p', 'person-summary person-sr');
    summary.id = label('summary');
    const body = el('div', 'person-body');
    body.appendChild(banner);
    body.appendChild(summary);
    body.appendChild(now);
    body.appendChild(totals);
    body.appendChild(history);

    const map = button('person-btn person-btn-gold', PIN, 'На карте', 'Показать жителя на карте');
    const coven = button('person-btn', COVEN, 'Весь ковен');
    const actions = el('div', 'person-actions');
    if (follow) actions.appendChild(map);
    if (showClan) actions.appendChild(coven);
    const prevLabel = el('span', 'person-label');
    const prev = button('person-step', PREV, null, null);
    prev.appendChild(prevLabel);
    const nextLabel = el('span', 'person-label');
    const next = button('person-step person-step-next', null, null, null);
    next.appendChild(nextLabel);
    next.appendChild(icon(NEXT));
    const nav = el('div', 'person-nav');
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', 'Соседние служители ковена');
    nav.appendChild(prev);
    nav.appendChild(next);
    nav.hidden = true;
    const foot = el('footer', 'person-foot');
    foot.appendChild(actions);
    foot.appendChild(nav);

    const card = el('dialog');
    card.id = 'person-dialog';
    card.setAttribute('aria-labelledby', title.id);
    card.setAttribute('aria-describedby', summary.id);
    card.appendChild(head);
    card.appendChild(body);
    card.appendChild(foot);

    let pressed = false;   // нажатие началось на затемнении, а не на карточке
    card.addEventListener('cancel', event => { event.preventDefault(); close(); });
    card.addEventListener('close', () => { if (!card.open) shutdown(); });
    card.addEventListener('pointerdown', event => { pressed = event.target === card; });
    card.addEventListener('click', event => {
      if (pressed && event.target === card) close();
      pressed = false;
    });
    card.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'ArrowRight') step(1);
    });
    closeButton.addEventListener('click', () => close());
    retry.addEventListener('click', () => retryNow());
    map.addEventListener('click', () => handoff(index => follow(index)));
    coven.addEventListener('click', () => handoff((index, clanIndex) => showClan(clanIndex)));
    prev.addEventListener('click', () => step(-1));
    next.addEventListener('click', () => step(1));

    dialog = card;
    ui = { canvas, role, title, clanLine, body, close: closeButton, banner, state, nowTitle, nowTime,
      totalLabel, totalValue, lastLabel, lastValue, lastAgo, count, retry, note, entries, fine,
      map, coven, prevLabel, nextLabel, prev, next, nav, summary };
  }

  // ---------- портрет ----------

  // Карточка задаёт холст 72×80 CSS px и начальный растр 72×80; колбэк может
  // поставить свой растр (например, 24×27 для крупных пикселей) и рисует сам.
  function draw(found, view) {
    const canvas = ui.canvas;
    try {
      if (!portrait) throw new Error('portrait hook missing');
      portrait(canvas, found.index, {
        status: view.status, rite: view.rite, kind: view.kind,
        chief: isChief(found.person, found.clan), clanIndex: found.clanIndex, clan: text(found.clan && found.clan.name)
      });
    } catch (error) {
      silhouette(found.clanIndex, isChief(found.person, found.clan));
    }
  }
  // Запасной силуэт в цветах ковена, если портрет не задан или не нарисовался.
  function silhouette(clanIndex, chief) {
    const g = ui.canvas.getContext('2d');
    if (!g) return;
    if (ui.canvas.width !== 36 || ui.canvas.height !== 40) { ui.canvas.width = 36; ui.canvas.height = 40; }
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 36, 40);
    const colors = COVEN_COLORS[clanIndex % COVEN_COLORS.length];
    const px = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
    px(9, 37, 18, 2, 'rgba(5,9,15,.55)');
    px(12, 36, 12, 1, 'rgba(5,9,15,.55)');
    for (let y = 21; y <= 36; y++) {
      const half = 7 + Math.round((y - 21) * .3);
      px(18 - half, y, half * 2, 1, colors[0]);
    }
    px(17, 23, 2, 13, colors[2]);
    px(10, 27, 16, 1, '#1b1e36');
    px(7, 22, 3, 8, colors[0]);
    px(26, 22, 3, 8, colors[0]);
    px(7, 30, 3, 2, '#e6b78c');
    px(26, 30, 3, 2, '#e6b78c');
    px(12, 9, 12, 12, colors[1]);
    px(14, 7, 8, 2, colors[1]);
    px(16, 5, 4, 2, colors[2]);
    px(14, 13, 8, 8, '#e6b78c');
    px(12, 13, 2, 8, colors[1]);
    px(22, 13, 2, 8, colors[1]);
    px(16, 16, 1, 2, '#1b1e36');
    px(19, 16, 1, 2, '#1b1e36');
    px(30, 10, 1, 27, '#896954');
    px(29, 8, 3, 2, colors[2]);
    px(30, 6, 1, 2, '#fff2a3');
    if (chief) { px(13, 11, 10, 1, '#ffda96'); px(17, 9, 2, 1, '#ffda96'); }
  }

  // ---------- отрисовка ----------

  function nowTitle(view) {
    if (view.status === 'work') return view.rite ? '«' + view.rite + '»' : KIND[view.kind] || 'Обряд храма';
    if (view.status === 'prepare') return 'Готовится ' + (AIM[view.kind] || 'к общему обряду');
    if (view.status === 'wait') return 'Ждёт своей очереди в обряде';
    return 'Нет сведений о занятии';
  }
  function nowTime(view, person, now, link) {
    if (view.status === 'work') {
      if (view.since === null) return 'время начала неизвестно';
      return 'с ' + dayAt(view.since, now) + ' · ' + lasted(view.since, now);
    }
    if (view.status === 'prepare') {
      if (view.at === null) return 'время начала уточняется';
      return 'начало в ' + dayAt(view.at, now) + ' · ' + until(view.at, now);
    }
    if (view.status === 'wait') {
      const last = number(person.lastRiteAt);
      if (!last) return person.count === 0 ? 'обрядов ещё не было' : 'время последнего обряда неизвестно';
      return 'последний обряд был ' + dayAt(last, now) + ' · ' + ago(last, now);
    }
    return link === 'off' ? 'Состояние храма неизвестно до восстановления связи.' : '';
  }
  function renderPerson(state, found) {
    const person = found.person, clan = found.clan, clanIndex = found.clanIndex;
    const now = clock(state), link = linkOf(state), chief = isChief(person, clan), view = duty(state, person);
    const house = text(clan && clan.name), size = folk(clan);

    if (mark('link', link)) {
      dialog.setAttribute('data-link', link);
      ui.banner.hidden = link === 'on';
      if (link !== 'on') setText(ui.banner, NOTICE[link]);
    }
    if (mark('name', person.id + '|' + text(person.name))) {
      current.name = text(person.name) || 'Без имени';
      setText(ui.title, current.name);
      ui.canvas.setAttribute('aria-label', 'Портрет: ' + current.name);
      ui.canvas.textContent = 'Портрет: ' + current.name;
    }
    if (mark('house', house + '|' + clanIndex)) {
      dialog.style.setProperty('--person-accent', COVEN_COLORS[clanIndex % COVEN_COLORS.length][2]);
      ui.coven.setAttribute('aria-label', house ? 'Открыть список служителей ковена «' + house + '»' : 'Открыть список служителей ковена');
    }
    if (mark('role', chief + '|' + house + '|' + size)) {
      setText(ui.role, chief ? 'Вождь ковена' : 'Шаман ковена');
      const caption = /^Ковен\s/i.test(house) ? house : house ? 'Ковен «' + house + '»' : 'Ковен';
      setText(ui.clanLine, caption + ' · ' + size + ' ' + forms(size, 'служитель', 'служителя', 'служителей'));
      setText(ui.totalLabel, chief ? 'Обрядов и указов' : 'Обрядов за всё время');
      setText(ui.lastLabel, chief ? 'Последний указ или обряд' : 'Последний обряд');
    }
    if (mark('state', view.status + '|' + view.rite + '|' + view.kind)) {
      dialog.setAttribute('data-state', view.status);
      setText(ui.state, STATE_LABEL[view.status]);
      setText(ui.nowTitle, nowTitle(view));
    }
    setText(ui.nowTime, nowTime(view, person, now, link));

    const total = number(person.count), last = number(person.lastRiteAt);
    setText(ui.totalValue, total === null ? '—' : String(total));
    setText(ui.lastValue, last ? dayAt(last, now) : '—');
    setText(ui.lastAgo, last ? ago(last, now) : total === 0 ? 'ещё не было' : 'время неизвестно');
    const digest = view.status + '|' + view.rite + '|' + view.kind + '|' + text(person.name) + '|' + total + '|' + chief;
    if (mark('digest', digest)) {
      setText(ui.summary, (chief ? 'Вождь' : 'Шаман') + ' ковена ' + (house ? '«' + house + '»' : '') + '. Сейчас: ' +
        STATE_LABEL[view.status] + '. ' + nowTitle(view) + '. ' + (chief ? 'Обрядов и указов' : 'Обрядов') + ': ' +
        (total === null ? 'неизвестно' : total) + '.');
    }

    const before = neighbour(state, clanIndex, found.local, -1), after = neighbour(state, clanIndex, found.local, 1);
    if (mark('seats', (before ? before.person.id : '') + '|' + (after ? after.person.id : '') + '|' + size)) {
      ui.nav.hidden = size < 2;
      fillStep(ui.prev, ui.prevLabel, before, 'Предыдущий служитель: ');
      fillStep(ui.next, ui.nextLabel, after, 'Следующий служитель: ');
    }
    syncHistory(state, person);
    draw(found, view);
  }
  function fillStep(target, label, found, lead) {
    target.disabled = !found;
    const name = found ? text(found.person.name) || 'Без имени' : '';
    setText(label, name);
    if (found) target.setAttribute('aria-label', lead + name);
    else target.removeAttribute('aria-label');
  }
  // Служитель исчез из списка храма: имя остаётся, всё остальное честно гаснет.
  function renderGone(state) {
    if (mark('gone', '1')) {
      dialog.setAttribute('data-link', linkOf(state));
      ui.banner.hidden = false;
      setText(ui.banner, NOTICE.gone);
      setText(ui.role, '');
      setText(ui.clanLine, '');
      dialog.setAttribute('data-state', 'unknown');
      setText(ui.state, STATE_LABEL.unknown);
      setText(ui.nowTitle, 'Нет сведений о занятии');
      setText(ui.nowTime, '');
      setText(ui.totalValue, '—');
      setText(ui.lastValue, '—');
      setText(ui.lastAgo, '');
      setText(ui.summary, '');
      ui.nav.hidden = true;
    }
    if (pending) { cancel(pending); pending = null; }
    clear(ui.entries);
    beats = [];
    shown = null;
    ui.note.hidden = true;
    ui.retry.hidden = true;
    ui.count.hidden = true;
    ui.fine.hidden = true;
  }

  function syncHistory(state, person) {
    const key = historyKey(state, person), link = linkOf(state), now = clock(state);
    // Связь пропала, сменился служитель или ключ — летящий ответ больше не нужен.
    if (pending && (link === 'off' || pending.id !== person.id || pending.key !== key)) { cancel(pending); pending = null; }
    const record = archive.get(person.id) || null;
    const live = record && record.key === key ? record : null;
    const forced = pushed;
    pushed = false;
    if (forced && live) live.nextAt = 0;
    if (!pending) {
      // Новые записи нужны: других ещё не было, сменился счёт, либо тихая сверка давно не была.
      const stale = !live || (live.failed ? now >= live.nextAt : now - live.at >= REFRESH_AFTER);
      if ((forced || link === 'on') && stale) pending = start(state, person, key);
    }
    paintHistory(live, link, person, now);
  }
  function paintHistory(live, link, person, now) {
    const mine = !!pending && pending.id === person.id;
    let mode = 'ok';
    if (mine) mode = live && live.ok ? 'refresh' : 'loading';
    else if (!live) mode = link === 'on' ? 'loading' : link === 'off' ? 'offline' : 'nodata';
    else if (live.failed) mode = live.ok ? 'warn' : link === 'off' ? 'offline' : 'error';
    else if (!live.entries.length) mode = number(person.count) > 0 ? 'lost' : 'empty';
    const list = live && live.ok ? live.entries : [];
    if (mark('history', mode + '|' + (live ? live.stamp : 0))) {
      const notes = NOTES[mode];
      ui.note.hidden = !notes;
      if (notes) setText(ui.note, notes);
      ui.note.setAttribute('data-kind', mode === 'loading' || mode === 'refresh' || mode === 'empty' || mode === 'lost' ? 'info' : 'warn');
      ui.retry.hidden = !(mode === 'error' || mode === 'warn' || mode === 'offline');
    }
    if (shown !== list) {
      shown = list;
      listEntries(list, now);
      ui.count.hidden = !list.length;
      setText(ui.count, list.length ? '· ' + list.length : '');
      ui.fine.hidden = !list.length;
    }
    for (const beat of beats) setText(beat.node, ago(beat.ts, now));
  }
  function listEntries(list, now) {
    clear(ui.entries);
    beats = [];
    for (const entry of list) {
      const item = el('li', 'person-entry');
      item.setAttribute('data-type', entry.type);
      const head = el('div', 'person-entry-head');
      const time = el('time', '', dayAt(entry.ts, now));
      time.setAttribute('datetime', new Date(entry.ts).toISOString());
      const beat = el('span', 'person-ago');
      head.appendChild(time);
      head.appendChild(beat);
      const kind = kindLabel(entry);
      if (kind) head.appendChild(el('span', 'person-kind', kind));
      item.appendChild(head);
      if (entry.rite) item.appendChild(el('h4', '', entry.rite));
      if (entry.text) item.appendChild(el('p', 'person-text', entry.text));
      const parts = [];
      if (SOURCE[entry.source]) parts.push(SOURCE[entry.source]);
      if (entry.order === 'd1') parts.push('Порядок волны рассчитан в Cloudflare');
      if (/[\u0400-\u04FF]/.test(entry.topic)) parts.push(entry.topic);
      if (parts.length) item.appendChild(el('p', 'person-meta', parts.join(' · ')));
      ui.entries.appendChild(item);
      beats.push({ node: beat, ts: entry.ts });
    }
  }
  function kindLabel(entry) {
    if (entry.type === 'rite') return MOLBA.indexOf(entry.topic) === -1 ? 'Обряд' : 'Мольба';
    return KIND[entry.type] || '';
  }

  // ---------- запрос записей ----------

  function readEntries(payload, id, state) {
    if (!payload || typeof payload !== 'object') return null;
    const session = number(payload.session), known = state ? number(state.session) : null;
    if (session !== null && known !== null && session < known) return null;   // ответ от прошлой сессии храма
    const person = payload.person;
    if (!person || typeof person !== 'object' || person.id !== id || !Array.isArray(person.recent)) return null;
    const entries = [];
    for (const item of person.recent) {
      if (!item || typeof item !== 'object') continue;
      const ts = number(item.ts), type = text(item.type), body = text(item.text);
      if (ts === null || !type || (!body && !(item.source === 'archive' && text(item.rite)))) continue;
      entries.push({ ts, type, rite: text(item.rite), source: text(item.source), topic: text(item.topic),
        order: item.order === 'd1' ? 'd1' : null,
        text: body.length > MAX_TEXT ? body.slice(0, MAX_TEXT - 1) + '…' : body });
    }
    entries.sort((a, b) => b.ts - a.ts);   // новые сверху
    return entries.slice(0, LIMIT);
  }
  function cancel(job) {
    clearTimeout(job.timer);
    try { job.controller.abort(); } catch (error) { /* уже завершён */ }
  }
  function start(state, person, key) {
    const controller = new AbortController();
    const job = { id: person.id, key, controller, timer: 0 };
    job.timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    fetch('/api/participant?id=' + encodeURIComponent(person.id), {
      signal: controller.signal, cache: 'no-store', headers: { accept: 'application/json' }
    })
      .then(response => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(payload => {
        if (pending !== job) return;                       // ответ устарел: закрыли, переключили или повторили
        const entries = readEntries(payload, person.id, state);
        if (!entries) throw new Error('Unexpected participant payload');
        const previous = archive.get(person.id);
        archive.set(person.id, { key, entries, ok: true, failed: false, at: clock(readState()), retries: 0, nextAt: 0,
          stamp: previous ? previous.stamp + 1 : 1 });
      })
      .catch(() => {
        if (pending !== job) return;
        const previous = archive.get(person.id);
        const kept = previous && previous.key === key && previous.ok ? previous : null;
        const retries = previous && previous.key === key ? previous.retries + 1 : 1;
        archive.set(person.id, {
          key, entries: kept ? previous.entries : [], ok: !!kept, failed: true, at: kept ? previous.at : 0, retries,
          nextAt: clock(readState()) + Math.min(RETRY_MAX, RETRY_BASE * Math.pow(2, retries - 1)),
          stamp: previous ? previous.stamp + 1 : 1
        });
      })
      .then(() => {
        clearTimeout(job.timer);
        if (pending === job) { pending = null; paint(); }
      });
    return job;
  }
  function retryNow() {
    if (!ui || !current || (pending && pending.id === current.id)) return;
    const record = archive.get(current.id);
    if (record) { record.nextAt = 0; record.retries = 0; }
    pushed = true;
    paint();
  }

  // ---------- открытие, закрытие, навигация ----------

  function paint() {
    if (!ui || !current || !dialog.open) return;
    const state = readState();
    const found = find(current.id, state);
    if (found) {
      current.index = found.index;
      current.clanIndex = found.clanIndex;
      current.local = found.local;
      renderPerson(state, found);
    } else renderGone(state);
    ensureFocus();
  }
  function focusTitle() {
    try { ui.title.focus({ preventScroll: true }); } catch (error) { ui.title.focus(); }
  }
  // Фокус остаётся внутри открытой карточки, даже если кнопка под ним исчезла.
  function ensureFocus() {
    const active = document.activeElement;
    if (active && active !== ui.title && inside(active, dialog) && !active.disabled) return;
    focusTitle();
  }
  function open(index) {
    const found = locate(Number(index), readState());
    if (!found) return false;
    if (!ui) build();
    const wasOpen = dialog.open;
    if (!current || current.id !== found.person.id) {
      current = { id: found.person.id, index: found.index, clanIndex: found.clanIndex, local: found.local, name: '' };
      marks = {};
      shown = null;
      ui.body.scrollTop = 0;
      dialog.scrollTop = 0;
    }
    if (!wasOpen) {
      lastFocus = document.activeElement;
      keepFocus = true;
      if (!dialog.parentNode) document.body.appendChild(dialog);
      try { dialog.showModal(); } catch (error) { return false; }
    }
    if (!dialog.open) return false;
    paint();
    if (!wasOpen) focusTitle();
    return true;
  }
  function shutdown() {
    if (pending) { cancel(pending); pending = null; }
    current = null;
    marks = {};
    shown = null;
    beats = [];
    pushed = false;
    const target = lastFocus, restore = keepFocus;
    lastFocus = null;
    keepFocus = true;
    if (!restore || !target || target === dialog || !target.isConnected || !reachable(target)) return;
    try { target.focus({ preventScroll: true }); } catch (error) { target.focus(); }
  }
  function close() {
    if (dialog && dialog.open) dialog.close();
    shutdown();
  }
  function step(delta) {
    if (!ui || !current) return;
    const found = neighbour(readState(), current.clanIndex, current.local, delta);
    if (found) open(found.index);
  }
  // «На карте» и «Весь ковен»: карточка закрыта до вызова, фокус не возвращаем.
  function handoff(action) {
    if (!ui || !current) return;
    const index = current.index, clanIndex = current.clanIndex;
    keepFocus = false;
    close();
    try { action(index, clanIndex); } catch (error) { /* карта и список ковена ведутся снаружи */ }
  }

  return { open: open, update: paint, close: close };
}
