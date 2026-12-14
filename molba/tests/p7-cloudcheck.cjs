const {chromium,webkit}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
const R='state/releases/p7-20261213',mode=process.argv[2],w=Number(process.argv[3]),local='https://hram.example.workers.dev',cloud=JSON.parse(fs.readFileSync(0,'utf8')),mobile=w<=760;
(async()=>{let browser=await (mobile?webkit:chromium).launch(), errs=[];
try{
 const ctx=await browser.newContext({viewport:{width:w,height:mobile?844:930},hasTouch:mobile,deviceScaleFactor:1});
 const page=await ctx.newPage();page.setDefaultTimeout(1800);
 page.on('pageerror',e=>errs.push(e.message.slice(0,115)));
 await page.route('**/*',async route=>{
   let url=new URL(route.request().url());
   if(url.origin!==local)return route.abort();
   if(url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:cloud.ui});
   const k=url.pathname.slice(5), data=k==='participant'?cloud.people[url.searchParams.get('id')]:k==='history'?[]:cloud[k];
   if(!data)return route.abort();
   return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(local+'/',{waitUntil:'domcontentloaded'});
 const shot=async tag=>await page.screenshot({path:R+'/'+mode+'-'+w+tag+'.jpg',type:'jpeg',quality:65,timeout:2200});
 const check=async()=>page.evaluate(()=>({spill:document.documentElement.scrollWidth-innerWidth,height:document.body.scrollHeight,header:[...document.querySelectorAll('header>*,header nav a')].filter(e=>e.clientWidth).map(e=>[e.offsetLeft,e.offsetWidth]),shown:[...document.querySelectorAll('.lower>section')].filter(e=>e.clientWidth).map(e=>e.id),name:document.querySelector('#who-name7')?.innerText,chart:document.querySelectorAll('#windows7 button').length}));
 await page.waitForTimeout(330);console.log('home',await check(),errs.slice(0,2));await shot('');assert.equal(await page.locator('#cloud-strip').isVisible(),true);assert.equal(await page.locator('#cloud-strip').getAttribute('data-stale'),'0');
 if(mode==='before')return;
 assert.deepEqual(errs,[]);assert.equal((await check()).chart,12);
 const poke=async p=>{const rect=await page.locator('#temple-art').boundingBox(),x=rect.x+p.x,y=rect.y+p.y;if(mobile)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y)};
 const targets=()=>page.evaluate(()=>window.hramTargets());
 const dialog=()=>page.evaluate(()=>document.querySelector('dialog[open]')?.id);
 const close=async()=>{await page.evaluate(()=>document.querySelector('dialog[open]')?.close())};
 await poke({x:w*.4,y:18});assert.equal(await page.locator('#zoom-reset').innerText(),'100%');
 const snap=await targets();console.log('targets',snap?.people?.length,snap?.houses?.length, snap?.crystal);
 await poke(snap.crystal);assert.equal(await dialog(),'pulse7');if(w===390)await shot('-pulse');await close();
 await page.locator('#who7').click();assert.equal(await dialog(),'profile7');console.log('profile',await page.locator('#origin7').innerText());assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#signs7 dd')].every(x=>x.clientHeight<33&&x.scrollWidth<=x.clientWidth+1)));await shot('-map');await close();
 await page.locator('#windows7 button').nth(3).click();assert.equal(await page.locator('#windows7 button').nth(3).getAttribute('aria-pressed'),'true');
 await page.locator('#motion').click();let p=await targets();
 for(const [kind,id] of [['people','person-dialog'],['houses','clan-dialog']]){
 let hit=false,tries=0;
 for(const pt of p[kind].filter(x=>x.x>16&&x.x<w-16&&x.y>90)){
  await poke(pt);tries++;let d=await dialog();if(d!==id)console.log('miss',pt,d,await page.evaluate(()=>[scrollY,document.getElementById('temple-art').getBoundingClientRect().y,document.body.dataset.room]));if(d===id)hit=true;if(kind==='houses'){assert.equal(d,id);assert.equal(await page.locator('#clan').inputValue(),String(pt.index));assert.match(await page.locator('#clan-title').innerText(),/^Дом /);}await close();if(hit&&kind==='people')break;
 }
 console.log(kind,hit,tries);assert.ok(hit);
 }
 for(const name of ['p5','p4','pn','memory','swarm','chronicle','temple']){
 await page.evaluate(n=>{location.hash=n},name);await page.waitForFunction(n=>document.body.dataset.room===n,name);
 const s=await check();console.log(name,s.shown,s.spill);assert.equal(s.spill,0);assert.deepEqual(s.shown,name==='temple'?[]:[name]);}
 assert.deepEqual(errs,[]);console.log('PASS',mode,w);
}finally{await browser.close()}
})().catch(e=>{console.error(e.message?.slice(0,210),e.stack?.split('\n')?.slice(-2));process.exitCode=1})
