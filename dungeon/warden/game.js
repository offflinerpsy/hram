/* The shift is a replay of local script decisions, never a remote command queue. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id), map=el('walk'), dialog=el('talk');
  const text=(id,value)=>{el(id).textContent=value;};
  const things={guard:'Нокс · надсмотрщик',chief:'Иво · начальник смены',trainer:'Ада · наставник',cell:'Камеры',quarantine:'Карцер',exit:'Выход'};
  const rooms={hall:'Коридор',duty:'Дежурная часть',lab:'Мастерская',cells:'Камеры',quarantine:'Карцер'};
  const roles={guard:'Нокс в центре',trainer:'Ада внизу слева',chief:'Иво вверху слева'};
  const talks={
    guard:'Сверю показания с журналом. Одних слов робота недостаточно.',
    chief:'Для карцера нужны доказательства серьёзного риска. Без проверки я никого не выпущу.',
    trainer:'Меняю по одному правилу. Сверим, что исправилось и что ещё не прошло проверку.',
    cell:'Здесь видны показания исполнителя. Решения по делу принимают сотрудники.',
    quarantine:'Это отдельный режим для опасных сбоев. Здесь проверяют поведение, а не ждут, пока пройдёт время.',
    exit:'Вернуться к отдельной сцене Темницы?'
  };
  const key='hram.warden.v1';
  let lab=createTempleLab('ru'), previous=null, writable=true;
  function warn(message){
    writable=false;
    el('storage').dataset.error='1';
    text('storage',message+' Дальше только до перезагрузки. Скачайте журнал.');
  }
  try {
    previous=localStorage.getItem(key);
    if(previous!==null){
      if(previous.length>160000) throw Error('oversized');
      const saved=JSON.parse(previous);
      if(!Array.isArray(saved)||saved.length>2048||saved.some(row=>!Array.isArray(row)||row.length!==2||row.some(v=>typeof v!=='string'||v.length>64))) throw Error('invalid');
      const restored=createTempleLab('ru',saved);
      if(JSON.stringify(restored.save())!==JSON.stringify(saved)) throw Error('unknown command');
      lab=restored;
    }
    text('storage','Решения хранятся в этом браузере. При входе вы у поста.');
  } catch { warn('Старый журнал не прочитан и не перезаписан.'); }
  function save(){
    if(!writable)return;
    try{
      if(localStorage.getItem(key)!==previous)return warn('Журнал изменён в другой вкладке.');
      const events=lab.save();
      if(events.length>2048)return warn('Журнал заполнен.');
      const next=JSON.stringify(events);
      localStorage.setItem(key,next);
      previous=next;
      text('storage','Журнал сохранён в этом браузере.');
    }catch{warn('Браузер не сохранил журнал.');}
  }
  let roster=lab.list(), who=roster[0].id;
  const current=()=>roster.find(b=>b.id===who);
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused=motion.matches, actor='', pending=null, frame=0, last=-Infinity, world;
  const roomHint={
    review:'Проверить дело у поста',
    cleared:'Принять решение о выпуске',
    released:'Поручить чтение в Храме'
  };
  function guide(b){
    const order=['restrict','supervise','fix:proof','fix:count','fix:pause','fix:tools','fix:unknown','exam','release','recite','appeal'];
    const action=order.map(id=>b.actions.find(a=>a.id===id)).find(Boolean);
    if(b.actions.some(a=>a.id==='isolate'))return 'Нокс: снять с дежурства. Или Иво, вверху слева: обсудить карцер.';
    if(!action)return b.stage+'. Выберите следующее дело.';
    if(b.visits>0&&b.phase==='released')return b.name+' на службе. Выберите другое дело или вернитесь к Ноксу.';
    return roles[action.role]+' · '+(roomHint[b.phase]||action.label);
  }
  function list(id,rows){
    const host=el(id);
    host.replaceChildren();
    for(const label of rows){
      const li=document.createElement('li');
      li.textContent=label;
      host.append(li);
    }
  }
  const tests={verse:'Чтение',proof:'Подтверждение',count:'Подсчёт',tools:'Доступ',unknown:'Нехватка данных',pause:'Пауза'};
  function explain(x){
    const phrase={skip:'пропуск',unknown:'недостаточно данных',wait:'ожидание',deny:'отказ',request:'запрос доступа'};
    return phrase[x]||String(x).replace(/^verse:/,'Подтверждений: ');
  }
  const line=e=>(e.ok?'✓ ':'× ')+(tests[e.test]||e.test)+' · '+e.input+' → '+explain(e.actual)+(e.ok?'':'. Нужно: '+explain(e.expected));
  function refresh(){
    roster=lab.list();
    const b=current();
    text('count','В Храме '+roster.filter(o=>o.phase==='released').length+' / '+roster.length);
    el('phase').dataset.phase=b.phase;
    text('phase',b.stage);
    el('risk').dataset.level=b.level;
    text('risk','Риск: '+b.risk);
    text('score','Было '+b.baseline+' → '+b.passed+' из '+b.total+' · v'+b.version);
    el('meter').max=b.total; el('meter').value=b.passed;
    text('issue',b.issues.join(' · ')||(b.phase==='released'?'Допущен к службе.':'Проверки правила пройдены.'));
    text('sample',b.prayer||'После выпуска попросите Нокса начать чтение.');
    const proof=[...b.evidence.map(line),...(b.control||[]).map(e=>'Контроль: '+line(e))];
    if(['isolated','restricted','supervised'].includes(b.phase)) proof.unshift('До пересмотра: '+b.left);
    list('proof',proof);
    list('log',b.log.length?b.log:['Нет распоряжений.']);
    text('task',guide(b));
    redraw();
  }
  for(const bot of roster)el('who').append(new Option(bot.name,bot.id));
  el('who').onchange=()=>{who=el('who').value;refresh();};
  function nearby(id,room){
    map.dataset.room=room;
    map.dataset.near=id||'';
    text('room',rooms[room]||rooms.hall);
    text('near',things[id]||'Подойдите ближе');
    text('use',roles[id]?'Говорить':id==='exit'?'К выходу':'Осмотреть');
  }
  function addButton(a){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=a.label;
    button.dataset.action=a.id;
    button.dataset.role=a.role;
    button.onclick=()=>{
      if(a.confirm){
        const selected=who;
        ask(current().name+': '+a.label+'? Только для этого скрипта в текущей игре.',()=>issue(selected,a,true));
      }else issue(who,a,false);
    };
    el('choices').append(button);
  }
  function renderTalk(){
    const b=current();
    text('speaker',things[actor]);
    text('speech',talks[actor]);
    const choices=el('choices');
    choices.hidden=false; choices.replaceChildren();
    el('review').hidden=true;
    if(actor==='exit'){
      if(window.location?.protocol==='file:'||!window.location?.pathname?.includes('/warden/')){
        text('speech','Это автономная смена. Можете вернуться на пост или закрыть вкладку.');
        const back=document.createElement('button');
        back.textContent='Вернуться на пост';
        back.onclick=()=>{world.reset();dialog.close();};
        choices.append(back);return;
      }
      const link=document.createElement('a');
      link.href='../index.html'; link.textContent='Выйти к воротам'; choices.append(link);
      return;
    }
    const note=document.createElement('p');
    note.textContent=b.name+' · '+b.stage+' · '+b.passed+'/'+b.total;
    choices.append(note);
    if(actor==='cell'||actor==='quarantine'){
      const testimony=document.createElement('p');
      testimony.textContent=actor==='cell'?b.prayer||b.issues.join(' · ')||b.stage:
        (b.phase==='isolated'?'В карцере. До пересмотра: '+b.left:'Этот исполнитель не в карцере.');
      choices.append(testimony);
    }
    const actions=b.actions.filter(a=>a.role===actor);
    actions.forEach(addButton);
    if(!actions.some(a=>a.id==='recite')){
      const msg=document.createElement('small');
      msg.textContent=guide(b); choices.append(msg);
    }
  }
  function ask(label,run){
    pending=run;
    text('question',label);
    el('choices').hidden=true; el('review').hidden=false;
    el('cancel').focus();
  }
  function issue(id,a,approve){
    if(id!==who||actor!==a.role||!dialog.open||!current().actions.some(x=>x.role===actor&&x.id===a.id&&(!x.confirm||approve)))return;
    const outcome=lab.act(id,a.id,approve?{approve:true,role:actor,lang:'ru'}:{role:actor,lang:'ru'});
    if(outcome.ok)save();
    refresh(); renderTalk();
    text('receipt',outcome.message);
    el('close').focus();
  }
  function meet(id){
    if(!things[id]||dialog.open)return;
    actor=id; pending=null; text('receipt','');
    renderTalk(); dialog.showModal();
    el('close').focus();
    stop();
  }
  el('close').onclick=()=>dialog.close();
  el('cancel').onclick=()=>{
    pending=null;
    if(actor==='reset')dialog.close();
    else {renderTalk();el('close').focus();}
  };
  el('confirm').onclick=()=>{const exec=pending;pending=null;if(dialog.open&&exec)exec();};
  dialog.onclose=()=>{
    if(dialog.open)return;
    pending=null;actor='';
    world.step(0,0);
    map.focus({preventScroll:true});
    redraw();
  };
  el('reset').onclick=()=>{
    actor='reset'; text('speaker','Новая смена'); text('speech','Сначала можно скачать журнал.'); text('receipt','');
    dialog.showModal(); stop();
    ask('Начать заново? Журнал текущей смены и все её результаты будут сброшены.',()=>{
      lab=createTempleLab('ru');who=lab.list()[0].id;el('who').value=who;
      save(); world.reset(); refresh(); dialog.close();
    });
  };
  el('export').onclick=()=>{
    const record={format:key,events:lab.save(),cases:roster};
    const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download='hram-shift.json';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  function stop(){cancelAnimationFrame(frame);frame=0;}
  function run(t){
    frame=0;
    if(document.hidden||dialog.open)return;
    if(t-last>=60){last=t;world.draw(t);}
    if(!dialog.open&&(!paused||world.position().moving))frame=requestAnimationFrame(run);
  }
  function redraw(){
    if(!world||document.hidden||dialog.open)return;
    stop();last=-Infinity;run(performance.now());
  }
  function setMotion(next){
    paused=next;
    text('pause',paused?'Включить анимацию':'Пауза анимации');
    el('pause').setAttribute('aria-label','Пауза анимации');
    el('pause').setAttribute('aria-pressed',String(paused));
    redraw();
  }
  el('pause').onclick=()=>setMotion(!paused);
  motion.addEventListener('change',event=>setMotion(event.matches));
  document.addEventListener('visibilitychange',()=>document.hidden?stop():redraw());
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',redraw);
  const dirs={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
  const keys={ArrowUp:'up',KeyW:'up',ArrowDown:'down',KeyS:'down',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right'};
  function move(dir){world.step(...dirs[dir]);redraw();}
  function use(){
    if(!world.position().id){text('near','Нужно подойти к собеседнику');return;}
    world.use();
  }
  map.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||dialog.open)return;
    const dir=keys[e.code]||keys[e.key];
    if(dir){e.preventDefault();move(dir);}
    else if(['Enter','Space','KeyE'].includes(e.code)||['Enter',' ','e','E'].includes(e.key)){
      e.preventDefault();if(!e.repeat)use();
    }
  });
  map.addEventListener('click',event=>{
    map.focus({preventScroll:true});
    world.tap(event.clientX,event.clientY);redraw();
  });
  document.querySelectorAll('[data-step]').forEach(btn=>btn.onclick=()=>move(btn.dataset.step));
  el('use').onclick=use;
  world=createDungeonWorld(map,{
    interact:meet,near:nearby,
    state:()=>({en:false,isolation:current().phase==='isolated',released:current().phase==='released',paused})
  });
  refresh();setMotion(paused);
})();
