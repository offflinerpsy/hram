// Offline fixture or read-only live page. Never operate a signed-in browser profile.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const crypto=require('node:crypto');
const {chromium,webkit}=require('playwright');
const [target,browserName]=process.argv.slice(2);
const live=target==='--live';
const base='http://127.0.0.1:7788';
const dst=path.join(process.env.BB_THREAD_STORAGE,'map-'+(live?'live':'stage')+'-'+browserName);
fs.mkdirSync(dst,{recursive:true,mode:0o700});
const result={live,browserName,issues:[],views:[],closed:false};
const snapshot=async(p)=>p.evaluate(()=>{
  const el=id=>document.getElementById(id);
  const text=id=>el(id).textContent;
  const box=el('network').getBoundingClientRect();
  const fields=['mac-workers','mac-rate','mac-cpu','mac-ram','linux-workers','linux-rate','linux-cpu','linux-ram',
    'mesh-link','phase-a','phase-b','phase-cross','cloud-share','cloud-count','node-name','node-time','node-summary','node-facts'];
  const selected=Array.from(document.querySelectorAll('[data-pick][aria-pressed=true]'),x=>x.dataset.pick);
  const bad=Array.from(el('network').querySelectorAll('button, b, strong, small, dd, em, span, dt'))
    .filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>x.id||x.textContent.slice(0,50));
  return {width:innerWidth,spill:document.documentElement.scrollWidth-innerWidth,
    tall:Math.round(box.height),selected,bad,...Object.fromEntries(fields.map(k=>[k,text(k)]))};
});
const hash=async p=>crypto.createHash('sha256').update(await p.locator('#atlas').evaluate(el=>el.toDataURL())).digest('hex');
const normalized=s=>Number(s.replace(/\s/g,'').replace(',','.').replace('%',''));
const shot=async(p,name)=>p.locator('#swarm .sky').screenshot({path:path.join(dst,name+'.png')});
async function run(){
  const {networkSnapshot}=await import('../panel/pulse.mjs');
  let browser,context,p,mode='live',snap,prior;
  const fixtureStart=Date.now()-840000;
  function sample(){
    const now=Date.now(), end=Math.floor(now/20000)*20000;
    const node=(site,count,rate)=>({site,v:1,at:now-1000,online:1,started:fixtureStart,
      peerAt:now-2000,workers:count,ceiling:count,mode:2,lifetime:1300405,busy:55,
      rate,money:site===1?2300:24500,focus:site===1?[600,500,500,450,250]:[7300,4300,5300,4250,3350],cpu:site===1?.82:1.51,mib:site===1?21.8:57.7,
      lag:4,steps:89+Math.floor(now/4000),weights:[2200,1300,1700,1300,1000],gain:.61,hint:0,hintAt:now-5000,
      windows:[[end,10000,site===1?4000:4700,0,2400,60,0]],readings:5000+Math.floor((now-fixtureStart-840000)/10),
      cycles:77090,localChanges:72,peerChanges:119,cloudChanges:481});
    const mac=node(1,1080,3411),linux=node(2,10000,32513);
    if(mode==='stale')linux.at=now-30000;
    const basic={now,network:networkSnapshot(mac,{at:now,errorMs:mode==='clock'?550:120,data:linux},now),
      status:'live',workers:1080,events_60s:3411,money_60s:2300,money_weight:75,focus:{windfall:600},
      cloud:{mode:'ready',remaining:63,completed:15,lastUsed:now-2000,fetched:now-20000,participants:60},
      orders:{since:now-700000,total:20,cloud:15,lastTick:120}};
    return basic;
  }
  try{
    const type={chromium,webkit}[browserName];
    browser=await type.launch({headless:true});
    context=await browser.newContext({viewport:{width:1280,height:900},hasTouch:true,
      reducedMotion:'no-preference',locale:'ru-RU',timezoneId:'Europe/Minsk'});
    p=await context.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror',e=>result.issues.push(e.message));
    p.on('request',r=>{if(!r.url().startsWith(base+'/')&&!r.url().startsWith('data:'))result.issues.push('external')});
    if(!live){
      const html=fs.readFileSync(path.join(target,'public/index.html'),'utf8');
      await p.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(u.origin!==base)return r.abort();
        if(u.pathname==='/')return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
        if(u.pathname==='/api/swarm')return r.fulfill({json:sample()});
        return r.fulfill({status:503,body:''});
      });
    }
    p.on('response',async r=>{
      if(r.url()===base+'/api/swarm'&&r.ok()){
        try{const q=await r.json();prior=snap;snap=q}catch{}
      }
    });
    await p.goto(base+'/#swarm',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>document.getElementById('phase-a').textContent!=='—',null,{timeout:live?100000:9000});
    const view=async()=>{
      const v=await snapshot(p);
      assert.equal(v.spill,0);assert.deepEqual(v.bad,[]);
      assert.equal(v.selected.length,1);
      const match=[snap,prior].filter(Boolean).some(s=>{
        if(!s.network.phase)return false;
        const f=s.network.phase;
        for(const id of ['mac','linux']){
          const a=s.network[id];
          for(const [k,key] of [['rate','rate'],['workers','workers']])
            if(normalized(v[id+'-'+k])!==a[key])return false;
          if(normalized(v[id+'-cpu'].slice(4))!==a.cpu||normalized(v[id+'-ram'].split(' ')[0])!==a.mib)return false;
        }
        return Math.abs(normalized(v['phase-a'])-f.aligned.strength)<.0006&&
          Math.abs(normalized(v['phase-b'])-f.control.strength)<.0006&&
          Math.abs(normalized(v['phase-cross'])-f.aligned.cross)<.0006&&
          Math.abs(normalized(v['cloud-share'])-s.orders.cloud*100/s.orders.total)<.051;
      });
      if(!match)console.log(JSON.stringify(v));
      assert(match,'panel figures must match the response that drove them');
      result.views.push(v);
    };
    const top=async()=>{await p.locator('#swarm').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await delay(200)};
    await top();
    await view();await delay(390);
    const before=await hash(p);
    const frames=new Set([before]);
    for(let i=0;i<12&&frames.size<4;i++){await delay(180);frames.add(await hash(p))}
    result.distinctFrames=frames.size;
    const second=frames.size>1?[...frames][1]:before;
    if(second===before){
      console.log(await p.evaluate(()=>({box:document.querySelector('#atlas').getBoundingClientRect().toJSON(),
        scrollY,hidden:document.hidden,reduced:matchMedia('(prefers-reduced-motion:reduce)').matches,
        paused:document.documentElement.classList.contains('paused'),location:location.hash})));
      await p.screenshot({path:path.join(dst,'static.png')});
    }
    assert(frames.size>=3,'animated sky');
    await p.locator('[data-pick=linux]').click();
    await p.locator('[data-pick=cloud]').focus();await p.keyboard.press('Enter');
    assert.deepEqual((await snapshot(p)).selected,['cloud']);
    await p.locator('#motion').click();await top();await delay(110);
    const paused=await hash(p);await delay(420);assert.equal(await hash(p),paused);
    await p.locator('#motion').click();await top();
    result.motion=true;
    for(const [width,height] of [[1280,900],[1920,1080],[768,980],[390,844],[320,780]]){
      await p.setViewportSize({width,height});await top();
      for(const id of ['linux','cloud','mac']){
        const btn=p.locator('[data-pick='+id+']');
        if(width<768)await btn.tap();else await btn.click();
        await delay(130);
        assert.deepEqual((await snapshot(p)).selected,[id]);
        await view();
        if(width===1280||width===390||id==='linux'){
          await p.screenshot({path:path.join(dst,id+'-'+width+'.png')});
        }
      }
      await shot(p,'sky-'+width);
    }
    await p.locator('#node-log-name').click();
    await p.waitForFunction(()=>document.querySelector('#node-history').textContent.includes('чтений'),null,{timeout:24000});
    result.trace=await p.locator('#node-history li').allTextContents();
    assert(result.trace.length>=1&&result.trace.length<=4);
    await p.locator('#node-log-name').click();
    await p.locator('.map-key summary').click();
    assert(await p.locator('.map-key').evaluate(el=>el.open));
    if(!live){
      mode='stale';
      await p.waitForFunction(()=>document.querySelector('#linux-workers').textContent==='—');
      assert.equal((await snapshot(p))['phase-a'],'—');
      assert.equal((await snapshot(p))['mac-workers'],'1 080');
      mode='clock';
      await p.waitForFunction(()=>document.querySelector('#phase-state').textContent.includes('часы'));
      assert.equal((await snapshot(p))['phase-a'],'—');
      mode='live';
      await p.waitForFunction(()=>document.querySelector('#phase-a').textContent!=='—');
      result.recovered=true;
      await p.emulateMedia({reducedMotion:'reduce'});await top();await delay(150);
      const still=await hash(p);await delay(300);assert.equal(await hash(p),still);
      result.reduced=true;
    }
    assert.deepEqual(result.issues,[]);
    result.passed=true;
  }finally{
    if(p)await p.close();
    if(context){assert.equal(context.pages().length,0);await context.close()}
    if(browser)await browser.close();
    result.closed=!browser?.isConnected();
    fs.writeFileSync(path.join(dst,'result.json'),JSON.stringify(result,null,2));
    console.log({browserName,passed:result.passed,views:result.views.length,closed:result.closed,issues:result.issues});
  }
}
run().catch(err=>{console.error(err);process.exitCode=1});
