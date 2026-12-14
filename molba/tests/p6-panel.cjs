// Usage: NODE_PATH=/opt/homebrew/lib/node_modules node tests/p6-panel.cjs
// Headless layout check of the real local panel on http://127.0.0.1:7788. Own browser contexts only: no signed-in
// profile, no external web. Prints numbers and counts only — never page texts or personal data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const BASE='http://127.0.0.1:7788';
const VIEWS=[{name:'desktop-1440',engine:'chromium',width:1440,height:900},{name:'tablet-820',engine:'chromium',width:820,height:1100},{name:'phone-390',engine:'webkit',width:390,height:844},{name:'phone-320',engine:'webkit',width:320,height:700}];
const FORBIDDEN=[/мольб/i,/молитв/i,/церк/i];
const digits=s=>String(s||'').replace(/[^\d-]/g,'');
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
let api=null;
async function view(browserType,v){
  const browser=await browserType.launch();
  const out={view:v.name,engine:v.engine,width:v.width,jsErrors:0,consoleErrors:0,ok:false};
  try{
    const context=await browser.newContext({viewport:{width:v.width,height:v.height}});
    // nothing leaves the machine: every request must stay on the local panel
    await context.route('**/*',route=>{const u=new URL(route.request().url());return (u.origin===BASE||u.protocol==='data:'||u.protocol==='about:')?route.continue():route.abort()});
    const page=await context.newPage();
    const jsErrors=[],consoleErrors=[];let pageMemory=null;
    page.on('response',async r=>{if(r.url()===BASE+'/api/memory'&&r.status()===200){try{pageMemory=await r.json()}catch(e){}}});
    page.on('pageerror',e=>jsErrors.push(e.name));
    page.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.type())});
    await page.goto(BASE+'/',{waitUntil:'load'});
    await page.waitForSelector('#memory[data-status="live"], #memory[data-status="cached"]',{timeout:20000});
    await page.waitForFunction(()=>document.querySelectorAll('#p6-days li').length>0,null,{timeout:15000});
    if(!api)api=await (await page.request.get(BASE+'/api/memory')).json();
    const probe=()=>page.evaluate(()=>({spill:document.documentElement.scrollWidth-innerWidth,title:document.title,brand:(document.querySelector('a.brand')||{}).textContent||'',text:document.body.innerText||'',overflowing:[...document.querySelectorAll('body *')].filter(x=>{if(!(x.getBoundingClientRect().right>innerWidth+1&&x.clientWidth>0))return false;for(let a=x.parentElement;a;a=a.parentElement){const o=getComputedStyle(a).overflowX;if(o==='auto'||o==='scroll'||o==='hidden'||o==='clip')return false}return true}).length}));
    // memory section in view, then the whole page
    await page.locator('#memory').scrollIntoViewIfNeeded();
    let p=await probe();
    assert.equal(p.spill<=0,true,v.name+': no horizontal scroll ('+p.spill+')');
    assert.match(p.title,/Храм/,'title names Храм');assert.match(p.brand,/Храм/,'brand names Храм');
    const hits=FORBIDDEN.filter(r=>r.test(p.text));assert.deepEqual(hits,[],v.name+': forbidden vocabulary count '+hits.length);
    assert.match(await page.locator('#p6-title').innerText(),/Храм/,'memory heading');
    // navigation to #memory from the section menu
    const link=page.locator('nav[aria-label="Разделы"] a[href="#memory"]');
    assert.equal(await link.count(),1,'menu holds one link to #memory');
    await page.evaluate(()=>scrollTo(0,0));await link.click();
    await page.waitForFunction(()=>location.hash==='#memory',null,{timeout:10000});
    await page.waitForTimeout(300);
    const top=await page.evaluate(()=>Math.round(document.getElementById('memory').getBoundingClientRect().top));
    assert.ok(top>=-2&&top<v.height,v.name+': #memory is in view after the menu click (top '+top+')');
    out.memoryTop=top;
    // memory: filters, search, exact day values
    const src=page.locator('#p6-f-source button'),read=page.locator('#p6-f-read button');
    assert.ok(await src.count()>=3&&await read.count()>=3,'source and reading filters exist');
    assert.ok(await page.locator('#p6-f-theme option').count()>=1,'theme filter exists');
    const recentAll=await page.locator('#p6-recent li').count();
    assert.ok(recentAll>=1,'recent texts are listed ('+recentAll+')');
    assert.doesNotMatch(await page.locator('#p6-state').innerText(),/Нет данных/,'memory state is not empty');
    let narrowed=null;
    for(const group of [src,read]){const n=await group.count();for(let i=0;i<n;i++){await group.nth(i).click();await page.waitForTimeout(60);const pressed=await group.nth(i).getAttribute('aria-pressed');assert.equal(pressed,'true','chosen filter is pressed');const c=await page.locator('#p6-recent li').count();if(i>0&&c>0)narrowed=c;assert.ok(c<=recentAll,'filter never adds rows')}await group.nth(0).click()}
    const themes=await page.locator('#p6-f-theme option').evaluateAll(o=>o.map(x=>x.value).filter(Boolean));
    for(const t of themes.slice(0,6)){await page.selectOption('#p6-f-theme',t);await page.waitForTimeout(60);const n=await page.locator('#p6-recent li').count();if(n>0)narrowed=n;assert.ok(n<=recentAll,'theme filter never adds rows')}
    await page.selectOption('#p6-f-theme','');
    // search by a real word of the first visible text, read in the page and never printed
    const word=await page.evaluate(()=>{const t=(document.querySelector('#p6-recent li p')||{}).textContent||'';const w=t.split(/\s+/).filter(x=>x.length>=4)[0];return w||''});
    assert.ok(word,'a searchable word exists');
    await page.fill('#p6-q',word);await page.waitForTimeout(120);
    const found=await page.locator('#p6-recent li').count();
    assert.ok(found>=1&&found<=recentAll,'search finds its own word ('+found+' of '+recentAll+')');
    assert.ok(await page.evaluate(w=>[...document.querySelectorAll('#p6-recent li p')].every(p=>p.textContent.includes(w)),word),'every result holds the search word');
    await page.fill('#p6-q','zzqxv');await page.waitForTimeout(120);assert.equal(await page.locator('#p6-recent li').count(),0,'nonsense search empties the list');
    await page.fill('#p6-q','');await page.waitForTimeout(120);assert.equal(await page.locator('#p6-recent li').count(),recentAll,'cleared search restores the list');
    // exact day values: the expanded table must show the API numbers of the first three days
    await page.locator('#memory').scrollIntoViewIfNeeded();
    const more=page.locator('#p6-more');assert.equal(await more.count(),1,'exact-values block exists');
    if(!(await more.getAttribute('open')))await page.locator('#p6-more summary').click();
    await page.waitForFunction(()=>document.querySelectorAll('#p6-history .p6-row').length>1,null,{timeout:15000});
    const rowsApi=await (await page.request.get(BASE+'/api/history')).json();
    assert.ok(Array.isArray(rowsApi)&&rowsApi.length>=1,'/api/history gives rows');
    const cells=await page.locator('#p6-history .p6-row').evaluateAll(r=>r.slice(1).map(x=>[...x.children].map(c=>c.textContent)));
    const shown=Math.min(cells.length,rowsApi.length,3);
    const missing=[];
    for(let i=0;i<shown;i++)for(const [k,idx] of [['picks',1],['cloud',2],['read',3]]){const val=num(rowsApi[i][k]);if(val===null)continue;if(digits(cells[i][idx])!==String(val))missing.push(i+':'+k)}
    assert.deepEqual(missing,[],'exact day values match /api/history');
    const days=(Array.isArray(api.days)?api.days:[]).slice().sort((a,b)=>a.day<b.day?1:-1);
    assert.ok(days.length>=1,'API gives days');
    // summary counters equal the API
    // exact against the response the page itself received last (the snapshot moves on every few seconds)
    assert.ok(pageMemory,'the page loaded /api/memory');
    const shownCount=digits(await page.locator('#p6-m-choices').innerText());
    assert.equal(shownCount,String(pageMemory.choices),'choices counter equals the response the page rendered');
    const bars=await page.locator('#p6-days li').count();out.dayBars=bars;out.historyRows=cells.length;out.historyChecked=shown*3;
    // p5 and the older calendar
    assert.equal(await page.locator('#p5-tabs button').count(),5,'p5 has five tabs');
    assert.doesNotMatch(await page.locator('#p5-state').innerText(),/Нет данных/,'p5 has data');
    for(let i=0;i<5;i++){await page.locator('#p5-tabs button').nth(i).click();assert.equal(await page.locator('#p5-tabs button').nth(i).getAttribute('aria-selected'),'true','p5 tab selects')}
    const windows=await page.locator('#p4-hours-body tr').count();out.calendarWindows=windows;
    assert.ok(windows>=1,'older calendar lists windows');
    await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(150);
    p=await probe();
    assert.equal(p.spill<=0,true,v.name+': no horizontal scroll after interaction ('+p.spill+')');
    assert.equal(p.overflowing,0,v.name+': nothing sticks out ('+p.overflowing+')');
    assert.deepEqual(jsErrors,[],v.name+': no JS errors');assert.deepEqual(consoleErrors,[],v.name+': no console errors ('+consoleErrors.length+')');
    out.recentRows=recentAll;out.themes=themes.length;out.jsErrors=jsErrors.length;out.consoleErrors=consoleErrors.length;out.spill=p.spill;out.ok=true;
    await context.close();
  }catch(e){
    // the message holds assertions and numbers only; page text never enters it
    out.error=String(e&&e.message||e).split('\n')[0].slice(0,200);out.jsErrors=0;
  }finally{await browser.close()}
  return out;
}
(async()=>{
  const results=[];
  for(const v of VIEWS)results.push(await view(v.engine==='chromium'?chromium:webkit,v));
  const summary={ok:results.every(r=>r.ok),views:results};
  console.log(JSON.stringify(summary,null,1));
  process.exit(summary.ok?0:1);
})();
