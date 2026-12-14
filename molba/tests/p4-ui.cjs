// Usage: NODE_PATH=$(npm root -g) node tests/p4-ui.cjs
// P4 fragments on a stub page in a throwaway browser. The only network is a fake GET /api/p4.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.join(__dirname,'../panel',f),'utf8');
const html=read('p4.html'),css=read('p4.css'),js=read('p4.js');
assert.ok(!/<\/?script/i.test(js),'p4.js holds no script tag');
for(const [name,src] of [['html',html],['js',js]])assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\son\w+="/i.test(src),name+' builds no markup or inline handlers');
const idsIn=src=>[...src.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
const ids=idsIn(html);
assert.equal(ids.length,new Set(ids).size,'ids are unique');
assert.ok(ids.length>20&&ids.every(i=>i==='p4'||i.startsWith('p4-')),'ids are prefixed');
for(const m of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'js id '+m[1]+' exists in html');
for(const sel of ['p4-hours','p4-events','p4-counts','p4-cloud','p4-bars','p4-strat','p4-cal','p4-hours-body'])assert.ok(ids.includes(sel),'html has #'+sel);
for(const cls of ['p4-formulas','p4-thompson','p4-horizon','p4-sky'])assert.ok(html.includes('p4-tile '+cls),'html has .'+cls);
for(const cls of ['p4-formulas','p4-thompson','p4-horizon','p4-sky'])assert.ok(css.includes('.'+cls+'{'),'css places .'+cls);
const TOPICS=['windfall','money_surprise','business_offer','reserve','debt_relief'];
const XSS='<img src=x onerror=window.__p4xss=1>';
function answer(shift){
  const now=Date.now()-(shift||0);
  const hours=Array.from({length:48},(_,i)=>({start:now-2*3600000+i*3600000,end:now-2*3600000+(i+1)*3600000,boost:1+(i%3)*.5,planet:'Планета '+(i+1)}));
  const events=Array.from({length:20},(_,i)=>({at:now+(i-5)*9*60000,label:'Событие '+(i+1)}));
  return {v:1,at:now,tickSec:19.2,lastText:{id:7,text:'Достаток — привычка',topic:'windfall',at:now-1200,slot:2},
    cloud:{at:now-500,ticks:120,size:33,counts:[40,30,20,15,35],best:3,aiCalls:12,aiOk:11,coherence:.73},
    plan:{at:now,until:now+50*60000,focus:true,boost:2,next:now+3*60000,reason:'Час '+XSS,
      events:[{at:now+5*60000,label:'Фаза '+XSS},{at:now-2*60000,label:'Прошло'}],
      hours:[{start:now+10*60000,end:now+70*60000,boost:3,planet:'Юпитер'},...hours],events:[{at:now+5*60000,label:'Фаза '+XSS},{at:now-2*60000,label:'Прошло'},...events]},
    lab:{at:now,choices:31,created:120,accepted:44,used:9,unique:7,round:3,
      strategies:[{name:'A '+XSS,trials:20,mean:.8},{name:'B',trials:11,mean:.4}],
      picks:[{id:1,topic:'reserve',text:'Запас растёт тихо '+XSS,arm:'Мягкий тон',score:.9,source:'cloud'},{id:2,topic:'windfall',text:'Деньги приходят легко',arm:'Образный',score:.5,source:'local'}]},
    applied:{at:now-1000,waves:20,completed:18,matched:6,waitMs:40000,baseMs:5000,policy:'steady',throttled:true,lastText:'Достаток — привычка'}};
}
let mode='ok',hits=0,served=0;
process.on('unhandledRejection',e=>{if(!/closed/i.test(String(e&&e.message)))console.error('unhandled',e)});
const baseCss=':root{--text:#eee;--gold:#d9b45b;--rule:#1b2740;--dim:#22304d;--faint:#8a94a8;--mint:#7fd3b5;--serif:Georgia,serif}body{margin:0;padding:0 24px;background:#060a12;color:var(--text);font:16px/1.5 system-ui}.eyebrow{font:11px/1.35 system-ui;letter-spacing:.16em;text-transform:uppercase;color:#d9c2a4}.tag{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px}h2,h3{font-family:var(--serif);font-weight:400}';
(async()=>{
  const browser=await chromium.launch();const errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1112,height:800}});
    page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install();
    await page.route('**/api/p4',route=>{
      hits++;
      if(mode==='fail')return route.fulfill({status:503,contentType:'application/json',body:'{}'});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(answer(mode==='stale'?400000:0))});
    });
    const doc='<html lang="ru"><head><meta charset="utf-8"><style>'+baseCss+css+'</style></head><body><main>'+html+'</main><script>'+js+'<\/script></body></html>';
    const server=http.createServer((q,r)=>{served++;r.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(doc)});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const url='http://127.0.0.1:'+server.address().port;
    const state=()=>page.locator('#p4').getAttribute('data-status');
    const txt=id=>page.locator('#'+id).innerText();
    const waitState=async(p,st)=>{await p.waitForFunction(x=>document.getElementById('p4').getAttribute('data-status')===x,st,{timeout:8000})};
    try{
      await page.goto(url);await page.clock.runFor(500);
      assert.equal(await state(),'live','fresh data is live');
      assert.match(await txt('p4-state'),/^Активно · \d\d:\d\d/,'status shows data time');
      assert.deepEqual(await page.locator('#p4-tabs button').evaluateAll(b=>b.map(x=>x.dataset.p4Topic)),TOPICS,'five topics in order');
      assert.equal(await txt('p4-text'),'Достаток — привычка','confirmed text in its own topic');
      assert.match(await txt('p4-f-src'),/windfall|Внезапные деньги/,'confirmed text bound to its topic');
      await page.locator('#p4-tabs button[data-p4-topic="money_surprise"]').click();
      assert.match(await txt('p4-text'),/показан только последний результат/,'confirmed text never leaks to another topic');
      assert.doesNotMatch(await txt('p4-text'),/Достаток/);
      await page.locator('#p4-tabs button[data-p4-topic="windfall"]').click();
      assert.equal(await txt('p4-m-tick'),'19,2 с','real tick rate');
      assert.match(await txt('p4-m-tick-note'),/Замедлено/,'throttle shown');
      assert.match(await txt('p4-m-plan'),/^×2,00$/,'boost with two decimals');
      assert.match(await txt('p4-m-waves-note'),/Совпадений 6/,'matched shown');
      assert.match(await txt('p4-m-used-note'),/Вариантов за раунд 31/,'lab choices shown');
      assert.match(await txt('p4-cloud'),/Кандидатов в минуту\s*—/,'no fake rate before two cloud reads');
      assert.match(await txt('p4-cloud'),/Вызовов LLM\s*12/,'LLM calls separate');
      assert.match(await txt('p4-cloud'),/Проходов Cloudflare\s*120/,'numeric candidates separate');
      assert.match(await txt('p4-cloud'),/Согласованность чисел\s*73%/,'coherence as a numeric score');
      assert.doesNotMatch(await txt('p4'),/Связност/,'not presented as quality');
      assert.match(await txt('p4-counts'),/Создано 120[\s\S]*Допущено 44[\s\S]*Использовано 9/,'generated / accepted / used');
      assert.match(await txt('p4-strat'),/A <img[\s\S]*20 опытов · 0,80/,'Thompson stats as text');
      assert.match(await txt('p4-counts-topics'),/Кандидаты по темам: Внезапные деньги 40/,'counts by topic');
      assert.equal(await page.locator('#p4-strat b').first().innerText(),'A '+XSS,'markup string kept literal');
      assert.equal(await page.locator('#p4 img').count(),0,'strings never become elements');
      assert.equal(await page.evaluate(()=>window.__p4xss||0),0,'no handler executed');
      assert.equal(await page.locator('#p4-hours li').count(),8,'next eight hours in the feed');
      assert.equal(await page.locator('#p4-hours-body tr').count(),47,'current and 46 upcoming hours readable in the table');
      assert.match(await page.locator('#p4-hours-body tr').nth(1).textContent(),/\d\d:\d\d – \d\d:\d\dЮпитер×3,00$/,'table row with date and two-decimal boost');
      assert.match(await txt('p4-hours-summary'),/47/,'summary names the count');
      assert.equal(await page.locator('#p4-events li').count(),4,'next events in the feed');
      assert.equal(await page.locator('#p4-events-all li').count(),22,'every plan event in the expandable calendar');
      assert.match(await page.locator('#p4-events-all').textContent(),/Было · Событие 1[\s\S]*Событие 20/,'past events marked');
      assert.match(await txt('p4-reason'),/^Час <img/,'plan reason as text');
      assert.equal(await page.locator('#p4 .p4-eyebrow').textContent(),'Личный цикл · Минск','header');
      assert.doesNotMatch(await txt('p4'),/P3|P4/,'no release jargon');
      assert.match(await txt('p4-m-tick-note'),/Замедлено/,'throttle label');
      await page.locator('#p4-m-tick-note').evaluate(()=>{});
      assert.match(await txt('p4-cal'),/Окно выбора[\s\S]*Событие ·[\s\S]*Час · Юпитер[\s\S]*Конец усиления/,'calendar sorted by time');
      assert.doesNotMatch(await txt('p4'),/Прошло|Сатурн/,'past entries are not listed');
      // new picks switch
      await page.locator('#p4-v-lab').click();
      assert.equal(await txt('p4-text'),'Деньги приходят легко','lab pick for windfall');
      assert.match(await txt('p4-text-meta'),/локально · Образный · всего 1 вариант/,'source, Russian arm and count');
      await page.locator('#p4-tabs button[data-p4-topic="reserve"]').click();
      assert.match(await txt('p4-text'),/^Запас растёт тихо/,'pick text for reserve');
      assert.match(await txt('p4-text-meta'),/облако · Мягкий тон/,'cloud source and Russian arm shown');
      await page.locator('#p4-tabs button[data-p4-topic="debt_relief"]').click();
      assert.match(await txt('p4-text'),/пока нет/,'empty topic is honest');
      await page.locator('#p4-v-applied').click();
      assert.match(await txt('p4-text'),/показан только последний результат/,'confirmed text stays in its own topic');
      await page.locator('#p4-tabs button[data-p4-topic="windfall"]').click();
      assert.equal(await txt('p4-text'),'Достаток — привычка','applied view restored');
      // loop and visibility
      const before=hits;await page.clock.runFor(21000);
      assert.ok(hits-before>=1&&hits-before<=2,'reads about every 10 s ('+(hits-before)+')');
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
      const hidden=hits;await page.clock.runFor(30000);await page.waitForTimeout(300);assert.equal(hits,hidden,'no reads on hidden tab');
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
      await page.clock.runFor(100);await page.waitForTimeout(300);assert.equal(hits,hidden+1,'reads when visible again');
      assert.match(await txt('p4-cloud'),/Кандидатов в минуту\s*\d/,'rate appears after two cloud reads');
      // stale and failure
      mode='stale';await page.clock.runFor(10000);await waitState(page,'cached');
      assert.doesNotMatch(await txt('p4'),/NaN|undefined|Invalid Date|null|Infinity/,'no false values when stale');
      mode='fail';const h1=hits;await page.clock.runFor(10000);      while(hits===h1)await page.waitForTimeout(50);await page.waitForTimeout(300);
      assert.equal(await state(),'cached','failed read keeps last data as cached');
      assert.equal(await txt('p4-text'),'Достаток — привычка','data survives a failed read');
      mode='ok';await page.clock.runFor(10000);await waitState(page,'live');
      // never confirmed → new variants by default; string-only lastText shows with no topic
      const p3=await browser.newPage({viewport:{width:1112,height:800}});p3.on('pageerror',e=>errors.push(e.message));
      await p3.route('**/api/p4',rt=>{const b=answer();delete b.lastText;delete b.applied.lastText;return rt.fulfill({status:200,contentType:'application/json',body:JSON.stringify(b)})});
      await p3.goto(url);await p3.waitForTimeout(300);
      assert.equal(await p3.locator('#p4-v-lab').getAttribute('aria-pressed'),'true','starts on new variants when never confirmed');
      const p4p=await browser.newPage({viewport:{width:1112,height:800}});
      await p4p.route('**/api/p4',rt=>{const b=answer();delete b.lastText;return rt.fulfill({status:200,contentType:'application/json',body:JSON.stringify(b)})});
      await p4p.goto(url);await p4p.waitForTimeout(300);
      assert.equal(await p4p.locator('#p4-v-applied').getAttribute('aria-pressed'),'true','string-only lastText counts as confirmed');
      assert.match(await p4p.locator('#p4-text-meta').innerText(),/тема не указана/);
      await p3.close();await p4p.close();
      // offline from start
      mode='fail';
      const p2=await browser.newPage({viewport:{width:1112,height:800}});p2.on('pageerror',e=>errors.push(e.message));
      await p2.clock.install();await p2.goto(url);await p2.clock.runFor(500);await p2.waitForTimeout(300);
      assert.equal(await p2.locator('#p4').getAttribute('data-status'),'offline','no data is offline');
      assert.doesNotMatch(await p2.locator('#p4').innerText(),/NaN|undefined|Invalid Date|null|Infinity/,'no false values offline');
      await p2.close();mode='ok';
      // layout: desktop 1112 and mobile 360
      const sizes={};
      for(const [w,h] of [[1112,800],[360,740]]){
        await page.setViewportSize({width:w,height:h});await page.waitForTimeout(60);
        const m=await page.evaluate(()=>{const r=document.getElementById('p4').getBoundingClientRect();
          const bad=[...document.querySelectorAll('#p4 button, #p4 strong, #p4 dd, #p4 li')].filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).length;
          return {spill:document.documentElement.scrollWidth-innerWidth,tall:Math.round(r.height),bad,list:[...document.querySelectorAll('#p4 button, #p4 strong, #p4 dd, #p4 li')].filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>x.tagName+'#'+x.id+'.'+x.className+' "'+(x.textContent||'').slice(0,40)+'"')}});
        sizes[w]=m;
        assert.ok(m.spill<=0,w+': no horizontal spill '+m.spill);
        assert.equal(m.bad,0,w+': no clipped text');
        assert.ok(m.tall<=h*3,w+': fits three screens ('+m.tall+'px of '+h+')');
      }
      await page.locator('#p4-hours-summary').click();
      assert.equal(await page.locator('#p4-hours-details').getAttribute('open'),'','hours table opens');
      await page.locator('#p4-events-summary').click();
      assert.equal(await page.locator('#p4-events-details').getAttribute('open'),'','events calendar opens');
      assert.deepEqual(errors,[],'no page errors');
      console.log(JSON.stringify({ok:true,hits,served,sizes}));
    }finally{server.close()}
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
