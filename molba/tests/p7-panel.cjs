// Usage: NODE_PATH=/opt/homebrew/lib/node_modules node tests/p7-panel.cjs
// Headless regression of the local panel in clean browsers: desktop Chromium with a mouse and mobile WebKit
// with touch, CSS widths 360, 390, 430, 760, 761, 768, 1024, 1440. Nothing leaves the machine: fresh contexts,
// every request outside P7_URL is aborted, no signed-in profile. Prints numbers, check names and counts only.
//
//   P7_URL        panel under test (default http://127.0.0.1:7788/)
//   P7_OUT        folder for desktop.jpg / phone.jpg (default state/releases/p7-20261213/qa)
//   P7_MODE=shots only the first-screen screenshots, no checks (default folder: .../p7-20261213/before)
//   P7_JOBS       parallel views, default 4        P7_WIDTHS=360,390        P7_ENGINES=chromium,webkit
//
// The scene part reads window.hramTargets() (CSS px relative to canvas#temple-art) and taps what it returns:
// the crystal must open dialog#pulse7; a resident or a house roof must produce a visible reaction (a dialog
// that is not #pulse7, a name plate, or a change of the paused scene) and different targets must give different
// cards; a tap on an empty point must not change the zoom.
const fs=require('node:fs'),path=require('node:path');
const {chromium,webkit}=require('playwright');

const URL_=process.env.P7_URL||'http://127.0.0.1:7788/';
const ORIGIN=new URL(URL_).origin;
const MODE=process.env.P7_MODE==='shots'?'shots':'test';
const OUT=process.env.P7_OUT||path.join(__dirname,'..','state','releases','p7-20261213',MODE==='shots'?'before':'qa');
const JOBS=Math.max(1,parseInt(process.env.P7_JOBS||'4',10)||4);
const WIDTHS=(process.env.P7_WIDTHS||'360,390,430,760,761,768,1024,1440').split(',').map(Number).filter(Boolean);
const ENGINES=(process.env.P7_ENGINES||'chromium,webkit').split(',').filter(x=>x==='chromium'||x==='webkit');
const HEIGHTS={360:800,390:844,430:932,760:1024,761:1024,768:1024,1024:768,1440:940};
const TABS=['#memory','#p5','#swarm','#chronicle','#temple'];
const OFF_HOME=['memory','p5','p4','pn','swarm','chronicle'];
const STEP=4000;                       // no single action waits longer than this
const msg=e=>String(e&&e.message||e).split('\n')[0].slice(0,170);
const ok=(c,d)=>{if(!c)throw new Error(d)};
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// ------------------------------------------------------------------ in-page helpers, all under window.__p7
const HELPERS=()=>{
  const P=window.__p7=window.__p7||{};
  const canvas=()=>document.getElementById('temple-art');
  P.shot=()=>{const c=canvas();if(!c||!c.width||!c.height)return null;
    const w=Math.min(c.width,720),h=Math.max(1,Math.round(c.height*w/c.width));
    const o=document.createElement('canvas');o.width=w;o.height=h;
    const g=o.getContext('2d',{willReadFrequently:true});
    try{g.drawImage(c,0,0,w,h);return g.getImageData(0,0,w,h)}catch(e){return null}};
  P.diff=(a,b)=>{if(!a||!b||a.width!==b.width||a.height!==b.height)return -1;
    const x=a.data,y=b.data;let n=0;
    for(let i=0;i<x.length;i+=4)if(Math.abs(x[i]-y[i])+Math.abs(x[i+1]-y[i+1])+Math.abs(x[i+2]-y[i+2])>60)n++;
    return n};
  P.state=()=>{const open=[...document.querySelectorAll('dialog[open]')].map(d=>d.id||'?');
    const tip=document.getElementById('target');const plate=tip&&!tip.hidden?(tip.textContent||'').trim():'';
    let text='';
    for(const d of document.querySelectorAll('dialog[open]')){if((P.open||[]).includes(d.id))continue;
      const h=d.querySelector('h1,h2,h3');text=(h?h.textContent:(d.getAttribute('aria-label')||'')).trim();if(text)break}
    const z=document.getElementById('zoom-reset');const m=z&&/(\d+(?:\.\d+)?)\s*%/.exec(z.textContent||'');
    const f=document.getElementById('frame');const c=canvas();
    return {open,plate:plate.length,text,zoom:m?+m[1]:null,close:!!(f&&f.classList.contains('close')),cursor:c?c.style.cursor:''}};
  P.close=()=>{for(const d of document.querySelectorAll('dialog[open]')){try{d.close()}catch(e){/* already closed */}}P.open=[]};
};

