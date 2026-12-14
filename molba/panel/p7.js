// Inside the existing project closure. Data is read only.
const panel7=(()=>{
  const rooms=['memory','p5','p4','pn','swarm','chronicle'];
  const main=$('temple');
  const clock7=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Minsk'});
  const format7=stamp=>stamp?clock7.format(new Date(stamp)):'—';
  const links=[...main.querySelectorAll('nav a'),...$('subnav7').querySelectorAll('a')];
  const modal=id=>{const d=$(id);if(!d.open)d.showModal()};
  const close=()=>document.querySelectorAll('dialog[open]').forEach(d=>d.close());
  function navigate(){
    const h=location.hash.slice(1),page=rooms.includes(h)?h:'temple';
    close();
    document.body.dataset.room=page;
    for(const name of rooms)$(name).hidden=name!==page;
    $('subnav7').hidden=!['p5','p4','pn'].includes(page);
    for(const a of links){
      const id=a.hash.slice(1),active=main.contains(a)&&['p4','pn'].includes(page)?'p5':page;
      if(active===id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
    }
    if(page!=='temple'&&reading)$('rhythm').click();
    if(page!=='temple'&&document.documentElement.classList.contains('cinema'))$('expand').click();
    for(const id of ['expand','motion'])$(id).hidden=id==='expand'?page!=='temple':!['swarm','temple'].includes(page);
    requestAnimationFrame(()=>{
      if(page==='temple')art?.resize();
      if(h==='reading')$('reading').scrollIntoView({block:'center',behavior:'instant'});
      else window.scrollTo({top:0,behavior:'instant'});
      window.dispatchEvent(new Event('resize'));
    });
  }
  window.addEventListener('hashchange',navigate);
  document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(a&&a.hash===location.hash){e.preventDefault();navigate()}});
  window.hramTargets=()=>art?.targets();
  const recent7=()=>(temple?.feed||[]).filter(e=>e.type==='rite'&&keys.has(e.actor)).slice().reverse();
  function pulse(){
    const jobs=temple?.city?.jobs||[],next=temple?.city?.next;
    const stale=!connected||Date.now()-(temple?.snapshotAt||Date.now())>100000;
    const current=jobs.length>0;
    const feed=recent7(),prev=feed[0];
    set('crystal-state7','Кристалл');
    set('crystal-text7',!temple?'Открыть волну':stale?'Последний снимок':current?'Читают · '+jobs.length:next?.at&&next.at>now()?'Волна в '+format7(next.at):prev?'Чтение в '+format7(prev.ts):'Текущая волна');
    if(!$('pulse7').open)return;
    set('pulse-phase7',stale?'Снимок города':current?'Волна · чтение':'Между волнами');
    set('busy7',temple?String(jobs.length):'—');set('next7',next?.ids?.length??'—');set('tempo7',temple?.tickSec?String(temple.tickSec).replace('.',',')+' с':'—');
    const list=$('wave-list7'),seen=new Set(),entries=[];
    for(const j of jobs)if(keys.has(j.id))entries.push([keys.get(j.id),j.rite||'Чтение','В работе']);
    for(const e of feed)entries.push([keys.get(e.actor),e.rite||'Формула',format7(e.ts)]);
    const sig=JSON.stringify(entries.slice(0,6));if(list.dataset.sig===sig)return;
    list.dataset.sig=sig;list.replaceChildren();
    for(const [i,label,when] of entries){
      if(seen.has(i)||!roster[i])continue;
      seen.add(i);
      const b=document.createElement('button'),c=document.createElement('canvas'),name=document.createElement('span'),meta=document.createElement('small');
      art?.portrait(c,i);name.textContent=roster[i].name;
      meta.textContent=label+' · '+when;name.append(meta);b.append(c,name);
      b.onclick=()=>{close();openPerson(i)};list.append(b);if(seen.size===3)break;
    }
    if(!seen.size)list.textContent='Ждём первые чтения';
    set('wave-label7',current?'Участники волны':'Последние чтения');
  }
  function showPulse(){modal('pulse7');pulse()}
  $('sky7').onclick=showPulse;
  $('help7').onclick=()=>{art?.portrait($('little7'),keys.get(recent7()[0]?.actor)??0);modal('how7')};
  $('latest7').onclick=()=>{close();openPerson(keys.get(recent7()[0]?.actor)??0)};
  $('house7').onclick=()=>{close();showClan(focusIndex)};
  $('stone7').onclick=()=>{close();showPulse()};
  $('who7').onclick=()=>modal('profile7');
  window.addEventListener('hram:crystal',showPulse);
  window.addEventListener('hram:empty',()=>{if(!sessionStorageHint){note('Выбери жителя, крышу дома или золотой кристалл.',3700);sessionStorageHint=true}});
  let sessionStorageHint=false;
  setInterval(()=>{if(!document.hidden&&document.body.dataset.room==='temple')pulse()},1100);
  function moon(phase){
    const ctx=$('luna7').getContext('2d');if(!ctx)return;
    const a=phase*Math.PI/180,R=34;
    ctx.clearRect(0,0,76,76);
    ctx.beginPath();ctx.arc(38,38,R,0,Math.PI*2);ctx.fillStyle='#243550';ctx.fill();
    ctx.fillStyle='#fce3ac';
    for(let y=-R;y<=R;y++){
      const half=Math.sqrt(R*R-y*y),start=phase<=180?half*Math.cos(a):-half,end=phase<=180?half:-half*Math.cos(a);
      ctx.fillRect(38+start,38+y,end-start,1.15);
    }
    ctx.strokeStyle='#ffdc9566';ctx.lineWidth=1.2;ctx.stroke();
  }
  function wheel(id){
    const svg=$('wheel7'),names=['Овен','Телец','Близнецы','Рак','Лев','Дева','Весы','Скорпион','Стрелец','Козерог','Водолей','Рыбы'];
    function add(tag,props,txt=''){
      const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [k,v] of Object.entries(props))el.setAttribute(k,v);
      if(txt)el.textContent=txt;svg.append(el);
    }
    svg.replaceChildren();
    for(const r of [42,54,81])add('circle',{cx:88,cy:88,r,fill:'none',stroke:'#bfa57457'});
    const pt=(n,r)=>[88+r*Math.sin(n*Math.PI/6),88-r*Math.cos(n*Math.PI/6)];
    names.forEach((s,i)=>{
      const [x,y]=pt(i,68),[x1,y1]=pt(i-.5,54),[x2,y2]=pt(i-.5,81);
      add('line',{x1,y1,x2,y2,stroke:'#bfa57457'});
      const on=[id.sun,id.moon,id.rising].includes(s);
      if(on)add('circle',{cx:x,cy:y,r:12,fill:'#efc375'});
      add('text',{x,y:y+5,'font-size':15,'text-anchor':'middle',fill:on?'#132037':'#bcc6d4'},String.fromCharCode(0x2648+i)+'\uFE0E');
    });
    add('text',{x:88,y:96,'text-anchor':'middle','font-size':31,'font-family':'Georgia, serif',fill:'#ffdb9d'},id.life);
    const [cx,cy]=pt(id.longitude/30-.5,48);
    add('circle',{cx,cy,r:4.1,fill:'#f9d588'});
  }
  let signature7='';
  document.addEventListener('hram:memory',e=>{
    const v=e.detail?.identity;
    if(!v||typeof v.name!=='string')return;
    const sig=JSON.stringify(v);if(signature7===sig)return;signature7=sig;
    set('name7',v.name);set('who-name7',v.name);set('who-place7',v.city+' · Моя карта');
    set('origin7',v.city+' · '+(v.verified?'Карта сверена':'Неполная карта'));
    for(const k of ['life','day','sun','moon','rising'])set(k+'7',v[k]||'—');
    if(Number.isFinite(v.phase)){moon(v.phase);set('phase7',Math.round(50-50*Math.cos(v.phase*Math.PI/180))+'%')}
    if(v.verified)wheel(v);
    set('source7',v.verified?'Число дня участвует в расчёте темпа. Положение Луны и знаки карты показаны для ориентира. Дата, время и место рождения хранятся на Mac.':'Нет полной сверки с картой рождения.');
  });
  let picked=0;
  document.addEventListener('hram:hours',e=>{
    const hours=e.detail?.plan?.hours?.filter(h=>h.end>Date.now()).slice(0,12);if(!hours?.length)return;
    const list=$('windows7'),was=list.contains(document.activeElement)?document.activeElement?.dataset.stamp:null;
    if(!hours.some(h=>h.start===picked))picked=hours[0].start;
    function label(h){
      set('hour7',h.planet+' · '+format7(h.start)+'–'+format7(h.end)+' · темп ×'+h.boost.toFixed(2).replace('.',','));
      for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.stamp===String(h.start)));
    }
    const sig=JSON.stringify(hours.map(h=>[h.start,h.boost,h.start<=Date.now()&&h.end>Date.now()]));
    if(sig===list.dataset.sig)return;
    list.dataset.sig=sig;
    list.replaceChildren(...hours.map(h=>{
      const b=document.createElement('button');b.type='button';b.dataset.stamp=h.start;
      b.style.setProperty('--bar',Math.round(6+Math.max(0,Math.min(2,h.boost-1))*8)+'px');
      b.textContent=format7(h.start).slice(0,2);
      b.title=h.planet+' · '+format7(h.start)+'–'+format7(h.end)+' · пауза '+(24/h.boost).toFixed(1)+' с';
      b.setAttribute('aria-label',b.title);if(h.start<=Date.now()&&h.end>Date.now())b.dataset.now='';
      b.onclick=()=>{picked=h.start;label(h)};return b;
    }));
    label(hours.find(h=>h.start===picked));if(was)[...list.children].find(x=>x.dataset.stamp===was)?.focus({preventScroll:true});
  });
  navigate();return {navigate,pulse};
})();
