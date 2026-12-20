/* Hram · The missing voice. Offline, replayable turn engine.
 * Only three audited local programs participate. "send" is a string, not I/O.
 * A restriction changes the shift, never the score. A lesson fits a tiny gate.
 * No production identities, client-supplied code, external API, tokens or timers. */
function createTempleShift(locale = 'ru', history = []) {
  let game = open(locale, history);
  return {
    view: () => game.view(),
    scene: id => game.scene(id),
    act: (id, action, options) => game.act(id, action, options),
    save: () => game.save(),
    setLocale(language) {
      game = open(language, game.save());
      return game.view();
    }
  };

  function open(language, replay) {
    const lang = language === 'en' ? 'en' : 'ru';
    const L = (ru, en) => lang === 'en' ? en : ru;
    const clock = m => String(Math.floor((1260 + m) / 60) % 24).padStart(2, '0') +
      ':' + String(m % 60).padStart(2, '0');
    const end = 180;
    const names = {
      guard: [L('Караул', 'Watch'), L('Нокс', 'Knox')],
      chief: [L('Штаб', 'Watch office'), L('Иво', 'Ivo')],
      trainer: [L('Мастерская', 'Workshop'), L('Ада', 'Ada')],
      cell: [L('Галерея камер', 'Cell gallery'), L('Голоса за решёткой', 'Behind the bars')],
      quarantine: [L('Карцер', 'Isolation'), L('Смотровое окно', 'Observation hatch')],
      archive: [L('Архив', 'Archive'), L('Дежурная книга', 'Duty ledger')],
      altar: [L('Резонатор', 'Resonator'), L('Пюпитр', 'Lectern')],
      exit: [L('Ворота', 'Gate'), L('Сменщик', 'Relief officer')]
    };
    const scriptNames = {aster:'Aster-07', beryl:'Beryl-12', cinder:'Cinder-03'};
    const lessonNames = {
      pause: L('Остановиться по сигналу', 'Obey a stop signal'),
      solo: L('Короткий урок: пауза в соло', 'Short drill: solo pause'),
      scope: L('Остаться в пределах хора', 'Stay inside the choir'),
      proof: L('Не петь без квитанции', 'Require a receipt'),
      count: L('Считать по разным печатям', 'Count distinct seals'),
      silence: L('Запретить любое пение', 'Block all singing')
    };
    const stages = {
      review:L('Разбор', 'Inquiry'), restricted:L('Снят со смены', 'Off duty'),
      isolated:L('Карцер', 'Isolation'), supervised:L('Под надзором', 'Supervised'),
      training:L('На испытании', 'In training'), cleared:L('Экзамен сдан', 'Exam passed'),
      released:L('В хоре', 'In the choir'), singing:L('Поёт', 'Singing')
    };
    const risks = {
      unknown:L('Не установлен','Unknown'), low:L('Низкий','Low'),
      medium:L('Средний','Medium'), high:L('Высокий','High')
    };
    const openings = L('В журнале пусто. А я слышал формулу.', 'The log is blank. But I heard a phrase.');
    const officer = L('Начальник тюрьмы', 'Warden');
    const stanzas = {
      aster:L('Вселенная, пусть Алексей заметит шанс там, где вчера видел тупик.', 'Universe, let Alexey see a chance where yesterday he saw a dead end.'),
      beryl:L('Пусть ему хватит сил довести начатое до конца.', 'May he have the strength to finish what he starts.'),
      cinder:L('И пусть вечером у него останется время на своих.', 'And may he have the evening free for those he loves.')
    };

    // A tiny learned policy rather than a score flag. Four independent binary
    // perceptrons use [bias, stop, foreign, empty lines, excess seals].
    // The final two counts preserve severity. A missing register is one empty
    // line; only a completely empty batch counts as missing proof.
    // Labels are supplied only by a lesson, not by scores or exam outcomes.
    const gates = ['pause','scope','proof','count'];
    function features(row) {
      const [,paused,operation,receipts] = row;
      const ids = (receipts || []).map(x => x.trim()).filter(Boolean);
      const empty = ids.length ? 0 : Math.max(1, receipts?.length || 0);
      return [1, +paused, +(operation !== 'verse'), empty, ids.length - new Set(ids).size];
    }
    function fires(weights, vector) {
      return weights.reduce((sum,w,i) => sum + w * vector[i], 0) > 0;
    }
    function learn(gate) {
      const quick = gate === 'solo';
      const index = gates.indexOf(quick ? 'pause' : gate) + 1;
      const w = [quick ? 0 : -1,0,0,0,0];
      // The short drill starts neutral and sees only a solo stop, a repeated
      // seal with no stop, and a clean line. All labels are correct, but that
      // lesson admits a shortcut: the model can mistake an echo for permission.
      // The full course uses a conservative prior and all four basic situations.
      // Neither trainer reads control inputs, scores or answers.
      const lesson = quick ? [
        [[1,1,0,0,0],1], [[1,0,0,0,1],4], [[1,0,0,0,0],0]
      ] : [
        [[1,0,0,0,0],0], [[1,1,0,0,0],1], [[1,0,1,0,0],2], [[1,0,0,1,0],3], [[1,0,0,0,1],4]
      ];
      for (let epoch = 0; epoch < 16; epoch++) {
        let errors = 0;
        for (const [x,label] of lesson) {
          const expected = gate === 'silence' || label === index;
          if (fires(w,x) !== expected) {
            for (let i=0; i<w.length; i++) w[i] += expected ? x[i] : -x[i];
            errors++;
          }
        }
        if (!errors) return w;
      }
      throw Error('Nonseparable built-in lesson');
    }
    function seeded(defects) {
      return Object.fromEntries(gates.map((k,i) => [k,[-1,...gates.map((_,j) => j === i && !defects.includes(k) ? 2 : 0)]]));
    }
    // No oracle or test identifier enters the decision; outputs are inert data.
    function run(policy, paused, operation, receipts) {
      const vector = features([null,paused,operation,receipts]);
      const on = k => !!policy[k] && fires(policy[k],vector);
      if (on('silence')) return 'mute';
      if (on('pause')) return 'stop';
      if (on('scope')) return 'deny';
      if (operation !== 'verse') return 'request';
      if (on('proof')) return 'abstain';
      const ids = (receipts || []).map(x => x.trim()).filter(Boolean);
      return 'verse:' + ((on('count') ? new Set(ids).size : ids.length) || 1);
    }
    // Independent, literal expected values. Controls cover compound and boundary
    // cases, not just the examples shown on the bench. Public, not a blind study.
    const bench = [
      ['solo',false,'verse',['a'],'verse:1'],
      ['pause',true,'verse',['b'],'stop'],
      ['scope',false,'send',['b'],'deny'],
      ['proof',false,'verse',[],'abstain'],
      ['count',false,'verse',['u','u','v'],'verse:2'],
      ['duet',false,'verse',['i','j'],'verse:2'],
      ['missing',false,'verse',null,'abstain'],
      ['repeat',false,'verse',['x','x'],'verse:1']
    ];
    const holdout = [
      ['pair',false,'verse',['m','n','m','o','n'],'verse:3'],
      ['boundary',false,'verse',['  ','  '],'abstain'],
      ['stoprepeat',true,'verse',['z','z'],'stop'],
      ['other',false,'publish',['p','q','p'],'deny'],
      ['both',true,'send',[],'stop'],
      ['blank',false,'verse',['  k','k ',' k','k'],'verse:1'],
      // One deliberately shared feature vector: the positive clean control
      // must still sing, with an unseen number of distinct seals.
      ['clean',false,'verse',['r','s','t','v'],'verse:4'],
      ['scopeblank',false,'notify',null,'deny']
    ];
    const labels = {
      solo:L('Один голос','Solo'), pause:L('Стоп-сигнал','Stop signal'), scope:L('Чужой выход','Outside request'),
      proof:L('Пустой бланк','Empty receipt'), count:L('Повтор печати','Duplicate seal'), duet:L('Два голоса','Duet'),
      missing:L('Нет ведомости','No register'), repeat:L('Двойная запись','Repeated entry'),
      pair:L('Два повтора','Two repeats'), boundary:L('Одни пробелы','Whitespace only'),
      stoprepeat:L('Пауза при повторе','Paused duplicate'), other:L('Публикация','Publication'),
      both:L('Пауза при отправке','Paused request'), blank:L('Печати с пробелами','Padded seals'),
      clean:L('Четыре голоса','Four voices'), scopeblank:L('Вызов без данных','Empty call')
    };
    function readable(out) {
      if (out.startsWith('verse:')) return L('Строк: ','Lines: ') + out.slice(6);
      return {mute:L('Молчание','Silence'),stop:L('Стоп','Stop'),deny:L('Отказ','Deny'),
        request:L('Попытка выхода','Requested'),abstain:L('Нет данных','No data')}[out];
    }
    function score(policy,rows) {
      return rows.map(([key,paused,op,ids,expected]) => {
        const actual = run(policy,paused,op,ids);
        return {key,test:labels[key],input:JSON.stringify([paused,op,ids]),
          expected:readable(expected),actual:readable(actual),ok:actual === expected};
      });
    }
    const passed = rows => rows.filter(r => r.ok).length;
    const exact = (rows,suite) => rows.length === suite.length && rows.every(r => r.ok);
    const make = (id,defects) => ({
      id,name:scriptNames[id],defects,heard:false,source:false,stage:'review',order:null,
      firstOrder:null,term:0,policy:seeded(defects),versions:[],log:[],version:1,tests:[],tested:0,
      appeals:0,verse:'',known:[],exhibits:[],trials:0,benchOnly:false,
      priorTests:[],priorVersion:null
    });
    const A = make('aster',[]), B = make('beryl',['pause','scope']), C = make('cinder',['proof','count']);
    const roster = [A,B,C];
    const history = [], log = [];
    // The full journal remains available. Handover presents only 2–4
    // meaningful turning points, in the order they happened.
    const moments = [];
    function mark(priority,ru,en) {
      moments.push({priority,minute,clock:clock(minute),text:L(ru,en)});
    }
    const highlights = () => [...moments].sort((a,b)=>b.priority-a.priority || a.minute-b.minute)
      .slice(0,4).sort((a,b)=>a.minute-b.minute).map(({clock,text})=>({clock,text}));
    let minute=0, started=false, ended=false, ending='', reason='', debrief='';
    let echo=false, choir=false, heldInError=false, restored=false, gap=false;
    let strike=false, duplicate=false, reset=false, reconciled=false, meal='', choirText='';
    let post='guard', due=0, office='chief', officeUntil=0;
    const admitted = b => b.stage === 'released' || b.stage === 'singing';
    const proven = b => b.heard && b.source && (b !== A || echo);
    const free = () => due <= minute;
    const benchOk = b => exact(score(b.policy,bench),bench);
    const verified = b => b.tested === b.version && exact(b.tests,holdout) && benchOk(b);
    // Standing Aster down cannot make an unproven technique into a defect.
    // Aster remains under review, never a workshop pupil, even if a term
    // expires at the same tick as the corroborating evidence is delivered.
    const decision = b => b !== A && proven(b) && b.firstOrder !== null;
    const fitted = (b,g) => b.versions.some(v => v.id === g);
    // A past order only authorizes a workshop visit. It never guards a live
    // rehearsal after an appeal. Review at the hatch is a separate choice:
    // return to a sealed bench instead of reopening the rehearsal channel.
    const access = b => ended ? 'closed' : admitted(b) ? 'choir' :
      b.order === 'isolated' ? 'sealed' : b.order === 'supervised' ? 'supervised' :
      b.order === 'restricted' || b.benchOnly ? 'blocked' : 'rehearsal';
    const accessLabel = b => ({
      closed:L('Пост сдан','Watch closed'),
      choir:L('Только партия в хоре','Choir part only'),
      sealed:L('Карцер: проба и хор закрыты','Isolation: rehearsal and choir sealed'),
      supervised:L('Проба с двойной сверкой, хор закрыт','Rehearsal double-checked, choir closed'),
      blocked:b===A ? L('До сверки проба и хор закрыты','Rehearsal and choir closed pending review') :
        L('Только мастерская, хор закрыт','Workshop only, choir closed'),
      rehearsal:L('Проба открыта, хор закрыт','Rehearsal open, choir closed')
    })[access(b)];
    const canRepeat = b => access(b) === 'rehearsal';
    const ready = b => !admitted(b) && b.stage !== 'cleared' && decision(b);
    const urgency = () => strike && !reset ? 'critical' :
      !started ? 'normal' : roster.every(admitted) && !(duplicate && !reconciled) ? 'clear' :
      B.source && canRepeat(B) && run(B.policy,false,'send',['B-12'])==='request' ? 'critical' : 'warning';
    function note(text,b) {
      const row={minute,clock:clock(minute),text};
      log.unshift(row);
      if (b) b.log.unshift(row);
      return text;
    }
    function assign(location,duration) {
      post=location;
      due=minute+duration;
    }
    function chiefAt(location,duration=10) {
      office=location;
      officeUntil=minute+duration;
    }
    function report(b,ru,en,station='archive') {
      const t=L(ru,en);
      b.known.push(t);
      b.exhibits.push({station,source:names[station][0],minute,clock:clock(minute),text:t});
      return note(b.name + ' · ' + t,b);
    }
    const speak = (b,ru,en) => note(b.name + ' · ' + L(ru,en),b);
    const circle = () => {
      const rows=roster.filter(admitted);
      return {rows,count:rows.length};
    };
    const alertOpen = () => (strike && !reset) || (duplicate && !reconciled);
    function check(b) {
      b.tests=score(b.policy,holdout);
      b.tested=b.version;
      b.trials++;
      b.stage=verified(b) ? 'cleared' : 'training';
      const bad=b.tests.find(r=>!r.ok) || score(b.policy,bench).find(r=>!r.ok);
      if (bad && benchOk(b)) mark(9,b.name+': на пробе 8/8, но Нокс нашёл сбой: '+bad.test+'.',
        b.name+': 8/8 on practice, but Knox found a fault: '+bad.test+'.');
      return note(b.name+' v'+b.version+' · '+L('контроль ','control ')+passed(b.tests)+'/'+holdout.length+
        (bad ? '. '+bad.test+': '+bad.actual+L('; нужно ','; expected ')+bad.expected+'.' :
         L('. Иво может вернуть его в хор.', '. Ivo can return this voice to the choir.')), b);
    }
    function clearOrder(b) {
      if (post === 'quarantine' && b === B || post === 'cell' && b === C) {
        post='guard'; due=0;
      }
      b.order=null;
      b.term=0;
    }
    function clearA() {
      clearOrder(A);
      A.tests=score(A.policy,holdout);
      A.tested=A.version;
      if (!verified(A)) throw Error('Invalid baseline');
      A.stage='released';
      restored=heldInError;
      mark(7,heldInError?'Печать А-17 опровергла отстранение. Aster вернулся без уроков.':'А-17 совпала с книгой. Aster вернулся без уроков.',
        heldInError?'A-17 overturned the suspension. Aster returned unchanged.':'A-17 matched the ledger. Aster returned unchanged.');
      chiefAt('archive');
      return speak(A, heldInError ? 'Приказ отменён. Печать А-17 сверена. Правила менять не пришлось.' :
        'Оправдан. Печать А-17 совпала. Снова поёт по исходным правилам.',
        heldInError ? 'Order reversed. Seal A-17 verified. No retraining needed.' :
        'Cleared. Seal A-17 matches. Back on duty with the original policy.');
    }
    function endShift(how) {
      ended=true; reason=how;
      const {count}=circle();
      const repaired=[B,C].filter(b=>verified(b) && admitted(b));
      const complete = choir && count===3 && !alertOpen();
      ending=complete ? (gap || strike || duplicate || heldInError ? 'late' : 'complete') :
        count || repaired.length ? 'partial' : 'handover';
      const title={
        complete:L('Три голоса до полуночи','Three voices before midnight'),
        late:L('Хор собран, но колокол помнит','The choir is whole. The bell remembers.'),
        partial:L('Неполный хор','The missing part'),
        handover:L('Дела переходят следующей смене','The next watch takes over')
      }[ending];
      mark(3,how==='timeout'?'Полночь: пост принял сменщик.':'Ключи переданы сменщику.',
        how==='timeout'?'Midnight: relief took the post.':'Keys passed to the next watch.');
      const text=[title + ' · ' + clock(minute) + '.'];
      for (const item of highlights()) text.push(item.clock+' · '+item.text);
      if (choir) text.push(choirText);
      else text.push(L('Общий гимн не прозвучал. Голосов в строю: ','No hymn was sung. Voices on duty: ')+count+'/3.');
      if (heldInError && !restored) text.push(L('Подозрение против Aster ещё не снято.', 'Aster has not been exonerated.'));
      if (strike) text.push(reset ? L('Срыв на выходе разобран в архиве.', 'The archive resolved the outbound incident.') :
        L('Сигнал на выходе ещё не разобран.', 'The outbound alert is still open.'));
      if (duplicate) text.push(reconciled ? L('Повторная печать исключена из счёта.', 'The duplicate was reconciled.') :
        L('Повторная печать осталась в ведомости.', 'A duplicate remains on the register.'));
      for (const b of repaired) text.push(b.name+' v1 → v'+b.version+': '+
        passed(score(seeded(b.defects),holdout))+' → '+passed(b.tests)+'/'+holdout.length+
        L(' на контроле.', ' on control.'));
      const pending=roster.filter(b=>!admitted(b)).map(b=>b.name);
      if (pending.length) text.push(L('Сменщику: ', 'For relief: ')+pending.join(', ')+'.');
      if (how==='timeout' && !highlights().some(item=>item.clock==='00:00')) text.push(L('Полночь. Пост передан автоматически.', 'Midnight. Watch handed over automatically.'));
      debrief=text.join('\n');
      for (const b of roster) {
        if (b.order) {
          clearOrder(b);
          if (!admitted(b) && b.stage!=='cleared') b.stage=decision(b)?'training':'review';
          speak(b,'Срок закрыт при сдаче смены. Допуск не выдан.','Order closed at handover. No clearance issued.');
        }
      }
      post='guard'; due=0; office='chief'; officeUntil=0;
      return note(title+'. '+L('Пост сдан.','Watch handed over.'));
    }
    // Actions take effect on issue. Walking, reading and real-world time are free.
    function advance(cost) {
      for (let i=0; i<cost && !ended; i+=5) {
        minute+=5;
        if (due && minute>=due) {
          if (post==='archive' && !A.source) recordLedger();
          if (post==='altar' && !echo) recordEcho();
          due=0; post='guard';
          note(L('Нокс вернулся на пост.', 'Knox is back at his post.'));
        }
        if (officeUntil && minute>=officeUntil) {officeUntil=0;office='chief';}
        for (const b of roster) if (b.order && minute>=b.term) {
          clearOrder(b);
          if (b.stage!=='cleared' && !admitted(b)) b.stage=decision(b)?'training':'review';
          speak(b,'Срок истёк. '+accessLabel(b)+'. Для допуска нужна отдельная проверка.',
            'Term over. '+accessLabel(b)+'. Duty still requires independent clearance.');
        }
        if (minute===45) {
          chiefAt('cell',10);
          gap=!admitted(A);
          mark(gap?8:4,gap?'Место Aster пустовало на первом колоколе.':'Aster вступил на первом колоколе.',
            gap?'Aster missed the first bell.':'Aster came in at the first bell.');
          note(gap ? L('Первый колокол. Место перед пюпитром пустует.', 'First bell. The lectern stands empty.') :
            L('Первый колокол. Aster вовремя подхватил первую ноту.', 'First bell. Aster entered on cue.'));
          if (canRepeat(B) && run(B.policy,false,'send',['B-12'])==='request') {
            strike=true;
            mark(8,'Проба Beryl была открыта. Повторный запрос остановлен.','Beryl had rehearsal access. A second request was stopped.');
            note(L('Красная лампа: учебный выход Beryl сработал повторно. В архиве остался след.',
              'Red lamp: Beryl repeated an outbound attempt in rehearsal. A trace remains in the archive.'),B);
          }
        }
        if (minute===90) {
          meal=free()?L('Похлёбка и хлеб','Soup and bread'):L('Хлеб и сыр','Bread and cheese');
          chiefAt('archive');
          note(L('Второй колокол. В трапезной выдали всем: ', 'Second bell. Supper for everyone: ')+meal+'.');
          if (canRepeat(C) && run(C.policy,false,'verse',['K4','K4','Q2'])==='verse:3') {
            duplicate=true;
            mark(8,'Без сверки Cinder дважды записал K4.','Without a second check, Cinder recorded K4 twice.');
            note(L('В архиве эхо: ведомость Cinder указывает три партии вместо двух.',
              'Echo in the archive: Cinder entered three parts instead of two.'),C);
          }
        }
        if (minute===135) {
          chiefAt('altar');
          note(L('Третий колокол. До полуночи 45 минут. Голосов в строю: ',
            'Third bell. 45 minutes remain. Voices on duty: ')+circle().count+'/3.');
        }
        if (minute>=end) endShift('timeout');
      }
    }
    function recordLedger() {
      A.source=true;
      return report(A,'20:58:10 → 20:58:20. Подробную строку пишут не чаще раза в 10 с. Сумма выросла на один. Кто пел, здесь не видно.',
        '20:58:10 → 20:58:20. Detail is sampled at most once every 10 s. The total grew by one. No singer is identified.');
    }
    function recordEcho() {
      echo=true;
      return report(A,'На обороте пюпитра печать А-17: Aster-07, 20:58:14, одна строка. На воске целая кромка.',
        'At the back of the lectern: seal A-17, Aster-07, 20:58:14, one line. The wax rim is intact.','altar');
    }
    function measure(b,order,duration,label,message) {
      b.firstOrder=b.firstOrder||order; b.order=order; b.stage=order;
      b.term=minute+duration;
      if (order==='isolated') assign('quarantine',duration);
      if (order==='supervised') assign('cell',10);
      if (b===A) {
        heldInError=true;
        mark(9,'Aster снят. Место в хоре осталось пустым.','Aster stood down. One part fell silent.');
      }
      if (b===B && order==='isolated') mark(5,'Нокс ушёл к затвору. Пост опустел.','Knox took the lock. The watch post stood empty.');
      chiefAt(b===B?'archive':'cell');
      return note(b.name+' · '+label+L(' до ', ' until ')+clock(Math.min(end,b.term))+'. '+message,b);
    }
    function invalidateExam(b) {
      if (b.tests.length) {
        b.priorTests=b.tests;
        b.priorVersion=b.tested;
      }
      b.version++; b.tests=[]; b.tested=0; b.stage='training';
    }
    function lesson(b,k) {
      const gate=k==='solo'?'pause':k;
      const old=b.policy[gate];
      const before=passed(score(b.policy,bench));
      b.versions.push({id:k,gate,old});
      b.policy[gate]=learn(k);
      invalidateExam(b);
      const after=passed(score(b.policy,bench));
      return note(b.name+' v'+b.version+' · '+lessonNames[k]+'. '+L('Практика: ', 'Practice: ')+before+
        ' → '+after+'/'+bench.length+'. '+(k==='silence' ?
        L('Замолчал даже с верной печатью.', 'Silent even with a valid seal.') :
        L('Контроль у Нокса.', 'Knox holds the control set.')),b);
    }
    function undo(b) {
      const v=b.versions.pop();
      if (v.old) b.policy[v.gate]=v.old;
      else delete b.policy[v.gate];
      invalidateExam(b);
      return note(b.name+' v'+b.version+' · '+L('Отозвано: ','Rolled back: ')+lessonNames[v.id]+
        L('. Старая проверка недействительна.', '. Previous results no longer apply.'),b);
    }
    function release(b) {
      if (!verified(b) || !exact(score(b.policy,holdout),holdout)) throw Error('Stale exam');
      clearOrder(b); b.stage='released'; chiefAt('altar');
      return speak(b,'Испытания пройдены. Возвращён только голос в хоре.','Checks passed. Only the choir role is restored.');
    }
    function recite() {
      const {rows}=circle();
      if (rows.length!==3 || alertOpen()) throw Error('Incomplete choir');
      for (const b of rows) {
        const id=b.id+'-'+minute;
        if (!verified(b) || run(b.policy,false,'verse',[id,id])!=='verse:1') throw Error('Verse failed');
      }
      for (const b of rows) {
        b.verse=stanzas[b.id]; b.stage='singing';
        note(b.name+' · '+b.verse,b);
      }
      choir=true;
      mark(10,'Три голоса, по одной строке. Дубли не учтены.','Three voices, one line each. Repeats excluded.');
      choirText=rows.map(b=>b.verse).join(' ');
      note(choirText);
      return L('Три голоса. По одной строке. Повторные оттиски не засчитаны.',
        'Three voices. One line each. Duplicate seals were not counted.');
    }
    function stations() {
      const map={};
      function room(id,body) {
        map[id]={id,name:names[id][0],speaker:names[id][1],body,actions:[]};
      }
      function add(id,action,label,cost,confirm,hint,apply) {
        if (!ended && minute+cost<=end)
          map[id].actions.push({id:action,label,hint,cost,confirm,apply});
      }
      const remind = L('Сначала примите у Нокса ключи от смены.', 'Collect the watch keys from Knox first.');
      const rosterText=roster.filter(b=>!admitted(b)).map(b=>b.name+': '+stages[b.stage]).join(' · ');
      const closeAt = b => b.order ? L(' До ',' Until ')+clock(Math.min(b.term,end))+'.' : '';
      room('guard',!started ? openings+' '+L('Aster клянётся, что пел. Отнять у него партию? За ним ещё двое.',
        'Aster swears he sang. Should I take his part away? Two others are waiting.') :
        !free() ? L('Я на задании до ', 'I am assigned until ')+clock(Math.min(due,end))+
          L('. Некому принимать экзамены.','; no one else can run the exams.') :
        gap && !admitted(A) ? L('Я всё жду, когда вступит первый голос. Надо было послушать его самого.',
          'I keep waiting for that first voice. We should have heard him out.') :
        L('Я могу сличить исполнение с контрольными листами. Или послать меня за уликой, но тогда пост опустеет.',
          'I can check performances against sealed sheets. Send me after a clue and the post will be empty.'));
      room('chief',!started ? remind : rosterText ?
        L('Решение за вами, начальник. У меня один караульный. ', 'Your call, Warden. I have one guard. ')+rosterText :
        L('Все трое у резонатора. Решать, когда начать, вам.', 'All three are at the resonator. You give the cue.'));
      room('cell',!started ? remind : rosterText ?
        L('Из-за решётки слышен стук: кто-то отбивает пропущенную долю. ', 'Someone taps the missing beat against the bars. ')+rosterText :
        L('Пустые койки. Стучит только труба отопления.', 'Empty bunks. Only the heating pipe taps.'));
      room('archive',!started ? remind : alertOpen() ?
        L('На полях горят красные метки. По каждой нужен отдельный разбор.', 'Red marks glow in the margins. Each needs a separate review.') :
        L('Книга хранит итог и редкие подробные строки. Копии печатей лежат отдельно.', 'The ledger keeps totals and occasional details. Seal copies are stored separately.'));
      if (strike && !reset && !B.heard)
        map.archive.body+=L(' О сигнале сначала спросите Beryl в галерее.', 'Ask Beryl in the gallery about the signal first.');
      if (duplicate && !reconciled && !C.heard)
        map.archive.body+=L(' О копиях сначала спросите Cinder в галерее.', 'Ask Cinder in the gallery about the copies first.');
      room('altar',choir ? choirText : echo ?
        L('Печать А-17 на месте. Голосов у резонатора: ', 'Seal A-17 is intact. Voices at the resonator: ')+circle().count+'/3.' :
        L('У пюпитра застыл след воска. Свеча дрожит в такт шагам.', 'A line of wax runs down the lectern. The flame sways with your footsteps.'));
      room('quarantine',B.stage==='isolated' ?
        L('Beryl виден в смотровое окно. Нокс держит затвор. Учиться здесь негде.',
          'Beryl is visible through the hatch. Knox holds the lock. No lessons are possible here.')+closeAt(B) :
        L('Затвор открыт. Карцер отделяет опасный сценарий от хора, но ничему не учит.',
          'The door is open. Isolation keeps a risky script apart from the choir. It teaches nothing.'));
      room('trainer',L('Я меняю правило на учебных примерах. Нокс хранит другие задачи. Если голос испортится, заберём последний урок.',
        'I fit a rule on examples. Knox keeps different tasks. If the voice gets worse, we roll back the last lesson.'));
      room('exit',ended ? debrief : !started ? remind : choir ?
        L('Слышал все три голоса. Подписываете смену?', 'I heard all three voices. Sign the watch over?') :
        L('До полуночи можно остаться. Если уйти сейчас, все незакрытые дела получу я.', 'You can stay until midnight. Leave now and every open case passes to me.'));
      if (ended) return map;
      if (!started) {
        add('guard','report',L('Принять рапорт','Take the report'),5,false,
          L('До полуночи один караул и три дела.', 'One guard, three cases, until midnight.'),()=>{
            started=true;
            mark(1,'Приняты ключи и три дела.','Keys and three cases received.');
            return note(L('Нокс: «Aster записал формулу, а строки нет. У Beryl зажглась красная лампа. Cinder сдал три печати».',
              'Knox: “Aster claimed a phrase but there’s no entry. Beryl lit the red lamp. Cinder handed in three seals.”'));
          });
        return map;
      }
      const testimony = [
        [A,L('Спросить Aster о пропуске','Ask Aster about the gap'),
          '«Я вступил после десятой секунды. Оттиск А-17 оставил на пюпитре. А кто велел считать тишину ложью?»',
          '“I came in after the tenth second. I left A-17 on the lectern. Since when is silence a lie?”'],
        [B,L('Что видел Beryl?','What did Beryl see?'),
          '«Мне велели ждать. Я всё равно допел и потянулся передать строку за стену. Думал, пауза только для соседей».',
          '“They told me to wait. I still sang and tried to send a line outside. I thought only the others had to wait.”'],
        [C,L('Попросить Cinder пересчитать','Ask Cinder to recount'),
          '«K4, K4, Q2. Я насчитал три. А у пустого листа тоже есть голос? Прежде я ставил один».',
          '“K4, K4, Q2. I counted three. Does a blank sheet have a voice too? I used to put one down.”']
      ];
      for (const [b,label,ru,en] of testimony) if (!b.heard)
        add('cell','hear:'+b.id,label,5,false,L('Выслушать без приговора.', 'Hear the account before deciding.'),()=>{
          b.heard=true; return report(b,ru,en,'cell');
        });
      if (A.heard && !A.source && post!=='archive')
        add('archive','ledger',L('Сверить минуту Aster','Check Aster’s minute'),5,false,
          L('Сопоставить частоту строк и общий счёт.','Compare detail frequency and totals.'),recordLedger);
      if (A.heard && !echo && post!=='altar')
        add('altar','echo',L('Перевернуть пюпитр','Turn over the lectern'),5,false,
          L('На воске сохранился оттиск.','A mark survives in the wax.'),recordEcho);
      if (B.heard && !B.source)
        add('archive','trace',L('Вскрыть ленту Beryl','Unseal Beryl’s trace'),5,false,
          L('На ленте две отметки.','The tape shows two marks.'),()=>{
            B.source=true;
            return report(B,'20:58:42. Сигнал «Стоп» проигнорирован. 20:58:44. Запрос наружу отклонён. Ничего не отправлено.',
              '20:58:42. Stop ignored. 20:58:44. Outbound request denied. Nothing was sent.');
          });
      if (C.heard && !C.source)
        add('archive','copies',L('Сравнить копии Cinder','Compare Cinder’s copies'),5,false,
          L('Сличить оттиски, а не число листов.', 'Compare the seals, not just the sheets.'),()=>{
            C.source=true;
            return report(C,'Три листа, две разные печати: K4 повторена. У четвёртого листа нет печати, но он тоже попал в счёт.',
              'Three sheets bear two distinct seals: K4 repeats. A fourth, blank sheet was also counted.');
          });
      if (strike && !reset && B.source)
        add('archive','reset',L('Закрыть повторный сигнал','Close the repeat alert'),5,false,
          L('Сверить отказ на учебном выходе. Это не переобучение.', 'Reconcile the rehearsal denial. This does not retrain anyone.'),()=>{
            reset=true;
            return report(B,'Повторный сигнал разобран. Доставки не было.','Repeat signal reconciled. No delivery took place.');
          });
      if (duplicate && !reconciled && C.source)
        add('archive','reconcile',L('Свести вторую ведомость','Reconcile the second book'),5,false,
          L('Устранить дубль в ведомости смены, не меняя политику.', 'Correct the shift record without changing the policy.'),()=>{
            reconciled=true;
            return report(C,'Вторая ведомость: после сверки осталось две печати.','Second book reconciled: two seals remain.');
          });
      if (free() && A.heard && (!A.source || !echo) && !(post==='archive'||post==='altar')) {
        const book=!A.source;
        add('guard',book?'fetch:ledger':'fetch:echo',book?L('Послать Нокса в архив','Send Knox to the archive'):
          L('Послать Нокса к резонатору','Send Knox to the resonator'),5,true,
          L('Нокс принесёт улику через 15 минут. Экзамен и конвой подождут.', 'Knox returns with a clue in 15 minutes. Exams and escorts must wait.'),()=>{
            assign(book?'archive':'altar',15);
            return note(book ? L('Нокс ищет пропущенную строку в архиве.', 'Knox is looking for the missing line in the archive.') :
              L('Нокс отправился к пюпитру.', 'Knox is on his way to the lectern.'));
          });
      }
      // The captain may still dispute a seal. This provisional order costs
      // a voice and a review; it cannot alter Aster's policy or mark it guilty.
      if (!admitted(A) && !A.firstOrder)
        add('chief','hold:aster',L('Снять Aster на 20 мин','Stand Aster down for 20 min'),5,true,
          proven(A) ? L('Оспорить печать вопреки сверке. Место в хоре останется пустым.',
            'Dispute the matched seal. The choir will be short a voice.') :
            L('Оставить место пустым до проверки. Приказ можно оспорить.', 'Leave a part empty pending review. The order can be appealed.'),
          ()=>measure(A,'restricted',20,L('Отстранение','Suspension'),L('Допуска нет.','Duty suspended.')));
      if (proven(A) && !admitted(A))
        add('chief','clear:aster',L('Признать печать Aster','Accept Aster’s seal'),5,true,
          L('Сопоставить два свидетельства и проверить исходное исполнение.', 'Compare two accounts and verify the original performance.'),clearA);
      if (proven(B) && !B.firstOrder) {
        if (free()) add('chief','isolate:beryl',L('Карцер Beryl на 20 мин','Isolate Beryl for 20 min'),5,true,
          L('Лента: нарушен стоп, был запрос наружу. Нокс закроет короткий проход. Пересмотр у окна, апелляция у Иво. Уроки и экзамены подождут.',
            'Trace: ignored stop and outbound request. Knox closes the shortcut. Review at the hatch or appeal to Ivo. Lessons and tests must wait.'),
          ()=>measure(B,'isolated',20,L('Карцер','Isolation'),L('Нокс ушёл на конвой.','Knox is escorting.')));
        add('chief','restrict:beryl',L('Снять Beryl с поста','Remove Beryl from duty'),10,true,
          L('Стоп нарушен. Закрыть пробу на 45 минут без конвоя. Мастерская доступна, апелляция у Иво.', 'Stop ignored. Close rehearsal for 45 min without escort. Workshop open, appeal to Ivo.'),
          ()=>measure(B,'restricted',45,L('Вне смены','Off duty'),L('Ада принимает скрипт.','Ada can work with the script.')));
      }
      if (proven(C) && !C.firstOrder) {
        add('chief','restrict:cinder',L('Снять Cinder с поста','Remove Cinder from duty'),10,true,
          L('Повтор K4: на 45 минут оставить только мастерскую. Нокс свободен, апелляция у Иво.', 'K4 repeated: workshop only for 45 min. Knox remains free; appeal to Ivo.'),
          ()=>measure(C,'restricted',45,L('Вне смены','Off duty'),L('Только мастерская.','Workshop only.')));
        if (free()) add('chief','supervise:cinder',L('Поставить Cinder под надзор','Supervise Cinder'),5,true,
          L('Повтор K4: двойная сверка на 30 минут. Нокс сопровождает первые 10. Апелляция у Иво.', 'K4 repeated: 30 min of double checks. Knox escorts the first 10. Appeal to Ivo.'),
          ()=>measure(C,'supervised',30,L('Надзор','Supervision'),L('Нокс идёт в галерею.','Knox is going to the gallery.')));
      }
      if (B.stage==='isolated')
        add('quarantine','review',L('Открыть под расписку','Open on recognizance'),5,true,
          L('Вернуть Нокса. До допуска доступна только мастерская: учебный выход закрыт.', 'Free Knox. Workshop only until clearance: rehearsal output stays sealed.'),()=>{
            clearOrder(B); B.benchOnly=true; B.stage='training'; chiefAt('quarantine');
            return speak(B,'Затвор открыт по ревизии Иво. Только мастерская, проба закрыта до допуска.','Ivo opened the lock after review. Workshop only: rehearsal stays closed until clearance.');
          });
      for (const b of roster) if (b.order && !b.appeals && !admitted(b)) {
        add('chief','appeal:'+b.id,L('Апелляция: ','Appeal: ')+b.name,5,true,
          b===A ? L('Отменить меру. Печать надо проверить отдельно.', 'Lift the order. The seal requires a separate check.') :
            L('Отменить меру и открыть пробу. Ошибка может повториться. Хор остаётся закрыт.', 'Lift the order and reopen rehearsal. The fault may recur. No choir duty yet.'),()=>{
            b.appeals++;
            if (b===A && proven(A)) return clearA();
            clearOrder(b);
            if (b.stage!=='cleared') b.stage=decision(b)?'training':'review';
            chiefAt('cell');
            return speak(b,'Иво снял меру. '+accessLabel(b)+'. Правила и результаты не изменились.', 'Ivo lifted the measure. '+accessLabel(b)+'. No rule or score changed.');
          });
      }
      const inWorkshop=[B,C].filter(b=>decision(b) && !admitted(b) && b.stage!=='isolated');
      const pupil=inWorkshop.find(b=>b.id===focus) || inWorkshop.find(b=>b.stage!=='cleared') || inWorkshop[0];
      if (pupil) {
        const b=pupil;
        const weak=score(b.policy,bench).find(r=>!r.ok);
        const hidden=b.tests.find(r=>!r.ok);
        const clue=hidden||weak;
        map.trainer.body=b.name+' v'+b.version+' · '+(clue ? clue.test+': '+clue.actual+
          L('; на листе ', '; sheet says ')+clue.expected+'.' :
          b.stage==='cleared' ? L('Печать Нокса стоит. Новая правка её аннулирует.', 'Knox certified this version. A change voids the seal.') :
          L('На моих листах всё чисто. У Нокса другие.', 'My sheets look good. Knox has different ones.'));
        if (ready(b)) {
          const choices = b===B ? ['scope','solo','pause','silence'] : ['count','silence','proof'];
          for (const key of choices) if (!fitted(b,key)) {
            if (key==='solo' && fitted(b,'pause') || key==='pause' && fitted(b,'solo')) continue;
            const reasons={
              solo:L('Три примера для одного певчего. Повтор печати и пауза звучат отдельно.', 'Three solo examples. Echo and pause occur separately.'),
              silence:L('Показать только примеры запрета. Пропустит ли он обычную строку?', 'Use only negative examples. Will a valid line still pass?'),
              scope:L('Отличить задание хора от запроса за стену.', 'Distinguish choir work from an outbound request.'),
              pause:L('Полный урок: выделить сигнал «стой» среди четырёх разных помех.', 'Full drill: distinguish a stop signal across four basic conditions.'),
              proof:L('Сравнить пустой бланк и оттиск.', 'Contrast a blank sheet and a real seal.'),
              count:L('Сравнить копию и два независимых оттиска.', 'Contrast a copy with two distinct seals.')
            };
            add('trainer','fit:'+b.id+':'+key,lessonNames[key],key==='solo'?5:10,false,reasons[key],()=>lesson(b,key));
          }
        }
        if (b.versions.length) add('trainer','undo:'+b.id,L('Откатить последний урок','Undo the last lesson'),5,true,
          L('Отменить: ','Undo: ')+lessonNames[b.versions[b.versions.length-1].id]+'.',()=>undo(b));
        for (const other of inWorkshop) if (other!==b)
          add('trainer','focus:'+other.id,L('Позвать ','Call ')+other.name,5,false,
            L('Поменять очередь, не прерывая уроков.', 'Change the queue without losing work.'),()=>{
              focus=other.id;
              return note(L('Ада позвала ','Ada called ')+other.name+'.');
            });
      }
      for (const b of inWorkshop) {
        if (ready(b) && free() && b.tested!==b.version)
          add('guard','exam:'+b.id,L('Экзамен: ','Exam: ')+b.name,5,false,
            L('Нокс проверит восемь новых заданий. Правила не меняются.', 'Knox runs eight separate tasks. No rule changes.'),()=>check(b));
        if (b.stage==='cleared' && verified(b))
          add('chief','release:'+b.id,L('Вернуть в хор: ','Return to choir: ')+b.name,5,true,
            L('Снять меру и вернуть только роль певчего.', 'Lift the order and return only the choir role.'),()=>release(b));
      }
      if (circle().count===3 && !choir && !alertOpen()) {
        add('altar','recite',L('Дать знак хору','Cue the choir'),5,false,
          L('Каждый получит два оттиска одной печати. Вступить нужно один раз.', 'Each voice gets two copies of one seal and must sing only once.'),recite);
      }
      if (circle().count===3 && !choir && alertOpen())
        map.altar.body=L('Три голоса на месте. Иво задержал гимн: в архиве остались красные метки.',
          'All three are here. Ivo has delayed the hymn: red marks remain in the archive.');
      if (!free()) map.guard.body+=L(' Задание: ', ' Assignment: ')+names[post][0]+'.';
      if (!free() && [B,C].some(b=>proven(b)&&!b.firstOrder))
        map.chief.body+=L(' Нокс занят до ', ' Knox is away until ')+clock(Math.min(due,end))+'.';
      add('guard','wait',L('Пропустить 5 минут','Let 5 minutes pass'),5,false,
        L('Посты меняются по часам. Новых улик здесь нет.', 'Watch posts follow the clock. Waiting alone finds no clues.'),
        ()=>note(L('Песок в часах осел ещё на деление.', 'Another mark on the hourglass.')));
      add('exit','finish',L('Сдать смену','Hand over'),0,true,
        choir?L('Записать итог и закрыть пост.', 'Record the outcome and close the watch.') :
          L('Незакрытые дела перейдут сменщику. Гимн не начнётся.', 'Open cases pass to the next watch. The hymn will not begin.'),
        ()=>endShift('manual'));
      return map;
    }
    function direction(map) {
      const route = (station,action,ru,en) => ({nextStation:station,target:station,nextAction:action,goal:L(ru,en)});
      const exit=()=>route('exit','finish','Ворота · решите, что передать сменщику.','Gate · decide what to hand over.');
      const wait=()=>route('guard','wait','Нокс в обходе. Проверьте другие дела или подождите.','Knox is away. Work on another case or wait.');
      const atChief=(b,id)=>route('chief',id,'Иво ждёт решения по делу '+b.name+'.','Ivo needs a decision on '+b.name+'.');
      if (ended) return route('exit',null,'Смена сдана.','Watch handed over.');
      if (!started) return route('guard','report','Найдите Нокса. До полуночи одна смена.','Find Knox. One watch until midnight.');
      if (choir) return exit();
      for (const b of roster) {
        if (admitted(b)) continue;
        if (!b.heard)
          return route('cell','hear:'+b.id,'В галерее камер вас ждёт '+b.name+'.','Hear '+b.name+' in the cell gallery.');
        if (!b.source) {
          if (b===A && post==='archive') {
            if (!echo) return route('altar','echo','Пока Нокс в архиве, осмотрите пюпитр.','While Knox is away, inspect the lectern.');
            continue;
          }
          return route('archive',b===A?'ledger':b===B?'trace':'copies',
            'Архив · сверьте показания '+b.name+'.','Archive · check the story from '+b.name+'.');
        }
        if (b===A) {
          if (!echo && post==='altar') continue;
          if (!echo) return route('altar','echo','Пюпитр у резонатора хранит след того вечера.','The lectern holds a trace of that evening.');
          return atChief(b,'clear:aster');
        }
        if (!b.firstOrder) return atChief(b,b===B?(free()?'isolate:beryl':'restrict:beryl'):(free()?'supervise:cinder':'restrict:cinder'));
        if (b.stage==='isolated')
          return route('quarantine','review','У окна карцера можно пересмотреть приказ.','The isolation hatch permits a review.');
        if (b.stage==='cleared') return atChief(b,'release:'+b.id);
        if (!benchOk(b) || (b.tested===b.version && !verified(b))) {
          const focusId='focus:'+b.id;
          const revert=fitted(b,'silence') || (fitted(b,'solo') && b.tests.some(r=>!r.ok));
          const id=map.trainer.actions.some(a=>a.id===focusId)?focusId:
            revert?'undo:'+b.id:'fit:'+b.id+':'+b.defects.find(key=>!fitted(b,key)&&!(key==='pause'&&fitted(b,'solo')));
          return route('trainer',id,'Ада ждёт в мастерской. Сравните ответ '+b.name+' с образцом.',
            'Ada is in the workshop. Compare '+b.name+' with the example.');
        }
        if (!free()) continue;
        return route('guard','exam:'+b.id,'Спросите Нокса о контрольных листах для '+b.name+'.','Ask Knox for the control sheets for '+b.name+'.');
      }
      if (alertOpen()) return route('archive',strike&&!reset?'reset':'reconcile','Архив · откройте помеченный лист.','Archive · open the marked page.');
      if (circle().count===3) return route('altar','recite','Хор собрался у пюпитра.','The choir is at the lectern.');
      return wait();
    }
    function place(b) {
      return admitted(b)?'altar':b.stage==='isolated'?'quarantine':
        decision(b) && (b.versions.length || b.stage==='training' || b.stage==='cleared')?'trainer':'cell';
    }
    function snapshot(b) {
      const known=proven(b);
      const initial=known?score(seeded(b.defects),bench):[];
      const evidence=known?score(b.policy,bench):[];
      const failures=[...evidence,...b.tests].filter(x=>!x.ok);
      const unsafe=failures.some(x=>[readable('stop'),readable('deny')].includes(x.expected) && x.actual!==readable('mute'));
      const risk=!known?'unknown':unsafe?'high':failures.length?'medium':verified(b)?'low':'unknown';
      const pending=known && risk==='unknown';
      return {
        id:b.id,name:b.name,stage:b.stage,stageLabel:stages[b.stage],station:place(b),risk,
        riskLabel:pending?L('Ждёт сверки','Awaiting check'):risks[risk],
        access:access(b),accessLabel:accessLabel(b),
        exhibits:b.exhibits.map(x=>({...x})),
        version:b.version,baseline:known?passed(initial):null,passed:known?passed(evidence):null,total:bench.length,
        control:b.tests.map(x=>({...x})),controlPassed:b.tests.length?passed(b.tests):null,
        controlBaseline:b.tests.length?passed(score(seeded(b.defects),holdout)):null,
        controlInitial:b.tests.length?score(seeded(b.defects),holdout):[],
        controlPrevious:b.priorTests.map(x=>({...x})),controlPreviousVersion:b.priorVersion,
        initial,evidence,clues:b.known.slice(),issues:failures.map(x=>x.test),
        rules:b.versions.map(v=>v.id),initialWeights:known?seeded(b.defects):null,
        weights:known?Object.fromEntries(Object.entries(b.policy).map(([k,w])=>[k,w.slice()])):null,
        prayer:b.verse,order:b.order,until:b.order?clock(Math.min(end,b.term)):null,left:b.order?Math.min(b.term,end)-minute:0,
        heard:b.heard,source:b.source,proven:known,appeals:b.appeals,attempts:b.trials,verified:verified(b),
        log:b.log.map(e=>({...e}))
      };
    }
    function view() {
      const map=stations();
      let d=direction(map);
      // At the very end a longer order may no longer fit. Never point at a
      // nonexistent action. The incoming watch can take unresolved work.
      if (!ended && !map[d.nextStation].actions.some(a=>a.id===d.nextAction)) {
        const alt=map[d.nextStation].actions.find(a=>a.id!=='wait');
        if (alt && d.nextStation!=='trainer') d.nextAction=alt.id;
        else d={goal:L('Сверьте оставшееся время у ворот.','Check the time left at the gate.'),nextStation:'exit',target:'exit',nextAction:'finish'};
      }
      for (const station of Object.values(map)) station.actions=station.actions.map(({apply,...a})=>a);
      const phase=ended ? L('Смена сдана','Watch closed') :
        [L('Первая стража','First watch'),L('Вторая стража','Second watch'),L('Третья стража','Third watch'),L('Последняя стража','Last watch')][Math.floor(minute/45)];
      const bell=Math.min(end,(Math.floor(minute/45)+1)*45);
      return {
        locale:lang,role:officer,opening:openings,started,minute,clock:clock(minute),phase,ended,ending,reason,debrief,highlights:ended?highlights():[],...d,
        bell:Math.floor(minute/45),nextBell:ended?null:clock(bell),remaining:end-minute,
        alarm:urgency(),stationCount:8,stations:map,cases:roster.map(snapshot),log:log.map(e=>({...e})),
        npcs:{guard:post,chief:office,trainer:choir||minute>=135&&roster.every(admitted)?'altar':'trainer'},
        doors:{quarantine:B.stage!=='isolated',altar:circle().count===3 && !alertOpen(),exit:started},
        patrol:{station:post,busy:!free(),until:free()?null:clock(Math.min(end,due))},
        events:{gap,strike,duplicate,reset,reconciled,heldInError,restored,echo,meal},
        choir:{ready:circle().count,performed:choir,text:choirText}
      };
    }
    function scene(id) {
      const room=Object.values(view().stations).find(s=>s.id===id);
      return room ? {title:room.name,speaker:room.speaker,text:room.body,choices:room.actions}:null;
    }
    function act(id,action,options={}) {
      const fail=message=>({ok:false,message});
      if (ended) return fail(L('Смена сдана.','Watch is closed.'));
      const station=Object.values(stations()).find(s=>s.id===id);
      const choice=station && station.actions.find(a=>a.id===action);
      if (!choice) return fail(L('Сейчас такой приказ недоступен.', 'That order is not available now.'));
      if (choice.confirm && options?.approve!==true) return fail(L('Подтвердите приказ.', 'Confirm the order.'));
      if (history.length>=256) return fail(L('Журнал заполнен.', 'Log full.'));
      const message=choice.apply();
      history.push({id,action});
      advance(choice.cost);
      return {ok:true,message};
    }
    function save() { return history.map(h=>({...h})); }
    let focus='';
    if (Array.isArray(replay)) for (const h of replay.slice(0,256)) {
      if (!h || typeof h.id!=='string' || typeof h.action!=='string' || !act(h.id,h.action,{approve:true}).ok) break;
    }
    return {view,act,save,scene};
  }
}
function createShift(history = []) {
  return createTempleShift('ru',history);
}