// ------------------------------------------------------------------ actions and probes
async function press(mobile,locator){
  let last=null;
  for(let i=0;i<3;i++){const l=locator.nth(i);if(!await l.count())break;
    try{if(!await l.isVisible())continue;return await (mobile?l.tap({timeout:STEP}):l.click({timeout:STEP}))}catch(e){last=e}}
  throw last||new Error('nothing to press');
}
const settle=async(read,tries=12,gap=90)=>{     // the reading holds still for two turns in a row
  let last=null,same=0;
  for(let i=0;i<tries;i++){const v=await read();if(v===last){if(++same>=2)return v}else same=0;last=v;await sleep(gap)}
  return last;
};
const probe=page=>page.evaluate(()=>({spill:document.documentElement.scrollWidth-innerWidth,
  sticking:[...document.querySelectorAll('body *')].filter(x=>{if(!(x.getBoundingClientRect().right>innerWidth+1&&x.clientWidth>0))return false;
    for(let a=x.parentElement;a;a=a.parentElement){const o=getComputedStyle(a).overflowX;if(o==='auto'||o==='scroll'||o==='hidden'||o==='clip')return false}
    return true}).length}));
const overflow=(p,label)=>{ok(p.spill<=0,label+': horizontal scroll ('+p.spill+' px)');ok(p.sticking===0,label+': '+p.sticking+' element(s) stick out')};
const sectionTop=(page,sel)=>page.evaluate(s=>{const e=document.querySelector(s);if(!e)return null;
  const b=e.getBoundingClientRect();const cs=getComputedStyle(e);
  return {top:Math.round(b.top),bottom:Math.round(b.bottom),visible:e.getClientRects().length>0&&cs.visibility!=='hidden'&&cs.display!=='none'}},sel);
