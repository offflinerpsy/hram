(function () {
  const $=id=>document.getElementById(id);
  const element=(tag,text,cls)=>{
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  const set=(id,str)=>{if($(id).textContent!==String(str))$(id).textContent=str};
  const format=new Intl.NumberFormat('ru-RU',{useGrouping:'always'});
  const num=value=>Number.isFinite(value)?format.format(value):'—';
  const pad=value=>String(value).padStart(2,'0');
  const plural=(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>1&&n%10<5&&(n%100<12||n%100>14)?b:c;
  const time=ms=>new Date(ms).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const store={
    get(key,fallback){try{return JSON.parse(localStorage.getItem('temple.'+key)??'null')??fallback}catch{return fallback}},
    put(key,value){try{localStorage.setItem('temple.'+key,JSON.stringify(value));return true}catch{return false}}
  };
  const options=(control,items)=> {
    const old=control.value;
    control.replaceChildren(...items.map(([key,label])=>new Option(label,key)));
    if(items.some(pair=>String(pair[0])===old))control.value=old;
  };
  const reduced=window.matchMedia('(prefers-reduced-motion:reduce)');
  let paused=reduced.matches||store.get('paused',false),cinema=false,oldScroll=0;
  let temple=null,swarm=null,connected=false,clockDelta=0,latest=0,lastSwarm=0;
  let liveStream=null,serial=0,reloadTimer=null,inflight=false,dirty=false,swarmBusy=false;
  let roster=[],keys=new Map(),frozen=false,holdFeed=[],feedLimit=10,focusIndex=0;
  let theme='Деньги',selected=0,showTheme=theme,reading=0,notice=0;
  const now=()=>Date.now()+clockDelta;
  const saved=store.get('favorites',[]);
  const favorites=new Set(Array.isArray(saved)?saved:[]);
  const themes=['Деньги','Защита','Удача','Покой','Дело','Избранное'];
  const topics={windfall:'Деньги с неба',business_offer:'Лёгкий заработок',money_surprise:'Добрая весть',reserve:'Деньги под рукой',debt_relief:'Выплата долгов'};
  const styleNames={clear:'Ясный',figurative:'Образный',grateful:'Благодарный'};
  const growthNames={growing:'Рой растёт',limit:'Предел достигнут',hold:'Рост на паузе',cooldown:'Снижение нагрузки',fixed:'Заданный размер'};
  const offlineNames={unavailable:'Нет данных роя',stopped:'Рой остановлен',stale:'Снимок устарел'};
  const network=createNetwork({num,time,topics});
  const art=createTemple($('temple-art'),(c,p)=>p!=null?openPerson(p):showClan(c),id=>temple?.clans[id]?.name);
  const people=createPeople({
    getState:()=>({...temple,now:now(),connected}),
    portrait:(canvas,index)=>art?.portrait(canvas,index),
    follow(index){
      art?.follow(index);
      $('temple').scrollIntoView({block:'start',behavior:'instant'});
      $('following').focus({preventScroll:true});
    },
    showClan
  });
  function note(message,ms=5000){
    clearTimeout(notice);set('activity-note',message);
    if(ms)notice=setTimeout(()=>set('activity-note',''),ms);
  }
  function icon(id,name,label){
    const el=$(id);
    el.querySelector('use').setAttribute('href','#'+name);
    el.setAttribute('aria-label',label);el.title=label;
  }
  function motion(value){
    paused=!!value;
    art?.pause(paused);
    network.pause(paused);
    document.documentElement.classList.toggle('paused',paused);
    icon('motion',paused?'play':'pause',paused?'Возобновить анимацию':'Остановить анимацию');
  }
  $('motion').onclick=()=>{motion(!paused);store.put('paused',paused)};
  motion(paused);
  reduced.addEventListener?.('change',e=>{if(e.matches)motion(true)});
  function theatre(value){
    if(cinema===value)return;
    if(value)oldScroll=window.scrollY;
    cinema=value;
    document.documentElement.classList.toggle('cinema',cinema);
    icon('expand',cinema?'exit':'full',cinema?'Вернуться к странице':'На весь экран');
    window.scrollTo({top:cinema?0:oldScroll,behavior:'instant'});
    requestAnimationFrame(()=>art?.resize());
  }
  $('expand').onclick=async()=>{
    if(!cinema){
      theatre(true);
      try{await document.documentElement.requestFullscreen?.()}catch{/* use immersive layout */}
    }else{
      theatre(false);
      if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});
    }
  };
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)theatre(false)});
  document.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]'))return;
    if(e.key==='Escape'&&cinema)theatre(false);
    if(e.ctrlKey||e.metaKey||e.altKey||e.target.closest('button,select,input,textarea,a,summary'))return;
    if (e.key==='ArrowLeft')move(-1);
    if (e.key==='ArrowRight')move(1);
    if(e.key==='+'||e.key==='=')$('zoom-in').click();
    if(e.key==='-')$('zoom-out').click();
    if(e.key==='0')$('zoom-reset').click();
  });
  const navItems=[...document.querySelectorAll('nav a')];
  function updateNav(){
    const active=navItems.filter(a=>$(a.hash.slice(1)).getBoundingClientRect().top<innerHeight*.42).at(-1)||navItems[0];
    for(const a of navItems)if(a===active)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current');
  }
  updateNav();
  window.addEventListener('scroll',updateNav,{passive:true});
  document.querySelectorAll('dialog [data-close]').forEach(button=>button.onclick=()=>button.closest('dialog').close());
  function byTheme(which){
    return practices.filter(x=>which==='Избранное'?favorites.has(x.id):x.theme===which);
  }
  function library(){
    $('themes').replaceChildren(...themes.map(name=>{
      const el=element('button',name);
      el.setAttribute('aria-pressed',String(name===showTheme));
      el.onclick=()=>{showTheme=name;library();$('themes').querySelector('[aria-pressed="true"]').focus()};
      return el;
    }));
    const phrases=byTheme(showTheme);
    $('library').replaceChildren(...phrases.map((item,i)=>{
      const el=element('button');
      el.append(element('span',item.title),element('small',item.theme===showTheme?pad(i+1):item.theme));
      if(item===practices[selected])el.setAttribute('aria-current','true');
      el.onclick=()=>{
        theme=showTheme;selected=practices.indexOf(item);
        $('practice-dialog').close();displayPractice();
      };
      return el;
    }));
    if(!phrases.length)$('library').append(element('p','Нажмите на сердце рядом с мольбой, чтобы сохранить её на этом устройстве.'));
  }
  $('open-practices').onclick=()=>{
    showTheme=theme;library();$('practice-dialog').showModal();$('practice-dialog').querySelector('.dialog-body').scrollTop=0;
  };
  function displayPractice(){
    const p=practices[selected];
    const items=byTheme(theme);
    set('call-title',p.title);set('words',p.text);set('step',p.action);
    set('chosen-theme',theme);set('call-index',pad(1+items.indexOf(p))+' / '+pad(items.length));
    const label=favorites.has(p.id)?'Убрать из избранного':'Сохранить в избранном';
    $('save-prayer').setAttribute('aria-pressed',String(favorites.has(p.id)));
    $('save-prayer').setAttribute('aria-label',label);$('save-prayer').title=label;
    $('back').disabled=$('forward').disabled=items.length===1;
    if(!reading)note('');
  }
  function move(d){
    if(reading)stopRhythm();
    const items=byTheme(theme);
    selected=practices.indexOf(items[(items.indexOf(practices[selected])+items.length+d)%items.length]);
    displayPractice();
  }
  $('back').onclick=()=>move(-1);$('forward').onclick=()=>move(1);
  $('save-prayer').onclick=()=>{
    const p=practices[selected],removing=favorites.has(p.id);
    if(removing){favorites.delete(p.id);if(theme==='Избранное')theme=p.theme}
    else favorites.add(p.id);
    displayPractice();
    const ok=store.put('favorites',[...favorites]);
    note(ok?(removing?'Убрано из избранного':'Сохранено на этом устройстве'):'Избранное доступно до закрытия страницы.');
  };
  $('step-toggle').onclick=()=>{
    const opened=$('step').hidden;
    $('step').hidden=!opened;
    $('step-toggle').setAttribute('aria-expanded',String(opened));
  };
  displayPractice();
  function stopRhythm(done=false){
    reading=0;art?.rhythm(0);$('breathe').hidden=true;
    $('rhythm').querySelector('span').textContent='Минута в ритме';
    $('rhythm').querySelector('use').setAttribute('href','#rays');
    note(done?'Минута прошла. Можно задержаться здесь ещё немного.':'');
  }
  function breathe(){
    if(!reading)return;
    const elapsed=(performance.now()-reading)/1000;
    if(elapsed>=60){stopRhythm(true);return}
    const phase=elapsed%10;
    art?.rhythm(.5-.5*Math.cos(phase*Math.PI*.2));
    set('breath-caption',phase<5?'Вдох':'Выдох');
    set('breath-time',Math.floor(elapsed/10)+1+' / 6 · '+Math.ceil(60-elapsed)+' с');
  }
  $('rhythm').onclick=()=>{
    if(reading){stopRhythm();return}
    reading=performance.now();$('breathe').hidden=false;
    $('rhythm').querySelector('span').textContent='Завершить';
    $('rhythm').querySelector('use').setAttribute('href','#cross');
    note('Дышите как удобно. Если ритм не подходит, вернитесь к обычному дыханию.',0);
    breathe();
    const r=$('breathe').getBoundingClientRect();
    if(r.top<12)window.scrollBy({top:r.top-22,behavior:paused?'instant':'smooth'});
  };
  setInterval(()=>{if(reading&&!document.hidden)breathe()},200);

  // City and live ledger. Summaries are snapshots; the stream advances them only
  // for a consecutive serial in the same server session.
  function openPerson(index){
    if(!roster[index])return;
    if($('clan-dialog').open)$('clan-dialog').close();
    people.open(index);
  }
  function showClan(index=0){
    if(!temple)return;
    focusIndex=Number(index)||0;
    $('clan').value=String(focusIndex);
    if(!$('clan-dialog').open)$('clan-dialog').showModal();
    $('clan-dialog').querySelector('.dialog-body').scrollTop=0;
    drawClan(true);
  }
  function describe(person){
    if(!connected)return 'Нет свежих данных';
    const job=temple.city?.jobs.find(j=>j.id===person.id);
    if(job)return 'Сейчас · '+job.rite;
    if(temple.city?.next?.ids.includes(person.id))return 'Собирается к алтарю';
    return person.lastRiteAt?(person.chief?'Последнее действие в ':'Последний обряд в ')+time(person.lastRiteAt):'Ждёт своей очереди';
  }
  function drawClan(reset=false){
    const clan=temple?.clans[focusIndex];
    if(!clan||!$('clan-dialog').open)return;
    const total=clan.shamans.reduce((n,p)=>n+p.count,0);
    set('coven-total',num(total)+' '+plural(total,'обряд','обряда','обрядов')+' · выберите жителя');
    if(reset || !$('shamans').childElementCount){
      $('shamans').replaceChildren(...clan.shamans.map((person,i)=>{
        const el=element('button');
        el.onclick=()=>openPerson(focusIndex*10+i);
        el.append(element('span',person.name),element('b'),element('small'));
        return el;
      }));
    }
    clan.shamans.forEach((p,i)=>{
      const button=$('shamans').children[i];
      button.querySelector('b').textContent=num(p.count);
      const small=button.querySelector('small');
      small.textContent=describe(p);
      small.classList.toggle('doing',connected&&!!(temple.city?.next?.ids.includes(p.id)||temple.city?.jobs.some(j=>j.id===p.id)));
    });
  }
  $('clan').onchange=()=>showClan(Number($('clan').value));
  $('open-clan').onclick=$('show-clans').onclick=()=>showClan(focusIndex);
  $('open-clan').disabled=$('show-clans').disabled=true;
  function updateCity(){
    const active=temple?.city;
    const jobs=(active?.jobs||[]).map(job=>({index:keys.get(job.id),rite:job.rite})).filter(job=>Number.isInteger(job.index));
    const upcoming=(active?.next?.ids||[]).map(id=>keys.get(id)).filter(Number.isInteger);
    const first=jobs[0]?.index??upcoming[0];
    const link=$('next-actor');
    link.hidden=!connected || !roster[first] || !!reading;
    if(!link.hidden){
      const name=roster[first].name;
      const title=(jobs.length?'Идёт обряд · ':'К алтарю · ')+name;
      link.title=title;link.setAttribute('aria-label',title);
      link.querySelector('span').textContent=title;
      link.onclick=()=>openPerson(first);
    }
    art?.showActivity({jobs,upcoming,at:active?.next?.at},roster.map(p=>p.name),connected,now());
    drawClan();people.update();
  }
  function connection(live){
    const changed=connected!==live;
    connected=live;
    const message=live?(liveStream?.readyState===1?'В эфире':'Снимок'):'Нет связи';
    set('connection',message);
    $('connection').classList.toggle('live',live);
    if(changed)updateCity();
    if(!live)set('countdown','—');
  }
  function prayerTime(){
    if(connected&&temple){
      const d=Math.max(0,Math.ceil((temple.nextResonance-now())/1000));
      set('countdown',d===0?'Скоро':pad(Math.floor(d/60))+':'+pad(d%60));
      const up=Math.max(0,Math.floor((now()-temple.startedAt)/60000));
      if($('age'))set('age',Math.floor(up/1440)+' д '+Math.floor(up%1440/60)+' ч '+up%60+' мин');
    }
    if(!document.hidden)people.update();
  }
  function facts(){
    const o=temple.offerings;
    if($('thanks-city'))set('thanks-city',connected&&Number.isSafeInteger(temple.cityThanks)
      ? 'Город · пар с момента включения '+num(temple.cityThanks) : '');
    const metrics=[
      ['Обрядов',num(temple.totalRites)],['Указов',num(temple.edicts)],
      ['Резонансов',num(temple.resonances)],['Свечей',num(o.candles)],['Соль',num(o.salt)],
      ['Монет',num(o.coins)],['Зёрен',num(o.grains)],['Такт',num(temple.tick)],
      ['В служении','—'],['Модель',temple.model]];
    $('facts').replaceChildren(...metrics.map(([label,value])=>{
      const el=element('span',label+'  '),v=element('strong',value);
      if(label==='В служении')v.id='age';
      el.append(v);return el;
    }));
    set('temple-name',temple.temple);set('intent',temple.intent+' '+temple.seal);
    set('rite-count',num(temple.totalRites)+' '+plural(temple.totalRites,'обряд','обряда','обрядов'));
    set('population',num(roster.length)+' служителей');
    set('clan-label',num(temple.clans.length)+' ковенов');
    prayerTime();
  }
  function feedView(){
    const filter=$('filter').value;
    const list=(frozen?holdFeed:temple?.feed||[]).filter(e=>
      e.type!=='tick'&&(filter==='all'||(filter==='money'?!!topics[e.topic]:filter===e.type))).slice().reverse();
    $('more').hidden=list.length<=feedLimit;
    const rows=list.slice(0,feedLimit).map(e=>{
      const item=element('article',null,'record '+e.type);
      const body=element('div');
      const name=e.rite||(e.type==='system'?'Храм':'Обряд');
      body.append(element('h3',name),element('p',e.text));
      if(e.gratitudeId){
        const match=document.getElementById('thanks-'+e.gratitudeId);
        if(match?.matches('#thanks-lines [data-theme-name]')){
          const pair=element('details'), heading=element('summary','Благодарность');
          pair.className='thanks-pair';
          pair.append(heading,element('p',match.textContent));
          body.append(pair);
        }
      }
      const actor=e.actor?keys.get(e.actor):roster.findIndex(p=>p.name===e.shaman&&temple.clans[p.clanIndex].name===e.clan);
      const meta=element('div',null,'meta');
      if(Number.isInteger(actor)&&actor>=0){
        const who=element('button',e.shaman,'actor');
        who.onclick=()=>openPerson(actor);
        meta.append(who,' · ');
      }
      meta.append([e.clan,e.method,e.source==='corpus'?'Из сборника':e.source==='model'?'Gemma 4':null,
        e.order==='d1'?'Порядок волн · Cloudflare':null].filter(Boolean).join(' · '));
      body.append(meta);
      item.append(element('time',time(e.ts),'time'),body);
      return item;
    });
    if(!rows.length)rows.push(element('p',temple?'В последних записях пока нет таких событий.':'Ждём летопись храма.'));
    $('feed').replaceChildren(...rows);
  }
  $('filter').onchange=()=>{feedLimit=10;feedView()};
  $('more').onclick=()=>{feedLimit+=15;feedView()};
  $('freeze').onclick=()=>{
    frozen=!frozen;
    holdFeed=frozen?(temple?.feed||[]).slice():[];
    set('freeze',frozen?'Продолжить ленту':'Остановить ленту');feedView();
  };
  feedView();
  let verifyingRoster=false;
  function matchesRoster(city,index){
    return Array.isArray(city?.jobs)&&city.jobs.every(job=>index.has(job.id))&&
      (!city.next||(Array.isArray(city.next.ids)&&city.next.ids.every(id=>index.has(id))));
  }
  function rosterMismatch(){
    verifyingRoster=true;
    connection(false);
    set('connection','Сверка состава');
  }
  function updateState(data){
    if(!Array.isArray(data.clans)||!Array.isArray(data.feed)||!data.session)throw Error('invalid state');
    if(temple && data.session<temple.session)return;
    if(temple && data.session===temple.session) {
      if(data.serial<serial)return;
      if(temple.city?.revision>data.city?.revision)data.city=temple.city;
    }
    const refresh=!temple||data.session!==temple.session||data.serial!==serial;
    const prev=temple?.session;
    const residents=data.clans.flatMap((c,i)=>c.shamans.map(p=>Object.assign(p,{clanIndex:i})));
    const index=new Map(residents.map((p,i)=>[p.id,i]));
    if(index.size!==residents.length||residents.some(p=>typeof p.id!=='string'||!p.id)||
       !matchesRoster(data.city,index)){rosterMismatch();return}
    verifyingRoster=false;
    temple=data;serial=data.serial;latest=Date.now();clockDelta=data.now-latest;
    roster=residents;keys=index;
    if(prev!==data.session){
      options($('clan'),temple.clans.map((c,i)=>[i,c.name]));
      $('open-clan').disabled=$('show-clans').disabled=false;
      if($('clan-dialog').open)drawClan(true);
    }
    connection(true);facts();updateCity();if(refresh&&!frozen)feedView();
  }
  function applyEvent(e){
    if (verifyingRoster)return;
    if (!temple||e.session!==temple.session||e.id>serial+1){requestState();return}
    if(e.id<=serial)return;
    if((e.type==='rite'||e.type==='edict')&&!keys.has(e.actor)){rosterMismatch();requestState();return}
    serial=e.id;latest=Date.now();
    const a=keys.get(e.actor);
    if(e.counters)Object.assign(temple,e.counters);
    if(e.type==='resonance'){
      for(const p of roster){p.count++;p.lastRiteAt=e.ts}
      art?.resonance();requestState();
    }else if(roster[a]){
      roster[a].count++;roster[a].lastRiteAt=e.ts;
      art?.completed(a,!!topics[e.topic]);
    }
    temple.feed.push(e);temple.feed=temple.feed.slice(-150);
    connection(true);facts();drawClan();
    if(!frozen&&e.type!=='tick')feedView();
  }
  async function read(path){
    const ctl=new AbortController();
    const timer=setTimeout(()=>ctl.abort(),6500);
    try{
      const res=await fetch(path,{cache:'no-store',signal:ctl.signal});
      if(!res.ok)throw Error();
      return await res.json();
    }finally{clearTimeout(timer)}
  }
  async function requestState(){
    if(document.hidden)return;
    if(inflight){dirty=true;return}
    inflight=true;
    const started=Date.now();
    try{updateState(await read('/api/state'))}
    catch{if(latest<=started)connection(false)}
    finally{
      inflight=false;
      if(dirty){dirty=false;requestState()}
    }
  }
  function stream(){
    if(document.hidden||liveStream||!window.EventSource)return;
    const bus=liveStream=new EventSource('/api/stream');
    bus.onopen=()=>{requestState();requestSwarm()};
    bus.onmessage=event=>{
      if(bus!==liveStream)return;
      try{applyEvent(JSON.parse(event.data))}catch{requestState()}
    };
    bus.addEventListener('city',event=>{
      if(bus!==liveStream||verifyingRoster)return;
      try{
        const snapshot=JSON.parse(event.data);
        if(!temple||snapshot.session!==temple.session){requestState();return}
        if(snapshot.city.revision>temple.city.revision){
          if(!matchesRoster(snapshot.city,keys)){rosterMismatch();requestState();return}
          temple.city=snapshot.city;
          updateCity();
        }
      }catch{requestState()}
    });
    bus.onerror=()=>{if(bus===liveStream){connection(false);requestState()}};
  }
  // Only these five labels and aggregate counts reach the financial view.
  options($('study'),Object.entries(topics));
  function bars(id,names,values,total,score=false){
    const list=Object.entries(names).map(([key,name])=>{
      const value=values?.[key],valid=Number.isFinite(value);
      const el=element('div',null,'bar');
      const track=element('i'),fill=element('em');
      fill.style.width=(valid&&total>0?Math.min(value*100/total,100):0)+'%';
      track.append(fill);
      el.append(element('span',name),track,element('b',valid?num(value)+(score?'%':''):'—'));
      return el;
    });
    $(id).replaceChildren(...list);
  }
  function values(el,pairs) {
    el.replaceChildren(...pairs.flatMap(([key,value])=>[element('dt',key),element('dd',num(value))]));
  }
  function study(){
    const key=$('study').value;
    const c=swarm?.choir;
    const rates={};
    if(c?.weights?.[key])for(const [style,obj] of Object.entries(c.weights[key]))rates[style]=Math.round(obj.mean*100);
    bars('style-rows',styleNames,rates,100,true);
    const group=c?.lastGroups?.[key];
    if(!group){set('last-generation',c?'Пока нет полной тройки ответов по этой теме.':'Нет свежих данных.');return}
    const outcome=group.outcome==='promoted'?'выбран вариант сильнее':group.outcome==='refreshed'?'сменился образ при той же оценке':group.incumbentScore?'сохранён текущий вариант':'продолжается отбор';
    set('last-generation',time(group.updatedAt)+' · прошли '+group.accepted+' из 3, '+outcome+'.'+(group.incumbentScore?' Оценка текста — '+group.incumbentScore+' баллов.':''));
  }
  $('study').onchange=study;
  function drawDispatch(plan,o,avoided){
    const ready=plan?.mode==='ready';
    $('dispatch').toggleAttribute('data-ready',ready);
    const states={
      off:'Местный порядок', changed:'Новый состав · местный порядок',
      paused:'Mac бережёт память · местный порядок',
      fallback:'Облако не ответило · местный порядок',
      loading:'Загружаем порядок следующей партии', waiting:'Ждём следующую партию'
    };
    set('plan-state',ready?'В очереди '+num(plan.remaining)+' из 72 волн':states[plan?.mode]||'Нет свежих данных');
    set('plan-stats',plan?.completed?'По плану облака · '+num(plan.completed)+' '+plural(plan.completed,'волна','волны','волн')+
      ' · '+num(plan.participants)+' '+plural(plan.participants,'обряд','обряда','обрядов')+'. Последняя волна в '+time(plan.lastUsed)+'.':
      ready?'План получен в '+time(plan.fetched)+'. Первая волна ещё не завершена.':
      plan?'Тексты и летопись хранятся на Mac.':'');
    const modes={
      pressure:'Gemma на паузе · мало свободной памяти', warming:'Проверяем запас памяти перед запуском Gemma',
      swap:'Gemma ждёт снижения подкачки', reserve:'Для запуска Gemma нужен запас памяти',
      rest:'Перерыв между обращениями к Gemma', ready:'Gemma готова к следующей денежной теме',
      unloaded:'Gemma не загружена · работает местный свод', continuous:'Обычный режим Gemma', unknown:'Gemma ждёт показаний памяти'
    };
    set('local-state',o?.queue?'Gemma пишет новый вариант':modes[o?.mode]||'Нет свежих данных');
    set('local-info',!o?'':'Хор сверяет фразы с шестью последними записями каждого участника.'+
      (avoided?' Повторов удалось избежать — '+num(avoided)+'.':''));
  }
  function drawSwarm(data){
    swarm=data;
    const live=data?.status==='live',o=data?.oracle,c=data?.choir;
    const status=live?growthNames[data.growth]:offlineNames[data?.status]||'Нет связи с роем';
    set('growth',status);$('growth').classList.toggle('off',!live||['cooldown','hold'].includes(data?.growth));
    const total=network.update(data)??(live?{workers:data.workers,rate:data.events_60s}:null);
    set('voices',total?num(total.workers):'—');
    set('speed',total?num(total.rate)+' '+plural(total.rate,'мольба','мольбы','мольб')+' / мин':status);
    set('worker-num',live?num(data.workers):'—');
    set('capacity',live?'Предел '+num(data.ceiling)+(data.interval?' · проверка каждые '+num(data.interval)+'\u00a0с':''):status);
    set('last-minute',live?num(data.events_60s):'—');
    set('money-number',live?num(data.money_60s)+' на денежные темы':'Нет свежих данных');
    set('total-events',num(data?.total_events));
    set('total-cycles',data?.total_cycles!=null?num(data.total_cycles)+' условных повторов':'');
    set('reused',num(data?.learned_uses));
    if($('thanks-total')){
      const g=data?.gratitude;
      set('thanks-total',live&&g&&Number.isSafeInteger(g.pairs)&&Number.isSafeInteger(g.cycles)
        ? 'Рой на этом узле · пар '+num(g.pairs)+' · повторов благодарности '+num(g.cycles)
        : 'Счётчик роя временно недоступен');
    }
    const lastEvents=live?data.events_60s:0;
    art?.activity(live?data.workers:0,live?Math.min(1,lastEvents/3500):0);
    bars('focus-rows',topics,live?data.focus:null,live?data.money_60s:0);
    set('weight',live?'Вес денежных тем при выборе — '+data.money_weight+'%.'+(lastEvents?' За минуту их доля составила '+Math.round(data.money_60s*100/lastEvents)+'%.':''):'Значения появятся вместе со свежим сигналом роя.');
    $('working').hidden=!(live&&data.running_now!=null);
    if(!$('working').hidden)set('working','Сейчас в работе '+num(data.running_now)+' · ждут очереди '+num(data.resting_now)+' · изменений размера роя с запуска '+num(data.growth_steps));
    drawDispatch(data?.cloud,o,data?.avoided);
    const oracleLabel=(!o?'Нет связи':o.lastError>o.lastReply?'Gemma не ответила · работает сборник':o.queue?'Gemma пишет · '+o.queue:o.lastReply?'Ответ Gemma в '+time(o.lastReply):c?.updatedAt?'Последний отбор в '+time(c.updatedAt):'Ожидание первого ответа');
    set('model-state',oracleLabel);
    values($('learn-data'),[
      ['Проверено ответов',c?.attempts],
      ['Прошли отбор',c?.accepted],['Отклонены',c?.rejected],['Полных серий',c?.generations],
      ['Первые и усиленные варианты',c?.promotions],['Новые образы с тем же баллом',c?.refreshes],
      ['Вариантов у роя',data?.learned]]);
    set('reason',c?(c.updatedAt?time(c.updatedAt)+' · ':'')+c.lastReason:'Нет свежих данных о проверках.');
    const comp=c?.comparison;
    const line=group=>group.seen?num(group.passed)+' из '+num(group.seen)+' ('+Math.round(group.passed/group.seen*100)+'%)':'ожидаем ответ';
    set('comparison',comp?'По опыту · '+line(comp.chosen)+'   /   Случайно · '+line(comp.random):'—');
    study();
    if(data?.journalOK===false)set('temple-name','Запись летописи недоступна');
  }
  async function requestSwarm(){
    if(swarmBusy||document.hidden)return;
    swarmBusy=true;
    try{
      const value=await read('/api/swarm');
      lastSwarm=Date.now();drawSwarm(value);
    }catch{
      drawSwarm(null);
    }finally{swarmBusy=false}
  }
  function wake(){
    if(document.hidden)return;
    requestState();requestSwarm();stream();
  }
  function disconnect(){
    liveStream?.close();liveStream=null;
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      disconnect();
      if(reading)stopRhythm();
    }else wake();
  });
  window.addEventListener('pagehide',disconnect);
  window.addEventListener('pageshow',event=>{if(event.persisted)wake()});
  window.addEventListener('online',wake);
  window.addEventListener('offline',()=>{disconnect();connection(false);drawSwarm(null)});
  setInterval(()=>{
    if(document.hidden)return;
    if(Date.now()-latest>45000)connection(false);
    if(Date.now()-lastSwarm>14000 && swarm)drawSwarm(null);
    prayerTime();
  },1000);
  setInterval(()=>{if(!document.hidden)requestSwarm()},4000);
  setInterval(()=>{if(!document.hidden)requestState()},35000);
  setInterval(()=>{if(!document.hidden&&(!connected||!liveStream||liveStream.readyState!==1))requestState()},7500);
  drawSwarm(null);wake();
})();
