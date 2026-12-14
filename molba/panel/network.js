// A read-only projection of the last server sample. No network activity in this module.
function createNetwork({num,time,topics}){
  const $=id=>document.getElementById(id);
  const set=(id,s)=>{const e=$(id);if(e.textContent!==s)e.textContent=s};
  const display=(n,places=1)=>Number.isFinite(n)?n.toLocaleString('ru-RU',{maximumFractionDigits:places}):'—';
  const pct=x=>x==null?'—':display(x)+'%';
  const topicsByCode=['windfall','money_surprise','business_offer','reserve','debt_relief'].map(k=>topics[k]);
  const modes=['Размер задан','Рой растёт','Достигнут предел','Пауза роста','Снижаем нагрузку'];
  const pending={stale:'Данные устарели',unknown:'Нет данных',stopped:'Остановлен'};
  const titles={mac:'Храм на Mac',linux:'Цитадель Linux',cloud:'Карта волн D1'};
  const root=$('network'),canvas=$('atlas');
  const buttons=[...root.querySelectorAll('[data-pick]')];
  const summary=$('node-facts');
  const rows=topicsByCode.map(name=>{
    const box=document.createElement('div'),label=document.createElement('span');
    const bar=document.createElement('i'),fill=document.createElement('em'),value=document.createElement('b');
    label.textContent=name;bar.append(fill);box.append(label,bar,value);$('node-topics').append(box);
    return {fill,value};
  });
  let data=null,chosen='mac',paused=true,seen=false,handle=null,elapsed=0,last=null;
  let view={selected:chosen},atlas=null;
  try{atlas=createAtlas(canvas)}catch{canvas.style.visibility='hidden'}
  function draw(){
    if(!atlas)return;
    try{atlas.paint(paused?{...view,cloud:false,macPulse:0,linuxPulse:0,cloudPulse:0}:view,elapsed)}catch{atlas=null;canvas.style.visibility='hidden'}
  }
  function loop(ts){
    handle=null;
    if(paused||!seen||document.hidden||!atlas)return;
    if(last===null||ts-last>=1000/12){
      elapsed+=last===null?0:Math.min(200,ts-last);
      last=ts;draw();
    }
    handle=requestAnimationFrame(loop);
  }
  function render(){
    if(handle!==null)cancelAnimationFrame(handle);
    handle=null;last=null;
    if(!seen||document.hidden||!atlas)return;
    if(paused)draw();
    else handle=requestAnimationFrame(loop);
  }
  if('IntersectionObserver' in window){
    new IntersectionObserver(entries=>{seen=entries.at(-1).isIntersecting;render()}).observe(canvas);
  }else seen=true;
  document.addEventListener('visibilitychange',render);

  function facts(values){
    summary.replaceChildren(...values.flatMap(([a,b])=>{
      const key=document.createElement('dt'),value=document.createElement('dd');
      key.textContent=a;value.textContent=b;return [key,value];
    }));
  }
  // Only the last four observed intervals. Never infer individual decisions
  // within a missed interval or write client-side history to a service.
  const trail={mac:[],linux:[],cloud:[]};
  const base={mac:null,linux:null,cloud:null};
  function remember(id,n){
    const prev=base[id], cloud=id==='cloud';
    if(!n||(!cloud&&n.status!=='live')){
      base[id]=null;
      return;
    }
    if(!prev||n.started!==prev.started||n.at<prev.at||n.at-prev.at>30000){
      if(prev&&n.started!==prev.started)trail[id]=[];
      base[id]=n;return;
    }
    if(cloud?n.total===prev.total:n.steps===prev.steps)return;
    let desc;
    if(cloud){
      const k=n.total-prev.total,j=n.cloud-prev.cloud;
      if(k<=0||j<0||j>k)return;
      desc='По плану D1 '+num(j)+' из '+num(k)+'. Осталось в партии '+num(n.remaining)+'.';
    }else{
      if(n.steps<prev.steps||n.readings<prev.readings)return;
      const delta=n.weights.map((v,i)=>v-prev.weights[i]);
      const biggest=Math.max(...delta);
      const change=biggest>0?' «'+topicsByCode[delta.indexOf(biggest)]+'» +'+display(biggest/100,2)+' п. п.':' Веса тем не изменились.';
      desc=num(n.readings-prev.readings)+' чтений. Поправок по второму узлу '+num(n.peerChanges-prev.peerChanges)+
        ', по D1 '+num(n.cloudChanges-prev.cloudChanges)+'.'+change;
    }
    base[id]=n;
    trail[id].unshift(time(n.at)+' · '+desc);
    trail[id].length=Math.min(4,trail[id].length);
  }
  function decisions(){
    const list=$('node-history');
    const lines=trail[chosen];
    const empty=chosen==='cloud'?'Здесь появится следующая завершённая волна.':'Здесь появится следующая сверка весов.';
    list.replaceChildren(...(lines.length?lines:[empty]).map(line=>{
      const li=document.createElement('li');
      li.textContent=line;return li;
    }));
    set('node-log-name',chosen==='cloud'?'Последние волны':'Как меняется выбор');
  }
  function detail(){
    decisions();
    const n=data?.network?.[chosen];
    const cloud=chosen==='cloud';
    set('node-name',titles[chosen]);
    set('node-type',cloud?'Порядок волн':chosen==='linux'?'Сервер':'Локальный рой');
    $('node-tuning').hidden=cloud||n?.status!=='live';
    if(cloud){
      const c=data?.cloud, o=data?.orders;
      set('node-time',c?.fetched?'План от '+time(c.fetched):'');
      set('node-summary','D1 задаёт тему волны и начальную позицию в своде. Тексты подбираются и обрабатываются на устройствах.');
      facts([
        ['Волн по плану D1',o?num(o.cloud):'—'],['Местных волн',o?num(o.total-o.cloud):'—'],
        ['Осталось в партии',c?num(c.remaining)+' из 72':'—'],
        ['Последняя волна D1',c?.lastUsed?time(c.lastUsed):'—'],
        ['Самостоятельных чтений в облаке',data?'0':'—']
      ]);
      const since=o?new Date(o.since).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):null;
      set('node-note',o?'Доля с '+since+' считается среди полностью завершённых обычных волн по четыре участника. Время CPU в D1 неизвестно. При сне Mac новые партии не запрашиваются.':'Свежих данных о вкладе D1 пока нет.');
      return;
    }
    set('node-time',n?.at?'Данные на '+time(n.at):'');
    if(n?.status!=='live'){
      set('node-summary',n?.status==='stopped'?'Движок сообщил об остановке.':'Сейчас нельзя подтвердить работу этого узла.');
      facts([]);
      set('node-note',n?.status==='stale'?'Последний сигнал устарел. Узел может продолжать работу автономно.':'Показания появятся при получении нового сигнала.');
      return;
    }
    set('node-summary',modes[n.mode]+' · '+num(n.workers)+' из '+num(n.ceiling)+'. Сейчас читают '+num(n.busy)+
      '. За минуту на денежные темы пришлось '+num(n.money)+' из '+num(n.rate)+' мольб.');
    facts([['За всё время',num(n.lifetime)],['Шагов обучения',num(n.steps)],
      ['Местных поправок',num(n.localChanges)],['С учётом '+(chosen==='mac'?'Linux':'Mac'),num(n.peerChanges)],
      ['С учётом плана D1',num(n.cloudChanges)+(n.readings?' · '+display(n.cloudChanges*100/n.readings,2)+'%':'')]]);
    rows.forEach(({fill,value},i)=>{
      fill.style.width=Math.min(100,n.weights[i]/75)+'%';
      value.textContent=pct(n.weights[i]/100);
    });
    set('node-note',(n.hint>=0?'Сейчас план усиливает тему «'+topicsByCode[n.hint]+'». ':'')+
      'Поправки и доля чтений с изменённым по плану D1 выбором считаются с запуска. Поправки могут пересекаться.');
  }
  function select(key){
    chosen=key;
    root.dataset.picked=key;
    for(const el of buttons)el.setAttribute('aria-pressed',String(el.dataset.pick===key));
    view.selected=key;detail();render();
  }
  for(const button of buttons)button.addEventListener('click',()=>select(button.dataset.pick));

  function machine(id,n){
    const live=n?.status==='live';
    $(id+'-health').toggleAttribute('data-fresh',live);
    set(id+'-health',live?(n.rate>0?'В работе':'Ждём чтений'):pending[n?.status]||'Нет связи');
    set(id+'-workers',live?num(n.workers):'—');
    set(id+'-rate',live?num(n.rate):'—');
    set(id+'-cpu','CPU '+(live&&n.cpu!==null?display(n.cpu,2)+'%':'—'));
    set(id+'-ram',live&&n.mib!==null?display(n.mib)+' МиБ':'RAM —');
  }
  function rhythm(v){
    const p=v?.phase;
    const reason={link:'Нужна связь двух узлов',clock:'Сверяем часы устройств',warming:'Собираем общую минуту'};
    set('phase-state',p?'60 с до '+time(p.end)+' · такт '+p.period+' с':reason[v?.reason]||'Нет свежих данных');
    for(const [k,q] of [['a',p?.aligned],['b',p?.control]]){
      set('phase-'+k,q?display(q.strength,3):'—');
      $('phase-'+k+'-bar').style.width=(q?100*q.strength:0)+'%';
    }
    set('phase-cross',p?(p.aligned.cross>0?'+':'')+display(p.aligned.cross,3):'—');
    set('phase-clock',v?.linked?'Погрешность часов до '+num(v.clockBound)+' мс':'');
    set('phase-sample',p?'В этой минуте с настройкой '+num(p.aligned.events)+' чтений, в контроле '+num(p.control.events)+'. Ритм с настройкой на Mac '+display(p.aligned.mac,3)+', на Linux '+display(p.aligned.linux,3)+'.':'');
  }
  const pulses={mac:0,linux:0,cloud:0};
  function update(next){
    const v=next?.network, c=next?.cloud, o=next?.orders;
    const current=next?.now||0;
    for(const id of ['mac','linux']){
      const a=v?.[id],b=data?.network?.[id];
      remember(id,a);
      machine(id,a);
      if(!current||a?.status!=='live')pulses[id]=0;
      else if(b?.status!=='live'||a.started!==b.started)
        pulses[id]=a.busy>0&&a.readings>0&&a.rate>0&&current-a.at<8000?current+8000:0;
      else if(a.readings>b.readings&&a.at>b.at)pulses[id]=current+10000;
    }
    const mac=v?.mac?.status==='live',linux=v?.linux?.status==='live';
    const used=c?.lastUsed>0&&current>=c.lastUsed&&current-c.lastUsed<9000;
    const intake=c?.fetched>0&&current>=c.fetched&&current-c.fetched<9000;
    const pulse=id=>pulses[id]>current?Math.min(1,.25+v[id].rate/6000):0;
    view={selected:chosen,mac,linux,linked:!!v?.linked,cloud:!!(used||intake),
      macPulse:pulse('mac'),linuxPulse:pulse('linux'),cloudPulse:intake||used?1:0};
    remember('cloud',o?{...o,started:o.since,at:current,remaining:c?.remaining}:null);
    data=next;
    set('mesh-link',v?.linked?'Обмен идёт':mac&&linux?'Проверяем связь':mac?'Виден Mac':linux?'Виден Linux':'Нет свежей связи');
    $('mesh-link').classList.toggle('off',!v?.linked);
    $('cloud-health').toggleAttribute('data-fresh',!!(used||intake));
    set('cloud-health',c?intake?'Новая партия':used?'Волна D1':c.mode==='ready'?'План готов':c.mode==='loading'?'Загрузка':'Локально':'Нет данных');
    set('cloud-share',o?.total?pct(100*o.cloud/o.total):'—');
    set('cloud-count',o?num(o.cloud)+' из '+num(o.total):'—');
    set('cloud-buffer',c?'В запасе '+num(c.remaining):'В запасе —');
    detail();rhythm(v);render();
    const nodes=[v?.mac,v?.linux].filter(x=>x?.status==='live');
    if(nodes.length)return {workers:nodes.reduce((s,n)=>s+n.workers,0),rate:nodes.reduce((s,n)=>s+n.rate,0)};
    return null;
  }
  return {update,pause(value){paused=value;render()}};
}