const inView=async(page,tab,height)=>{          // the section is on screen and stays there for two turns (max 3 s)
  let last=null,holds=0;
  for(let i=0;i<30;i++){const s=await sectionTop(page,tab);
    if(s&&s.visible&&s.top<=height*0.5&&s.bottom>0){if(++holds>=2)return s}else holds=0;
    last=s;await sleep(100)}
  return last;
};
const shownSections=page=>page.evaluate(ids=>ids.filter(id=>{const e=document.getElementById(id);if(!e)return false;
  const b=e.getBoundingClientRect();const cs=getComputedStyle(e);return b.width>0&&b.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'}),OFF_HOME);
async function jpeg(page,file){                     // reduced shot: CSS pixels, the first quality that fits 220 KB
  let buf=await page.screenshot({type:'jpeg',quality:72,scale:'css'});
  for(const q of [55,40]){if(buf.length<=220*1024)break;buf=await page.screenshot({type:'jpeg',quality:q,scale:'css'})}
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,buf);return buf.length;
}

// ------------------------------------------------------------------ home
async function homeChecks(page,res){
  const h=await page.evaluate(ids=>{const vis=e=>{if(!e)return false;if(!e.getClientRects().length)return false;
      const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'};
    const text=document.body.innerText||'';
    const tokens=text.match(/\bАлекс[а-яё]*/gi)||[];
    const full=/^Алексе(?:й|я|ю|ем|е|и|ев|ям|ями|ях)$/;                 // every case of Алексей, nothing shorter
    const toTab=a=>ids.includes(a.getAttribute('href').slice(1));
    const links=[...document.querySelectorAll('a[href^="#"]')].filter(a=>toTab(a)&&vis(a));
    const lists=[...document.querySelectorAll('ul,ol,nav,[role="list"],[role="navigation"],[role="tablist"]')]
      .filter(l=>!l.closest('header')&&vis(l)&&[...l.querySelectorAll('a[href^="#"]')].filter(a=>toTab(a)&&vis(a)).length>=2).length;
    const sections=[...document.querySelectorAll('main section, main > div')].filter(vis).map(e=>e.id?'#'+e.id:'.'+String(e.className).split(' ')[0]);
    return {title:document.title||'',brand:((document.querySelector('header a.brand, header a[href="#temple"]')||{}).textContent||''),
      h1:((document.querySelector('h1')||{}).textContent||'').trim().length,
      vista:vis(document.querySelector('.vista')),reading:vis(document.getElementById('reading')),
      name:(text.match(/Алексей/g)||[]).length,short:tokens.filter(t=>!full.test(t)).length,
      vocab:[/мольб/i,/молитв/i,/церк/i].filter(r=>r.test(text)).length,
      shown:ids.filter(id=>vis(document.getElementById(id))),links:links.filter(a=>!a.closest('header')).length,lists,sections}},
    OFF_HOME);
  res.info.homeSections=h.sections.length;res.info.name=h.name;res.info.homeLinks=h.links;
  ok(/Храм/.test(h.title),'title does not name Храм');
  ok(/Храм/.test(h.brand),'header brand does not name Храм');
  ok(h.h1>0,'no h1 on the home');
  ok(h.name>=1,'the name Алексей is not on the home');
  ok(h.short===0,'short name instead of Алексей: '+h.short+' place(s)');
  ok(h.vocab===0,'old vocabulary on the home: '+h.vocab+' group(s)');
  ok(h.vista&&h.reading,'.vista and #reading are not both visible on the home');
  ok(h.shown.length===0,'sections shown on the home: '+h.shown.join(' '));
  ok(h.lists===0,'a list of section links is shown outside the header ('+h.lists+')');
  overflow(await probe(page),'home');
}

// ------------------------------------------------------------------ tabs
async function navChecks(page,mobile,height,res){
  for(const tab of TABS){
    try{
      const link=page.locator('header a[href="'+tab+'"]');
      ok(await link.count()>=1,'no header link to '+tab);
      await press(mobile,link);
      await page.waitForFunction(t=>location.hash===t,tab,{timeout:STEP});
      const s=await inView(page,tab,height);
      ok(s&&s.visible,tab+' is not shown after its header link');
      ok(s.top<=height*0.5&&s.bottom>0,tab+' is not in view (top '+s.top+')');
      ok((await probe(page)).spill<=0,tab+': horizontal scroll');
      if(tab==='#temple')ok((await shownSections(page)).length===0,'sections still shown after returning home');
      res.info.tabs=(res.info.tabs||0)+1;
    }catch(e){res.failed.push({check:'nav '+tab,detail:msg(e)})}
    if(tab==='#memory'){try{await memoryChecks(page,mobile,res)}catch(e){res.failed.push({check:'memory search and filters',detail:msg(e)})}}
    if(tab==='#swarm'){try{await swarmChecks(page,mobile,res)}catch(e){res.failed.push({check:'swarm interactivity',detail:msg(e)})}}
  }
}

async function memoryChecks(page,mobile,res){
  const input=page.locator('#p6-q, #memory input[type="search"], #memory input[type="text"], #memory input:not([type])').first();
  ok(await input.count()&&await input.isVisible(),'no visible search field in #memory');
  const type=async v=>{await input.fill(v,{timeout:STEP})};
  const count=sel=>page.evaluate(s=>{const l=document.querySelector(s);return l?[...l.querySelectorAll('li,tr')].filter(e=>e.getClientRects().length>0).length:-1},sel);
  const cands=await page.evaluate(()=>[...document.querySelectorAll('#memory ul, #memory ol, #memory tbody, #memory [role="list"]')]
    .map((l,i)=>{l.setAttribute('data-p7-list',String(i));return {sel:'[data-p7-list="'+i+'"]',items:l.querySelectorAll('li,tr').length}}).filter(x=>x.items>0));
  const total=async()=>{let n=0;for(const c of cands)n+=await count(c.sel);return n};
  ok(cands.length>=1,'no lists in #memory');
  const before=[];for(const c of cands)before.push(await count(c.sel));
  await type('zzqxv');await settle(total,10,70);
  let best=-1,drop=0,after=0;
  for(let i=0;i<cands.length;i++){const n=await count(cands[i].sel);if(before[i]-n>drop){drop=before[i]-n;best=i;after=n}}
  ok(best>=0,'search filters nothing in #memory');
  const R=cands[best].sel,base=before[best];                       // the list that answers to the search
  ok(after<base,'search does not narrow the list ('+after+' of '+base+')');
  await type('');ok(Math.abs((await settle(()=>count(R)))-base)<=1,'cleared search does not restore the list');
  const word=await page.evaluate(s=>{const l=document.querySelector(s);const t=((l&&l.querySelector('li,tr'))||{}).textContent||'';
    return (t.match(/[A-Za-zА-Яа-яЁё]{5,}/g)||[])[0]||''},R);
  ok(word.length>=5,'no word to search in the first result');
  await type(word);
  const found=await settle(()=>count(R));
  ok(found>=1&&found<=base+1,'search for its own word gives '+found+' of '+base);
  const all=await page.evaluate(([s,w])=>[...document.querySelector(s).querySelectorAll('li,tr')].filter(e=>e.getClientRects().length>0)
    .every(e=>(e.textContent||'').toLowerCase().includes(w.toLowerCase())),[R,word]);
  ok(all,'a result without the search word');
  await type('');await settle(()=>count(R));
  // filters: a pressed button or a chosen option keeps or narrows the list; the stream may add one row meanwhile.
  // Buttons are found again by their own label after every tap: the page may redraw a group.
  const snapshot=()=>page.evaluate(()=>{const seen=new Map();const out=[];
    for(const b of document.querySelectorAll('#memory button[aria-pressed]')){if(!b.getClientRects().length)continue;
      const p=b.parentElement;if(!seen.has(p))seen.set(p,seen.size);
      out.push({g:seen.get(p),key:((b.textContent||'').trim()||b.getAttribute('aria-label')||'')})}
    return out});
  const mark=key=>page.evaluate(k=>{let done=false;
    for(const b of document.querySelectorAll('#memory button[aria-pressed]')){b.removeAttribute('data-p7-press');
      if(!done&&b.getClientRects().length&&((b.textContent||'').trim()||b.getAttribute('aria-label')||'')===k){b.setAttribute('data-p7-press','1');done=true}}
    return done},key);
  const isPressed=key=>page.evaluate(k=>[...document.querySelectorAll('#memory button[aria-pressed="true"]')]
    .some(b=>((b.textContent||'').trim()||b.getAttribute('aria-label')||'')===k),key);
  const button=page.locator('#memory button[data-p7-press]');
  let narrowed=0,snap=await snapshot();
  ok(snap.length>=2,'no filter buttons in #memory');
  const groups=[...new Set(snap.filter(b=>b.key).map(b=>b.g))];
  for(const g of groups){
    const items=snap.filter(b=>b.g===g);
    for(const b of items.slice(1,3)){
      if(!(await mark(b.key)))continue;
      await press(mobile,button);
      ok(await isPressed(b.key),'filter is not pressed after a tap');
      const c=await settle(()=>count(R));if(c<base)narrowed++;ok(c<=base+1,'filter adds rows ('+c+' of '+base+')');
    }
    const first=items[0];if(first&&await mark(first.key))await press(mobile,button);
    snap=await snapshot();
  }
  await settle(()=>count(R));
  const selects=page.locator('#memory select');
  for(let i=0;i<Math.min(await selects.count(),2);i++){const s=selects.nth(i);if(await s.locator('option').count()<2)continue;
    await s.selectOption({index:1});const c=await settle(()=>count(R));if(c<base)narrowed++;ok(c<=base+1,'select adds rows ('+c+' of '+base+')');
    await s.selectOption({index:0})}
  ok(narrowed>0,'no filter or select narrows the list');
  res.info.memory={base,groups:groups.length};
}

async function swarmChecks(page,mobile,res){
  let picks=page.locator('#swarm [data-pick]');
  if(!await picks.count())picks=page.locator('#swarm button[aria-pressed]');
  const n=await picks.count();
  ok(n>=2,'#swarm has no choice of nodes');
  const snap=()=>page.evaluate(()=>{const net=document.getElementById('network');
    const head=document.querySelector('#swarm #node-name, #swarm #station h3, #swarm h3');const body=document.querySelector('#swarm #station')||document.getElementById('swarm');
    return [net?net.getAttribute('data-picked'):'',head?head.textContent:'',body?body.innerText.length:0].join('|')});
  const seen=new Set();
  for(let i=0;i<Math.min(n,3);i++){
    await press(mobile,picks.nth(i));await page.waitForTimeout(220);
    ok(await picks.nth(i).getAttribute('aria-pressed')==='true','node choice is not pressed after a tap');
    seen.add(await snap());
  }
  ok(seen.size>=2,'#swarm content does not change with the node choice');
  res.info.swarmChoices=Math.min(n,3);
}

// ------------------------------------------------------------------ scene
async function canvasChecks(page,mobile,height,res){
  const motion=page.locator('#motion');
  const isPaused=()=>page.evaluate(()=>document.documentElement.classList.contains('paused'));
  const wasPaused=await isPaused();let pausedNow=wasPaused;
  if(!wasPaused&&await motion.count()&&await motion.first().isVisible()){await press(mobile,motion.first());pausedNow=await isPaused()}
  await page.evaluate(HELPERS);
  try{
    await page.locator('#temple-art').scrollIntoViewIfNeeded({timeout:STEP});
    ok(await page.evaluate(()=>typeof window.hramTargets==='function'),'window.hramTargets is not a function');
    const targets=async()=>{const t=await page.evaluate(()=>window.hramTargets());
      if(!t||typeof t!=='object')return null;
      const list=a=>Array.isArray(a)?a.filter(p=>p&&finite(p.x)&&finite(p.y)):a||[];
      return {crystal:t.crystal&&finite(t.crystal.x)&&finite(t.crystal.y)?t.crystal:null,people:list(t.people),houses:list(t.houses)}};
    const level=async()=>{const s=await page.evaluate(()=>window.__p7.state());return s.zoom!==null?{pct:s.zoom}:{close:s.close}};
    const same=(a,b)=>a.pct!==undefined&&b.pct!==undefined?Math.abs(a.pct-b.pct)<0.01:a.close===b.close;
    const more=(a,b)=>a.pct!==undefined&&b.pct!==undefined?a.pct>b.pct:!b.close&&a.close;
    const less=(a,b)=>a.pct!==undefined&&b.pct!==undefined?a.pct<b.pct:b.close&&!a.close;
    const zoom=async name=>{const b=page.locator(name);ok(await b.count()===1,'no single button '+name);await press(mobile,b);await page.waitForTimeout(260)};
    const open=async()=>(await page.evaluate(()=>window.__p7.state())).open;
    const t=await targets();
    ok(t,'window.hramTargets() gives nothing');
    ok(t.crystal,'hramTargets().crystal is missing');
    ok(t.people.length>=1&&t.houses.length>=1,'hramTargets() lists '+t.people.length+' people and '+t.houses.length+' houses');
    ok(new Set(t.people.map(p=>p.index)).size===t.people.length,'people indexes repeat');
    ok(new Set(t.houses.map(h=>h.index)).size===t.houses.length,'house indexes repeat');
    res.info.targets=t.people.length+'+'+t.houses.length;
    const floor=await page.evaluate(async()=>{const P=window.__p7;const a=P.shot();await new Promise(r=>setTimeout(r,220));return P.diff(a,P.shot())});
    const thr=Math.max(14,4*Math.max(0,floor));
    const level0=await level();
    // one tap on a scene point; the scene is paused, so any change belongs to the tap
    const hit=async(x,y)=>{
      const box=await page.locator('#temple-art').boundingBox();
      const pre=await page.evaluate(({x,y})=>{const P=window.__p7;const c=document.getElementById('temple-art');const b=c.getBoundingClientRect();
        const inside=x>=1&&y>=1&&x<b.width-1&&y<b.height-1;
        const top=inside&&document.elementFromPoint(b.left+x,b.top+y)===c;
        P.open=P.state().open;P.pre=P.shot();return {top,open:P.open.slice()}},{x,y});
      if(!pre.top)return {skipped:'covered'};
      let hover=null;
      if(!mobile){await page.mouse.move(box.x+x,box.y+y,{steps:3});await page.waitForTimeout(140);
        hover=await page.evaluate(()=>{const P=window.__p7;const s=P.state();P.hoverShot=P.shot();return s})}
      if(mobile)await page.touchscreen.tap(box.x+x,box.y+y);else await page.mouse.click(box.x+x,box.y+y);
      await page.waitForTimeout(360);
      const post=await page.evaluate(m=>{const P=window.__p7;const s=P.state();const now=P.shot();
        const byHover=P.hoverShot?P.diff(P.hoverShot,now):-1,byPre=P.pre?P.diff(P.pre,now):-1;return {...s,diff:m?byPre:(byHover>=0?byHover:byPre)}},mobile);
      const opened=post.open.filter(id=>!pre.open.includes(id));
      const named=(post.text&&!(hover&&hover.text))||(post.plate&&!(hover&&hover.plate));
      const r={kind:opened.length?'dialog':named?'text':post.diff>thr?'pixels':'none',opened,text:post.text,
        diff:post.diff,hover:!!(post.plate||(hover&&(hover.plate||hover.cursor==='pointer')))};
      await page.evaluate(()=>window.__p7.close());
      await page.keyboard.press('Escape').catch(()=>{});
      await page.waitForTimeout(160);
      if(!same(await level(),level0))await zoom('#zoom-reset');
      return r;
    };
    const order=(list,limit)=>{const out=[];const step=Math.max(1,Math.floor(list.length/limit));
      for(let i=0;i<list.length;i+=step)out.push(list[i]);
      return out.concat(list.filter(p=>!out.includes(p)))};
    try{                                             // zoom buttons
      const z0=await level();await zoom('#zoom-in');const z1=await level();
      ok(more(z1,z0),'zoom-in does not change the zoom');
      await zoom('#zoom-out');const z2=await level();ok(less(z2,z1),'zoom-out does not change the zoom');
      await zoom('#zoom-reset');const z3=await level();ok(same(z3,z0),'zoom-reset does not restore the zoom');
      res.info.zoom=[z0,z1,z2,z3].map(z=>z.pct!==undefined?z.pct:z.close?'close':'base').join(' ');
    }catch(e){res.failed.push({check:'zoom buttons',detail:msg(e)});await zoom('#zoom-reset').catch(()=>{})}
    try{                                             // empty tap
      const e=await page.evaluate(()=>{const c=document.getElementById('temple-art');const b=c.getBoundingClientRect();
        const all=[];const T=window.hramTargets();
        if(T.crystal)all.push(T.crystal);for(const p of T.people||[])all.push(p);for(const h of T.houses||[])all.push(h);
        let best=null;
        for(let y=6;y<b.height-6;y+=8)for(let x=6;x<b.width-6;x+=8){
          if(document.elementFromPoint(b.left+x,b.top+y)!==c)continue;
          let d=1e9;for(const p of all)d=Math.min(d,Math.hypot(p.x-x,p.y-y));
          if(!best||d>best.d)best={x,y,d}}
        return best});
      ok(e&&e.d>=24,'no free point on the scene');
      const r=await hit(e.x,e.y);
      ok(same(await level(),level0),'an empty tap changes the zoom');
      ok(r.kind!=='dialog','an empty tap opens a dialog');
      res.info.emptyTap=Math.round(e.d)+'px';
    }catch(e){res.failed.push({check:'empty tap',detail:msg(e)})}
    try{                                             // crystal
      const r=await hit(t.crystal.x,t.crystal.y);
      ok(!r.skipped,'the crystal is covered by another element');
      ok(r.opened.includes('pulse7'),'crystal tap does not open dialog#pulse7 (opened '+r.opened.length+')');
      ok(!(await open()).includes('pulse7'),'dialog#pulse7 does not close');
      await zoom('#zoom-in');
      const c=(await targets()).crystal;
      if(c){const r2=await hit(c.x,c.y);
        if(r2.skipped)res.info.crystalZoomed='covered';
        else{ok(r2.opened.includes('pulse7'),'crystal tap misses after zoom-in (opened '+r2.opened.length+')');res.info.crystalZoomed='ok'}}
    }catch(e){res.failed.push({check:'crystal tap',detail:msg(e)});await zoom('#zoom-reset').catch(()=>{})}
    for(const [name,list] of [['people',t.people],['houses',t.houses]]){
      const rows=[];
      for(const p of order(list,3)){
        if(rows.filter(r=>!r.skipped).length>=3)break;
        const key=name==='people'?'people':'houses';
        const q=((await targets())||t)[key].find(x=>x.index===p.index);
        if(!q)continue;
        try{rows.push({index:p.index,...await hit(q.x,q.y)})}catch(e){rows.push({index:p.index,kind:'error',detail:msg(e)})}
      }
      const tried=rows.filter(r=>!r.skipped);
      res.info[name]={tried:tried.length,covered:rows.length-tried.length,kinds:tried.map(r=>r.kind).join(','),
        dialogs:[...new Set(tried.flatMap(r=>r.opened))].join(',')};
      try{
        ok(tried.length>=1,'every '+name+' target is covered by another element');
        const silent=tried.filter(r=>r.kind==='none'||r.kind==='error');
        ok(silent.length===0,name+' taps without a reaction: '+silent.length+' of '+tried.length);
        ok(!tried.some(r=>r.opened.includes('pulse7')),name+' tap opens dialog#pulse7');
        const texts=tried.map(r=>r.text).filter(Boolean);
        if(texts.length>=2){ok(new Set(texts).size===texts.length,name+': different targets give the same card');res.info[name].cards='distinct'}
        else res.info[name].cards=texts.length?'one text':'no text';
      }catch(e){res.failed.push({check:name+' taps',detail:msg(e)})}
    }
  }catch(e){res.failed.push({check:'scene',detail:msg(e)})}
  finally{if(!wasPaused&&pausedNow)await press(mobile,motion.first()).catch(()=>{})}
}

// ------------------------------------------------------------------ one view
async function view(engine,width){
  const mobile=engine==='webkit',height=HEIGHTS[width]||900,started=Date.now();
  const res={engine,width,height,input:mobile?'touch':'mouse',ok:false,passed:0,failed:[],info:{}};
  const browser=await (mobile?webkit:chromium).launch({timeout:20000});
  let context=null;
  const watchdog=setTimeout(()=>{res.failed.push({check:'watchdog',detail:'view exceeded 90 s'});browser.close().catch(()=>{})},90000);
  const check=async(name,fn)=>{try{await fn();res.passed++}catch(e){res.failed.push({check:name,detail:msg(e)})}};
  try{
    context=await browser.newContext(mobile?{viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:width<=430?3:2}
      :{viewport:{width,height}});
    let blocked=0;
    await context.route('**/*',route=>{const u=new URL(route.request().url());
      if(u.origin===ORIGIN||u.protocol==='data:'||u.protocol==='about:'||u.protocol==='blob:')return route.continue();
      blocked++;return route.abort()});
    const page=await context.newPage();page.setDefaultTimeout(STEP);
    let jsErrors=0,consoleErrors=0;
    page.on('pageerror',()=>{jsErrors++});
    page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))consoleErrors++});
    await page.goto(URL_,{waitUntil:'load',timeout:15000});
    // the swarm counter and the first drawing
    const counter=await page.waitForFunction(()=>{const e=document.getElementById('voices')||document.querySelector('.measure strong, [data-swarm-count]');
      return !!e&&/\d/.test(e.textContent||'')},null,{timeout:20000}).then(()=>true,()=>false);
    await page.waitForTimeout(1300);
    res.info.counter=counter;res.info.blocked=blocked;
    if((engine==='chromium'&&width===1440)||(mobile&&width===390)){
      res.info.shot=await jpeg(page,path.join(OUT,mobile?'phone.jpg':'desktop.jpg'));
    }
    if(MODE==='shots'){res.ok=counter;return res}
    await check('load',async()=>ok(counter,'the swarm counter shows no number'));
    await check('home',()=>homeChecks(page,res));
    await check('tabs',()=>navChecks(page,mobile,height,res));
    await check('scene',()=>canvasChecks(page,mobile,height,res));
    await check('layout after use',async()=>{await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(200);overflow(await probe(page),'end')});
    await check('no JS errors',async()=>{ok(jsErrors===0,jsErrors+' uncaught JS error(s)');ok(consoleErrors===0,consoleErrors+' console error(s)')});
    res.info.jsErrors=jsErrors;res.info.consoleErrors=consoleErrors;res.ok=res.failed.length===0;
  }catch(e){res.failed.push({check:'view',detail:msg(e)})}
  finally{clearTimeout(watchdog);if(context)await context.close().catch(()=>{});await browser.close().catch(()=>{})}
  res.info.seconds=Math.round((Date.now()-started)/100)/10;
  return res;
}

// ------------------------------------------------------------------ runner
(async()=>{
  let views=[];
  for(const width of WIDTHS)for(const engine of ENGINES)views.push([engine,width]);
  if(MODE==='shots')views=views.filter(([engine,width])=>(engine==='chromium'&&width===1440)||(engine==='webkit'&&width===390));
  const results=[];let next=0;
  const worker=async()=>{while(next<views.length){const [engine,width]=views[next++];results.push(await view(engine,width))}};
  await Promise.all(Array.from({length:Math.min(JOBS,views.length)},worker));
  results.sort((a,b)=>a.width-b.width||(a.engine<b.engine?-1:1));
  const summary={ok:results.every(r=>r.ok),mode:MODE,url:URL_,out:OUT,
    views:results.map(r=>MODE==='shots'?{engine:r.engine,width:r.width,height:r.height,ok:r.ok,counter:r.info.counter,
      bytes:r.info.shot,failed:r.failed}:r)};
  console.log(JSON.stringify(summary,null,1));
  process.exit(summary.ok?0:1);
})();
