// Usage: NODE_PATH=$(npm root -g) BB_THREAD_STORAGE=/private/path node tests/panel.cjs /path/to/checked/build
// --live talks only to the existing local, read-only temple. All inputs and browsers are ephemeral.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),http=require('node:http');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const crypto=require('node:crypto');
const {chromium,webkit}=require('playwright');
const live=process.argv[2]==='--live', name=process.argv[3]||'chromium';
const base=process.env.BB_THREAD_STORAGE;
const dest=path.join(base,(live?'city-live-':'city-stage-')+name);
fs.mkdirSync(dest,{recursive:true,mode:0o700});
const results={live,browser:name,frames:[],actions:[],problems:[],closed:false};
const shot=(p,n)=>p.screenshot({path:path.join(dest,n+'.png')});
async function randomPort(){
  const server=http.createServer().listen(0,'127.0.0.1');await once(server,'listening');
  const p=server.address().port;await new Promise(resolve=>server.close(resolve));return p;
}
async function fixture(){
  const port=await randomPort();
  const model=http.createServer((req,res)=>{
    req.resume();
    setTimeout(()=>res.end(JSON.stringify({response:'Пусть я замечу неожиданный доход, как первый свет в окне на заре.'})),450);
  });
  model.listen(0,'127.0.0.1');await once(model,'listening');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'temple-pw-')),dir=path.join(tmp,'electronic-church');
  const src=path.resolve(process.argv[2]),state=path.join(tmp,'molba','state');
  fs.mkdirSync(state,{recursive:true});
  fs.mkdirSync(path.join(dir,'public'),{recursive:true});
  for (const f of ['server.mjs','pulse.mjs','telemetry.mjs','learning.mjs','city.mjs','conductor.mjs','public/index.html'])fs.copyFileSync(path.join(src,f),path.join(dir,f));
  const config=JSON.parse(fs.readFileSync(path.join(src,'liturgy.json')));
  config.oracle.mode='continuous'; // local stub exercises inference, independent of host pressure
  config.oracle.url='http://127.0.0.1:'+model.address().port;
  config.rites=config.rites.filter(r=>r.topic==='windfall');
  config.resonance={tickSec:1.3,waveSize:4};
  fs.writeFileSync(path.join(dir,'liturgy.json'),JSON.stringify(config));
  const file=path.join(state,'swarm.json');
  let unavailable=false;
  function pulse(){
    const snap={running:true,workers:135,total_events:27010,total_cycles:374099,events_60s:400,
      money_60s:305,money_weight:75,focus:{windfall:100,business_offer:80,money_surprise:50,reserve:40,debt_relief:35},
      learned:0,learned_uses:0,ceiling:1080,growth:'growing',growth_steps:1,interval:30,corpus_size:96,
      running_now:40,resting_now:95,updated_at:Date.now()/1000-(unavailable?70:0)};
    fs.writeFileSync(file+'.new',JSON.stringify(snap));fs.renameSync(file+'.new',file);
  }
  pulse();const timer=setInterval(pulse,2000);
  const proc=spawn(process.execPath,['server.mjs'],{cwd:dir,env:{CHURCH_HOST:'127.0.0.1',CHURCH_PORT:String(port)}});
  proc.stderr.on('data',d=>results.problems.push(d.toString().slice(0,250)));
  const url='http://127.0.0.1:'+port;
  const cleanup=async()=>{
    clearInterval(timer);
    if(proc.exitCode===null&&proc.signalCode===null){const exited=once(proc,'exit');proc.kill('SIGTERM');await exited}
    model.closeAllConnections();model.close();fs.rmSync(tmp,{recursive:true,force:true});
  };
  for(let i=0;i<70;i++){
    try{const response=await fetch(url+'/api/state');if(response.ok)return {url,cleanup,stale:value=>{unavailable=value;pulse()}}}catch{}
    if(proc.exitCode!==null)break;
    await delay(80);
  }
  await cleanup();throw Error('Stage unavailable');
}
async function run(){
  const f=live?{url:'http://127.0.0.1:7788',cleanup:async()=>{}}:await fixture();
  let browser,context,page;
  try{
    browser=await (name==='webkit'?webkit:chromium).launch({headless:true});
    context=await browser.newContext({viewport:{width:1280,height:900},locale:'ru-RU',timezoneId:'Europe/Minsk'});
    page=await context.newPage();
    const p=page;
    p.setDefaultTimeout(8500);
    p.on('pageerror',e=>results.problems.push(e.message));
    p.on('request',req=>{if(!req.url().startsWith(f.url+'/')&&!req.url().startsWith('data:'))results.problems.push('Unexpected external request')});
    const log=msg=>{results.actions.push(msg);console.log(msg)};
    const text=sel=>p.locator(sel).textContent();
    const button=selector=>p.locator(selector).click();
    const frameHash=async()=>crypto.createHash('sha256').update(await p.locator('canvas#temple-art').evaluate(el=>el.toDataURL())).digest('hex');
    const wait=expression=>p.waitForFunction(expression);
    const liveCheck=async()=>{await wait(()=>document.querySelector('#connection.live')&&document.querySelector('#voices').textContent!=='—')};
    const layout=async(width,height)=>{
      await p.setViewportSize({width,height});await delay(450);
      const sizes=await p.evaluate(()=>({spill:document.documentElement.scrollWidth-innerWidth,
        bottom:Math.round(document.querySelector('#frame').getBoundingClientRect().bottom),
        bar:Math.round(document.querySelector('.scenebar').getBoundingClientRect().top),
        art:document.getElementById('temple-art').width,buttons:document.querySelectorAll('header button').length}));
      results.frames.push({width,height,...sizes});
      await shot(p,'home-'+width);
      assert.equal(sizes.spill,0,'horizontal spill '+width);
    };
    await p.goto(f.url,{waitUntil:'domcontentloaded'});await liveCheck();
    await wait(()=>document.querySelector('#connection').textContent==='В эфире');
    for(const [w,h] of [[1280,900],[1920,1080],[768,1024],[320,680],[390,844]])await layout(w,h);
    log('Live source, financial landing and responsive widths');
    assert.equal(await text('#call-title'),'Деньги с неба');
    const canvasA=await frameHash();await delay(740);const canvasB=await frameHash();
    assert.notEqual(canvasA,canvasB);
    await button('#motion');await delay(200);const still=await frameHash();await delay(740);
    assert.equal(still,await frameHash());
    await button('#zoom-in');assert.equal(await text('#zoom-reset'),'150%');
    await button('#zoom-reset');await button('#motion');
    await button('#expand');await delay(430);assert(await p.locator('html.cinema').count());
    await shot(p,'cinema');await button('#expand');await delay(460);
    log('Animation changes, freezes, zooms and returns from immersive view');
    await button('#forward');assert.equal(await text('#call-title'),'Деньги в кармане');
    await button('#step-toggle');assert(await p.isVisible('#step'));await button('#step-toggle');
    await button('#save-prayer');assert.equal(await p.locator('#save-prayer').getAttribute('aria-pressed'),'true');
    await button('#open-practices');
    await p.locator('#themes button',{hasText:'Защита'}).click();
    await shot(p,'library');await p.locator('#library button').first().click();
    assert.equal(await text('#chosen-theme'),'Защита');
    await button('#open-practices');await p.locator('#themes button',{hasText:'Избранное'}).click();
    await p.locator('#library button').first().click();assert.equal(await text('#call-title'),'Деньги в кармане');
    await button('#save-prayer');await button('#back');
    await button('#rhythm');await delay(300);assert(await p.isVisible('#breathe'));
    await button('#rhythm');assert(!await p.isVisible('#breathe'));
    log('Practices, protection, favorites, rhythm and concrete action');
    await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await delay(300);
    await button('#open-clan');
    await p.locator('#clan').selectOption('3');
    const roster=await p.locator('#shamans button').count();assert.equal(roster,10);
    const chiefName=await text('#shamans button:first-child span');
    await shot(p,'roster');await p.locator('#shamans button').first().click();
    await wait(()=>!!document.querySelector('#person-dialog[open]'));
    assert((await text('dialog[open]')).includes(chiefName));await delay(600);
    const checkCard=async label=>{
      const geo=await p.locator('#person-dialog').evaluate(el=>{
        const rect=selector=>el.querySelector(selector).getBoundingClientRect();
        const b=el.getBoundingClientRect(), h=rect('.person-head'), c=rect('.person-clan'), m=rect('.person-body');
        return {fits:b.left>=0&&b.right<=innerWidth&&b.top>=0&&b.bottom<=innerHeight,
          actions:[...el.querySelectorAll('.person-actions .person-label')].every(x=>x.scrollWidth<=x.clientWidth+1),
          title:rect('.person-title').bottom<=c.top+1, header:c.bottom<=h.bottom+1&&h.bottom<=m.top+1,
          scroll:m.height>80&&el.scrollWidth<=el.clientWidth+1&&
          el.querySelector('.person-body').scrollWidth<=m.width+1};
      });
      await shot(p,label);
      for(const [constraint,passes] of Object.entries(geo))assert(passes,label+' '+constraint);
    };
    await checkCard('chief');
    await p.setViewportSize({width:320,height:640});
    await checkCard('chief-narrow');
    await p.keyboard.press('ArrowRight');
    assert.notEqual(await text('.person-title'),chiefName);
    await p.keyboard.press('ArrowLeft');
    assert.equal(await text('.person-title'),chiefName);
    await button('#person-dialog .person-btn:not(.person-btn-gold)');
    await wait(()=>!!document.querySelector('#clan-dialog[open]'));
    assert.equal(await p.locator('#clan').inputValue(),'3');
    const sibling=await text('#shamans button:nth-child(2) span');
    await p.locator('#shamans button').nth(1).click();
    await button('.person-btn-gold');
    await wait(()=>!document.querySelector('dialog[open]'));
    assert.notEqual(await text('#zoom-reset'),'100%');
    assert((await text('#following')).includes(sibling));
    await shot(p,'track-small');
    await button('#following');
    assert.equal(await text('.person-title'),sibling);
    await button('.person-close');
    await button('#zoom-reset');
    assert(!await p.isVisible('#following'));
    await button('#open-clan');
    await p.locator('#shamans button').first().click();
    await p.keyboard.press('Escape');
    await p.waitForSelector('dialog[open]',{state:'hidden'});
    log('Coven, narrow card geometry, siblings, return to coven, map follow and dismissal');
    await p.setViewportSize({width:1280,height:900});
    await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await delay(520);
    const artbox=await p.locator('#temple-art').boundingBox();
    // Map #1: named chief at the first left door, not a synthetic click on a list.
    const dims=await p.locator('#temple-art').evaluate(el=>[el.width,el.height]);
    const [W,H]=dims;
    const chiefX=Math.round(W/2)-Math.round(54+(Math.min(Math.round(W/2)-4,402)-55)*.14);
    const chiefY=Math.round(H*.605)+2;
    const person=await (await fetch(f.url+'/api/state')).json().then(s=>s.clans[0].shamans[0]);
    await p.mouse.click(artbox.x+artbox.width*chiefX/W,artbox.y+artbox.height*chiefY/H);
    await wait(()=>!!document.querySelector('dialog[open]'));
    await delay(420);
    assert((await text('dialog[open]')).includes(person.name),'wrong resident on map');
    await shot(p,'map-resident');
    await p.keyboard.press('Escape');
    await wait(()=>!document.querySelector('dialog[open]'));
    log('Direct map click matches the actual /api/state identity');
    await wait(()=>!document.getElementById('next-actor').hidden);
    await button('#next-actor');await delay(550);await shot(p,'participant');
    const tracked=await text('.person-title');
    await button('.person-btn-gold');
    await delay(490);
    assert((await text('#following')).includes(tracked));
    await shot(p,'track');
    await button('#zoom-reset');
    await wait(()=>!!document.querySelector('#feed .actor'));
    await button('#freeze');
    const entry=await text('#feed .record:has(.actor) >> nth=0 >> p');
    await p.locator('#feed .actor').first().click();
    await p.waitForSelector('.person-entry');
    assert((await text('.person-entries')).includes(entry),'entry does not match resident history');
    await shot(p,'from-feed');
    await p.keyboard.press('Escape');
    await button('#freeze');
    await p.locator('#swarm').scrollIntoViewIfNeeded();await p.locator('#study').selectOption('reserve');await delay(400);
    await shot(p,'learning');
    results.dispatch=[];
    for (const [width,height] of [[1280,900],[320,700],[390,844]]) {
      await p.setViewportSize({width,height});
      await p.locator('#dispatch').scrollIntoViewIfNeeded();
      await delay(200);
      const order=await text('#plan-state'), model=await text('#local-state');
      const spill=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert.equal(spill,0);
      assert(![order,model].some(t=>t.startsWith('Проверяем')||t.startsWith('Нет свежих')));
      if(!live) assert.equal(order,'Местный порядок');
      results.dispatch.push({width,order,model,spill});
      await p.locator('#dispatch').screenshot({path:path.join(dest,'dispatch-'+width+'.png')});
    }
    await p.setViewportSize({width:1280,height:900});
    await p.locator('#filter').selectOption('money');await button('#freeze');
    const held=await text('#feed');await delay(live?600:2400);
    assert.equal(await text('#feed'),held);
    await button('#freeze');await p.locator('#filter').selectOption('all');
    await p.locator('#chronicle').evaluate(el=>el.scrollIntoView({behavior:'instant'}));
    await delay(450);await shot(p,'chronicle');
    log('Participant link, learning, money filter and feed freeze');
    if(!live){
      f.stale(true);
      await wait(()=>document.querySelector('#voices').textContent==='—');
      assert.equal(await text('#growth'),'Снимок устарел');
      f.stale(false);await liveCheck();
      await context.setOffline(true);await wait(()=>document.getElementById('connection').textContent==='Нет связи');
      await wait(()=>document.querySelector('#plan-state').textContent==='Нет свежих данных');
      await context.setOffline(false);await liveCheck();
      await wait(()=>document.getElementById('connection').textContent==='В эфире');
      log('Missing node, offline and recovery');
      const statePath=f.url+'/api/state';
      const broken=await (await fetch(statePath)).json();
      broken.city.jobs.push({id:'unknown-resident',rite:'Проверка'});
      await p.route(statePath,route=>route.fulfill({json:broken}));
      await p.reload({waitUntil:'domcontentloaded'});
      await wait(()=>document.querySelector('#connection').textContent==='Сверка состава');
      assert(await p.locator('#next-actor').isHidden());
      assert(await p.locator('#open-clan').isDisabled());
      await p.unroute(statePath);
      await p.evaluate(()=>window.dispatchEvent(new Event('online')));
      await liveCheck();
      assert(await p.locator('#open-clan').isEnabled());
      log('Unknown actor withheld until roster refresh');
      await p.emulateMedia({reducedMotion:'reduce'});
      await p.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('Disabled')}}));
      await p.reload({waitUntil:'domcontentloaded'});await liveCheck();
      await delay(500);const a=await frameHash();await delay(600);assert.equal(a,await frameHash());
      await button('#save-prayer');assert((await text('#activity-note')).includes('до закрытия'));
      log('Reduced motion and unavailable storage');
    }
    assert.deepEqual(results.problems,[]);
  } catch(error) {
    if(page&&!page.isClosed())await shot(page,'error').catch(()=>{});
    results.problems.push(String(error.message));throw error;
  } finally {
    if(context){
      for(const p of context.pages())await p.close();
      results.closed=context.pages().length===0;await context.close();
    }
    if(browser)await browser.close();
    await f.cleanup();
    fs.writeFileSync(path.join(dest,'result.json'),JSON.stringify(results,null,2));
  }
}
run().catch(err=>{console.error(err);process.exitCode=1});
