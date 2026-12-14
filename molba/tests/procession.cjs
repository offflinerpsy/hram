// Optional read-only acceptance of a real scheduled wave. Captures only a new isolated page.
// NODE_PATH=$(npm root -g) node tests/procession.cjs
'use strict';
const fs=require('node:fs'), path=require('node:path'),assert=require('node:assert/strict');
const { chromium }=require('playwright');
const {setTimeout:wait}=require('node:timers/promises');
const base='http://127.0.0.1:7788/';
const dir=fs.mkdtempSync(path.join(process.env.BB_THREAD_STORAGE,'procession-'));
const get=async suffix=>{
  const response=await fetch(base+'api/'+suffix,{signal:AbortSignal.timeout(3000)});
  assert(response.ok); return response.json();
};
const result={width:1280,height:800,source:'local 7788',errors:[],closed:false,completed:false};
console.log(path.basename(dir));
async function run(){
  let browser, context, page, video;
  try{
    // Wait for a quiet part of the current scheduled wave, not a mock timer.
    const until=Date.now()+95000;
    let start,delta,ready=false;
    do{
      start=await get('state'); delta=(start.city.next?.at||0)-start.now;
      ready=!start.city.jobs.length&&delta>13800&&delta<15800&&start.city.next.kind==='wave';
      if(ready&&process.env.MOLBA_VERIFY_MONEY==='1'){
        const {cloud}=await get('swarm');
        ready=cloud?.mode==='ready' && cloud.remaining%4!==1;
      }
      if(ready)break;
      await wait(Math.min(2500,Math.max(500,delta-15300)));
    }while(Date.now()<until);
    assert(ready,'no suitable wave');
    const ids=start.city.next.ids;
    assert(ids.length>1 && new Set(ids).size===ids.length);
    const participant=key=>'participant?id='+encodeURIComponent(key);
    const scheduled=await Promise.all(ids.map(async key=>{
      const record=await get(participant(key));
      assert.equal(record.session,start.session);
      assert.equal(record.person.id,key);
      assert.equal(record.person.next.at,start.city.next.at);
      return record.person;
    }));
    const id=ids[0], url=participant(id), before=scheduled[0];
    Object.assign(result,{session:start.session,role:before.chief?'chief':'shaman',name:before.name,
      before:before.count,at:before.next.at,clan:before.clan,tick:start.tick+1});
    browser=await chromium.launch({headless:true});
    context=await browser.newContext({viewport:{width:1280,height:800},locale:'ru-RU',
      timezoneId:'Europe/Minsk',recordVideo:{dir,size:{width:1280,height:800}}});
    page=await context.newPage();video=page.video();
    const shot=label=>page.screenshot({path:path.join(dir,label+'.png')});
    const button=sel=>page.locator(sel).click();
    const card=page.locator('#person-dialog');
    const state=kind=>page.waitForSelector('#person-dialog[open][data-state="'+kind+'"]',{timeout:35000});
    page.on('pageerror',e=>result.errors.push(e.message));
    page.on('request',r=>{if(!r.url().startsWith(base)&&!r.url().startsWith('data:')) result.errors.push('Unexpected external request')});
    await page.goto(base,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#connection.live');
    await page.waitForSelector('#next-actor:visible');
    await wait(2000);
    await shot('overview');
    await button('#next-actor');await state('prepare');
    assert.equal(await card.locator('.person-title').textContent(),before.name);
    await wait(1100);await shot('preparing');
    await wait(1250);
    await button('.person-btn-gold');await wait(600);await shot('walking');
    assert((await page.textContent('#following')).includes(before.name));
    const lead=before.next.at-Date.now()-2200;
    if(lead>0)await wait(lead);
    await button('#following');await state('prepare');
    await state('work');result.workingAt=Date.now();
    const duty=await card.locator('.person-now-title').textContent();
    const active=await get(url);
    assert.equal(active.session,start.session);
    assert.equal(active.person.active.id,id);
    assert(duty.includes(active.person.active.rite));
    result.rite=active.person.active.rite;
    await shot('working');
    await state('wait');
    await page.waitForFunction(count=>Number(document.querySelector('.person-total:first-child .person-value').textContent.replace(/\s/g,''))===count, before.count+1);
    const after=await get(url);
    assert.equal(after.session,start.session);
    const event=after.person.recent[0];result.after=after.person.count;
    assert.equal(after.person.count,before.count+1);
    assert(event.ts>=before.next.at-10 && event.rite===result.rite);
    await page.waitForFunction(value=>document.querySelector('.person-entry .person-text')?.textContent===value,event.text);
    const final=await get('state');
    const source=final.feed.find(e=>e.actor===id&&e.ts===event.ts);
    assert(source&&source.text===event.text&&source.rite===result.rite);
    result.order=source.order||'local';
    if(process.env.MOLBA_VERIFY_CLOUD==='1')assert.equal(source.order,'d1');
    if(process.env.MOLBA_VERIFY_MONEY==='1')assert(source.topic);
    Object.assign(result,{eventTime:event.ts,sameEvent:true,afterSource:source.source,topic:source.topic,history:after.person.recent.length});
    await wait(600);await shot('finished');await wait(2100);
    await button('.person-close');await wait(700);await button('#zoom-reset');await wait(1700);
    await shot('home');
    // The fourth resident can finish on the local corpus before the first
    // model response. Wait for the whole wave, then verify each exact ID.
    let snapshot;
    const limit=Date.now()+30000;
    do{
      snapshot=await get('state');
      assert.equal(snapshot.session,start.session);
      if(!snapshot.city.jobs.some(job=>ids.includes(job.id)))break;
      await wait(250);
    }while(Date.now()<limit);
    assert(!snapshot.city.jobs.some(job=>ids.includes(job.id)),'unfinished wave');
    result.wave=[];
    await page.setViewportSize({width:390,height:844});
    for(const prior of scheduled){
      const key=prior.id;
      const record=await get(participant(key));
      assert.equal(record.session,start.session);
      const current=record.person;
      assert.equal(current.id,key);
      assert.equal(current.count,prior.count+1);
      const clanIndex=snapshot.clans.findIndex(c=>c.shamans.some(s=>s.id===key));
      assert(clanIndex>=0);
      const group=snapshot.clans[clanIndex];
      const index=group.shamans.findIndex(s=>s.id===key);
      assert.equal(group.shamans[index].count,current.count);
      assert.equal(group.name,current.clan);
      const entry=current.recent.find(item=>item.type==='rite'&&item.ts>=prior.next.at-10);
      assert(entry&&entry.rite===result.rite);
      const row=snapshot.feed.find(item=>item.actor===key&&item.ts===entry.ts);
      assert(row&&row.text===entry.text&&row.rite===entry.rite);
      await button('#open-clan');
      await page.locator('#clan').selectOption(String(clanIndex));
      await page.locator('#shamans button').nth(index).click();
      assert.equal(await card.locator('.person-title').textContent(),current.name);
      assert((await card.locator('.person-clan').textContent()).includes(current.clan));
      assert.equal(Number((await card.locator('.person-total:first-child .person-value').textContent()).replace(/\s/g,'')),current.count);
      const visible=card.locator('.person-entry').filter({has:page.locator('time[datetime="'+new Date(entry.ts).toISOString()+'"]')});
      assert.equal(await visible.locator('h4').textContent({timeout:5000}),row.rite);
      assert.equal(await visible.locator('.person-text').textContent(),row.text);
      if(result.order==='d1'){
        assert.equal(row.order,'d1');assert.equal(entry.order,'d1');
        assert.match(await visible.locator('.person-meta').textContent(),/Cloudflare/);
      }
      await button('.person-btn-gold');
      assert((await page.textContent('#following')).includes(current.name));
      await button('#following');
      assert.equal(await card.locator('.person-title').textContent(),current.name);
      await shot('wave-'+result.wave.length);
      result.wave.push({id:key,before:prior.count,after:current.count,ts:row.ts,matched:true,following:true});
      await button('.person-close');await button('#zoom-reset');
    }
    assert.equal(result.wave.length,ids.length);
    assert.deepEqual(result.errors,[]);
    result.completed=true;
  }catch(err){if(page&&!page.isClosed())await page.screenshot({path:path.join(dir,'error.png')}).catch(()=>{});throw err}
  finally{
    if(context){for(const p of context.pages())await p.close();result.closed=context.pages().length===0;await context.close()}
    if(browser)await browser.close();
    if(video)fs.renameSync(await video.path(),path.join(dir,'procession.webm'));
    fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
