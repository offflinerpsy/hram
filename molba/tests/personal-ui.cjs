// Usage: NODE_PATH=$(npm root -g) node tests/personal-ui.cjs
// Checks the three personal fragments in a throwaway page. The only network is a fake /api/personal.
// Checks the three personal fragments on a stub page and inside the real panel assembled in memory. The only network is a fake /api/personal.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.join(__dirname,'../panel',f),'utf8');
const html=read('personal.html');
const practices=[{id:'a1',theme:'Деньги',title:'Лёгкий приход',text:'Пусть приходит легко.',action:'Записать одну сумму.'},{id:'b2',theme:'Запас',title:'Тихий запас',text:'Пусть хватает.',action:'Отложить одну монету.'}];
process.on('unhandledRejection',e=>{if(!/closed/i.test(String(e&&e.message)))console.error('unhandled',e)});
let mode='ok',hits=0,extra={};
const answer=()=>{const now=Date.now();return Object.assign({v:1,at:now,mode:'focus',topic:'reserve',practiceId:'b2',reason:'час Юпитер · луна молодая <b>x</b>',calendar:{moon:'Растущая',planet:'Венера',number:7,until:now+125000,nextFocus:now+400000},memory:{days:12,choices:31,unique:5,avoided:2,style:'образный',score:.62},sky:{status:'cached',kp:3.667,at:now-90000},cloud:{status:'live',at:now-1000,ticks:21,slot:3},boost:1.25,applied:{waves:5,savedSeconds:83,tickSec:19.2,active:true,boost:1.25,matches:2}},extra);}
const stub=`const practices=${JSON.stringify(practices)};let readerTitle=null;
const themes=document.getElementById('themes'),library=document.getElementById('library');
themes.replaceChildren(...['Деньги','Запас'].map(n=>{const b=document.createElement('button');b.textContent=n;b.onclick=()=>library.replaceChildren(...practices.filter(p=>p.theme===n).map(p=>{const i=document.createElement('button');const s=document.createElement('span');s.textContent=p.title;i.append(s);i.onclick=()=>{readerTitle=p.title;document.getElementById('practice-dialog').close()};return i}));return b}));
document.getElementById('open-practices').onclick=()=>{themes.firstElementChild.click();document.getElementById('practice-dialog').showModal()};`;
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/personal',route=>{
      hits++;
      if(mode==='fail')return route.fulfill({status:503,contentType:'application/json',body:'{}'});
      const body=mode==='stale'?Object.assign(answer(),{at:Date.now()-400000}):answer();
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    });
    const page1='<html lang="ru"><head><meta charset="utf-8"><style>'+read('personal.css')+'</style></head><body><button id="open-practices"></button><dialog id="practice-dialog"><div id="themes"></div><div id="library"></div></dialog><main>'+read('personal.html')+'</main><script>'+stub+'<\/script><script>'+read('personal.js')+'<\/script></body></html>';
    assert.equal(new Set(page1.match(/ id="[^"]+"/g)).size,(page1.match(/ id="[^"]+"/g)||[]).length,'ids are unique');
    const server=http.createServer((q,r)=>r.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(page1));
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    try{await page.goto('http://127.0.0.1:'+server.address().port+'/')}finally{await new Promise(r=>server.close(r))}
    const t=id=>page.locator('#'+id).textContent();
    await page.waitForFunction(()=>document.getElementById('pn-state').textContent==='Активно');
    assert.equal(await t('pn-practice'),'Тихий запас');
    assert.equal(await t('pn-number'),'7');assert.equal(await t('pn-kp'),'3,67');assert.equal(await t('pn-score'),'62%');
    assert.match(await t('pn-memory-main'),/^31 выбор/);assert.match(await t('pn-waves'),/^5 интервалов/);assert.equal(await t('pn-saved'),'1 мин 23 с');
    assert.equal(await t('pn-boost'),'×1,25');assert.match(await t('pn-sky-status'),/кэша/);
    assert.equal(await t('pn-matches'),'2');assert.equal(await t('pn-tick-actual'),'19,2 с','tickSec is rendered as is, never divided again');assert.equal(await t('pn-tick-plan'),'24 с');assert.match(await t('pn-tempo-note'),/База 24 с · по факту 19,2 с/);assert.match(await t('pn-next-mode'),/^Следующее усиление$/);assert.equal(await t('pn-planet'),'Венера');assert.equal(await t('pn-unique'),'5');assert.equal(await t('pn-avoided'),'2');assert.equal(await t('pn-reason'),'Планета часа — Юпитер · луна молодая <b>x</b>');assert.equal(await page.locator('#pn b, #pn img').count(),0,'data never becomes markup');assert.match(await t('pn-left'),/Минску/);
    assert.equal(await page.locator('#pn img').count(),0,'data never becomes markup');
    await page.click('#pn-open');
    assert.equal(await page.locator('#pn-step').isVisible(),true);assert.equal(await t('pn-step-action'),'Отложить одну монету.');
    assert.equal(await page.evaluate(()=>readerTitle),'Тихий запас','the existing reader switched to the chosen practice');
    assert.equal(await page.locator('#pn-step').isVisible(),true);
    await page.evaluate(()=>{const real=Date.now;Date.now=()=>real()+46000;document.dispatchEvent(new Event('visibilitychange'))});
    await new Promise(r=>setTimeout(r,800));
    assert.equal(await t('pn-practice'),'Тихий запас','a failed poll keeps fresh data');
    extra={applied:{waves:5,savedSeconds:83,tickSec:24,active:false,boost:1}};mode='ok';
    await page.evaluate(()=>{const real=Date.now;Date.now=()=>real()+45000;document.dispatchEvent(new Event('visibilitychange'))});
    await new Promise(r=>setTimeout(r,600));
    assert.equal(await t('pn-matches'),'—','absent matches stays a dash');
    assert.equal(await t('pn-tick-actual'),'24 с','inactive acceleration keeps the base tick');
    extra={};mode='stale';
    await page.evaluate(()=>{const r=Date.now;Date.now=()=>r()+400000;document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForFunction(()=>document.getElementById('pn-state').textContent==='Неактивно');
    assert.equal(await page.locator('#pn-open').isDisabled(),true,'stale data disables the action');
    assert.equal(await t('pn-kp'),'—');assert.equal(await page.locator('#pn-step').isHidden(),true);
    for(const width of[1280,390,360,320]){
      await page.setViewportSize({width,height:800});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert.ok(overflow<=0,'no horizontal overflow at '+width+' (+'+overflow+')');
    }
    // The real panel, assembled in memory exactly like tools/build_temple.py with the fragments at the agreed anchor.
    const panel=path.join(__dirname,'../panel'),fragment=n=>fs.readFileSync(path.join(panel,n),'utf8');
    const practicesAll=['prosperity','molba'].flatMap(stem=>JSON.parse(fs.readFileSync(path.join(__dirname,'../data/spells',stem+'.json'),'utf8')).spells).map(r=>Object.fromEntries(['id','theme','text','title','action','sources'].map(k=>[k,r[k]])));
    const parts={CSS:fragment('temple.css')+fragment('people.css')+fragment('network.css')+fragment('personal.css'),ATLAS:fragment('atlas.js'),NETWORK:fragment('network.js'),PEOPLE:fragment('people.js'),PRACTICES:JSON.stringify(practicesAll),ART:fragment('scene.js'),UI:fragment('temple.js')};
    let real=fragment('index.html');
    const anchor='<div class="section-head local-head">';
    assert.equal(real.split(anchor).length,2,'anchor is unique');
    real=real.replace(anchor,html.trimEnd()+'\n'+anchor);
    for(const[k,v]of Object.entries(parts))real=real.replace('{{'+k+'}}',k==='CSS'?v+'\n'+fragment('personal.css'):v);
    real=real.replace('</body>','<script>'+fragment('personal.js')+'</scr'+'ipt>\n</body>');
    assert.ok(!/{{\w+}}/.test(real));
    const realErrors=[];page.on('pageerror',e=>realErrors.push(e.message));
    const target=practicesAll[17];
    mode='ok';extra={mode:'base',practiceId:target.id,applied:{waves:5,baseMs:120000,savedSeconds:23,tickSec:19.4,active:true,boost:1.24}};
    const serve=http.createServer((q,r)=>{
      if(q.url==='/')return r.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(real);
      return r.writeHead(q.url==='/api/personal'?200:503,{'content-type':'application/json'}).end(q.url==='/api/personal'?JSON.stringify(answer()):'{}');
    });
    await new Promise(r=>serve.listen(0,'127.0.0.1',r));
    try{
      await page.goto('http://127.0.0.1:'+serve.address().port+'/',{waitUntil:'load'});
      await page.waitForFunction(()=>document.getElementById('pn-state').textContent==='Активно');
      assert.equal(await page.locator('#pn').count(),1);
      const ids=await page.evaluate(()=>[...document.querySelectorAll('[id]')].map(e=>e.id));
      assert.equal(new Set(ids).size,ids.length,'no duplicate ids in the assembled panel');
      assert.equal(await page.locator('#call-title').textContent(),target.title===practicesAll[0].title?'':practicesAll[0].title,'reader starts elsewhere');
      await page.click('#pn-open');
      await page.waitForFunction(()=>document.getElementById('call-title').textContent!=='Деньги с неба');
      assert.equal(await page.locator('#call-title').textContent(),target.title,'reader shows the chosen practice');
      assert.equal(await page.locator('#words').textContent(),target.text);
      assert.equal(await page.locator('#practice-dialog').evaluate(d=>d.open),false,'dialog is closed again');
      assert.equal(await page.locator('#pn-step-action').textContent(),target.action);
      assert.match(await page.locator('#pn-next-mode').textContent(),/^Следующее усиление/);
      assert.equal(await t('pn-tick-actual'),'19,4 с');
      assert.equal(await t('pn-tick-plan'),'24 с','do not invert an already rounded interval');
      extra={cloud:{status:'offline',at:0,ticks:21,slot:3},sky:{status:'offline',kp:null,at:0}};
      await page.evaluate(()=>{const real=Date.now;Date.now=()=>real()+45000;document.dispatchEvent(new Event('visibilitychange'))});
      await page.waitForFunction(()=>document.getElementById('pn-cloud-status').textContent==='недоступно');
      assert.equal(await t('pn-slot'),'—','offline slot is a dash');assert.equal(await t('pn-cloud-at'),'—','zero timestamp is a dash');assert.equal(await t('pn-kp'),'—');assert.equal(await t('pn-kp-time'),'время неизвестно');
      for(const w of[1112,1280,390,360,320]){;
        await page.setViewportSize({width:w,height:800});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=0),'real panel overflow at '+w);
        assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll('#pn h3,#pn dt,#pn dd,#pn strong,#pn .pn-status,#pn .pn-num span,#pn .pn-label')].filter(e=>{const rg=document.createRange();rg.selectNodeContents(e);const tops=new Set([...rg.getClientRects()].map(r=>Math.round(r.top/4)));return tops.size>e.textContent.trim().split(/\s+/).filter(Boolean).length}).map(e=>e.tagName+':'+e.textContent)),[],'no midword breaks in the real panel at '+w);
      }
      assert.equal(await t('pn-tick-actual'),'19,2 с');
      assert.equal(await page.locator('#pn dt').filter({hasText:'Волн с выбранной фразой'}).count(),1);
      await page.setViewportSize({width:360,height:800});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=0),'no overflow in the real panel at 360');
      assert.deepEqual(realErrors.filter(e=>!/fetch|network|Load/i.test(e)),[]);
    }finally{await new Promise(r=>serve.close(r))}
    assert.deepEqual(errors,[]);
    console.log('personal-ui ok: stub page, failed poll, stale, tempo, widths 1280–320, real panel reader; polls '+hits);
  }finally{await browser.close().catch(()=>{})}
})().catch(e=>{console.error(e);process.exit(1)});
