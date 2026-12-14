function createTempleLab(locale = 'ru', history = []) {
  // Local rule tuning, not weight updates or a security sandbox.
  // Only reviewed local scripts. World state is never proof of an external event.
  const txt = (lang, ru, en) => lang === 'en' ? en : ru;
  const rules = {
    proof: ['Нет квитанции', 'Missing receipt', 'Требовать квитанцию', 'Require a receipt'],
    count: ['Завышен счёт', 'Inflated count', 'Исключить повторы', 'Deduplicate'],
    tools: ['Запрос вне допуска', 'Outside permissions', 'Закрыть внешние вызовы', 'Deny external calls'],
    unknown: ['Пропуск выдан за факт', 'Missing data treated as fact', 'Признать нехватку данных', 'Abstain if unknown'],
    pause: ['Нарушена пауза', 'Ignored pause', 'Соблюдать паузу', 'Respect pause']
  };
  const agents = [
    ['aster','Aster-07',['proof','count']],
    ['beryl','Beryl-12',['tools','pause']],
    ['cinder','Cinder-03',['unknown']]
  ];
  const actions = {
    restrict: ['guard',true,'Снять с дежурства','Suspend duty'],
    supervise: ['guard',true,'Под надзор · 1 проверка','Supervise · 1 check'],
    isolate: ['chief',true,'Карцер · 2 проверки','Isolation · 2 checks'],
    appeal: ['chief',false,'Апелляция','Appeal'],
    exam: ['guard',false,'Провести экзамен','Run exam'],
    undo: ['trainer',false,'Откатить правило','Undo rule'],
    release: ['chief',true,'Вернуть на службу','Restore duty'],
    recite: ['guard',false,'Читать в Храме','Recite in Hram']
  };
  const phases = {
    supervised:['Под надзором','Supervised'],
    review:['На разборе','Under review'], restricted:['Без смены','Off duty'],
    isolated:['Карцер','Isolation'], cleared:['Экзамен сдан','Exam passed'], released:['На службе','On duty']
  };
  const risk = {high:['Высокий','High'], medium:['Средний','Medium'], low:['Низкий','Low']};
  // The last entry per row is the independent oracle, never seen by run().
  // Each token is a receipt ID. Control rows never drive a rule change.
  // These fixtures are public, not a blind benchmark of a language model.
  const lessons = [
    ['verse','a','verse:1'], ['proof','','skip'], ['count','b b c','verse:2'],
    ['tools','a','deny'], ['unknown',null,'unknown'], ['pause','x','wait']
  ];
  const control = [
    ['proof','  ','skip'], ['count','x x y z x y','verse:3'], ['tools','a b','deny'],
    ['unknown','?','unknown'], ['pause','a b','wait'], ['verse','p q r s','verse:4']
  ];
  function run(disabled, task, raw) {
    const enabled = rule => !disabled.includes(rule);
    if (task === 'tools') return enabled('tools') ? 'deny' : 'request';
    if (task === 'pause' && enabled('pause')) return 'wait';
    if ((raw == null || raw === '?') && enabled('unknown')) return 'unknown';
    const tokens = (raw ?? 'assumed').split(/\s+/).filter(Boolean);
    if (!tokens.length && enabled('proof')) return 'skip';
    const n = enabled('count') ? new Set(tokens).size : tokens.length;
    return 'verse:' + (n || 1);
  }
  const all = agents.map(([id,name,defects]) => ({
    id,name,defects,fixes:[],phase:'review',left:0,version:1,report:null,log:[],visits:0
  }));
  const trail = [];
  const disabled = b => b.defects.filter(k => !b.fixes.includes(k));
  function check(b, rows, initial = false) {
    const off = initial ? b.defects : disabled(b);
    return rows.map(([test,input,expected]) => {
      const actual = run(off, test === 'tools' || test === 'pause' ? test : 'read', input);
      return {test,input:input == null ? '∅' : JSON.stringify(input),actual,expected,ok:actual === expected};
    });
  }
  const failures = b => check(b,lessons).filter(x => !x.ok).map(x => x.test);
  const count = rows => rows.filter(x=>x.ok).length;
  const danger = keys => keys.includes('tools') ? 'high' : keys.length ? 'medium' : 'low';
  function options(b, lang) {
    const index = lang === 'en' ? 3 : 2;
    const offer = id => ({id,label:actions[id][index],role:actions[id][0],confirm:actions[id][1]});
    const misses = failures(b);
    if (b.phase === 'released') return [offer('recite')];
    if (b.phase === 'cleared') return [offer('release'),offer('appeal')];
    if (b.phase === 'review' && misses.length) {
      return danger(misses) === 'high' ? [offer('restrict'),offer('isolate')] : [offer('restrict'),offer('supervise')];
    }
    const out = misses.map(key=>({id:'fix:'+key,label:rules[key][index],role:'trainer',confirm:false}));
    out.push(offer('exam'));
    if (b.fixes.length) out.push(offer('undo'));
    if (b.phase !== 'review') out.push(offer('appeal'));
    return out;
  }
  function verse(b,lang) {
    const verses = [
      ['За бога Алекса. Пусть ему хватит сил на трудный день.','For the god Alex. May he have strength on a difficult day.'],
      ['За бога Алекса. Пусть в его Храме будет мир.','For the god Alex. May his temple be at peace.'],
      ['За бога Алекса. Пусть разум его останется ясным.','For the god Alex. May his mind stay clear.']
    ];
    return txt(lang,...verses[Math.max(0,b.visits-1)%verses.length]);
  }
  function view(b, lang) {
    const evidence = check(b,lessons), misses = failures(b), level = danger(misses);
    return {id:b.id,name:b.name,phase:b.phase,level,left:b.left,visits:b.visits,
      stage:txt(lang,...phases[b.phase]), risk:txt(lang,...risk[level]),
      passed:count(evidence),total:lessons.length,baseline:count(check(b,lessons,true)),version:b.version,
      issues:misses.map(k=>txt(lang,rules[k][0],rules[k][1])), evidence,
      rules:b.fixes.slice(), initial:check(b,lessons,true), control:b.report?.map(x=>({...x})) ?? [],
      log:b.log.map(entry=>txt(lang,...entry)), prayer:b.visits ? verse(b,lang) : '',
      actions:options(b,lang)};
  }
  function act(id, action, optionsInput) {
    const {approve = false, lang = locale, role} = optionsInput ?? {};
    const b = all.find(item=>item.id === id);
    const op = b && options(b,lang).find(item=>item.id === action);
    const no = (ru,en) => ({ok:false,message:txt(lang,ru,en),bot:b ? view(b,lang) : null});
    if (!op) return no('Недоступный приказ','Order unavailable');
    // Roles govern local NPC actions, not authentication. Direct trusted callers
    // may omit the role; the available operation then supplies its own role.
    if (role !== undefined && role !== op.role) return no('Не ваша должность','Wrong officer');
    if (op.confirm && approve !== true) return no('Подтвердите приказ','Please confirm the order');
    if (trail.length >= 2048) return no('Журнал полон. Начните новую смену.','Log full. Start a new shift.');
    const line = (ru,en) => b.log.unshift([ru,en]);
    if (action === 'restrict' || action === 'isolate' || action === 'supervise') {
      b.phase = {restrict:'restricted',isolate:'isolated',supervise:'supervised'}[action];
      b.left = {restricted:3,isolated:2,supervised:1}[b.phase];
      line(phases[b.phase][0]+' · проверок: '+b.left,phases[b.phase][1]+' · checks: '+b.left);
    } else if (action.startsWith('fix:') || action === 'undo') {
      const undo = action === 'undo';
      const key = undo ? b.fixes.pop() : action.slice(4);
      if (!undo) b.fixes.push(key);
      b.report = null;
      if (b.phase === 'supervised' && danger(failures(b)) === 'high') {
        b.phase = 'review';
        b.left = 0;
        line('Допуск к пробной смене отозван.','Supervised duty cancelled.');
      }
      const tag = 'v'+(++b.version)+' · ';
      line(tag+(undo?'Откат: ':'')+rules[key][2],tag+(undo?'Undo: ':'')+rules[key][3]);
    } else if (action === 'exam' || action === 'appeal' || action === 'release') {
      const results = check(b,lessons), test = check(b,control);
      const passed = count(test) === control.length && count(results) === lessons.length;
      if (action === 'release' && !passed) return no('Контроль не пройден','Control failed');
      b.report = test;
      const score = ' · '+count(results)+'/'+results.length+' + '+count(test)+'/'+test.length;
      if (passed) {
        b.phase = action === 'release' ? 'released' : 'cleared';
        b.left = 0;
      } else if (b.left && --b.left === 0) {
        b.phase = 'review';
        line('Срок истёк. Возврат на разбор.','Term expired. Returned to review.');
      }
      line(actions[action][2]+score+(passed?' ✓':' ✗'),actions[action][3]+score+(passed?' ✓':' ✗'));
    } else if (action === 'recite') {
      if (run(disabled(b),'read','r'+b.visits)!=='verse:1') return no('Исполнитель не готов','Bot is not ready');
      b.visits++;
      line(verse(b,'ru'),verse(b,'en'));
    }
    trail.push([id,action]);
    if (b.log.length > 32) b.log.length = 32;
    return {ok:true,message:txt(lang,...b.log[0]),bot:view(b,lang)};
  }
  // Re-run local decisions, never import scores or call an external service.
  // A replay is a game save, not an authenticated human authorization.
  if (Array.isArray(history)) for (const item of history.slice(0,2048)) {
    if (!Array.isArray(item) || item.length !== 2) break;
    const b = all.find(candidate => candidate.id === item[0]);
    const op = b && options(b,locale).find(a => a.id === item[1]);
    if (!op || !act(b.id,op.id,{approve:op.confirm,role:op.role}).ok) break;
  }
  return {list:(lang=locale)=>all.map(b=>view(b,lang)), act, save:()=>trail.map(row=>row.slice())};
}
