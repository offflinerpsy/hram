// Usage: NODE_PATH=/opt/homebrew/lib/node_modules node tests/p5-ui.cjs
// P5 fragments on a stub page in a throwaway browser. The only network is a fake GET /api/p5.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.join(__dirname,'../panel',f),'utf8');
const html=read('p5.html'),css=read('p5.css'),js=read('p5.js');
assert.ok(!/<\/?script/i.test(js),'p5.js holds no script tag');
for(const [name,src] of [['html',html],['js',js]])assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|\son\w+="/i.test(src),name+' builds no markup or inline handlers');
assert.ok(!/https?:\/\//.test((js.match(/fetch\([^)]*\)/g)||[]).join('')),'fetch only relative');
assert.deepEqual((js.match(/fetch\(/g)||[]).length,1,'a single request type');
assert.match(js,/fetch\('\/api\/5?p?5?/); assert.match(js,/fetch\('\/api\/p5'/,'fetches GET /api/p5 only');
const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size,'ids are unique');
assert.ok(ids.every(i=>i==='p5'||i.startsWith('p5-')),'ids are prefixed');
for(const m of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'js id '+m[1]+' exists in html');
const TOPICS=['windfall','money_surprise','business_offer','reserve','debt_relief'];
const XSS='<img src=x onerror=window.__p5xss=1>';
function answer(shift,extra){
  const now=Date.now()-(shift||0);
  return Object.assign({at:now,version:1,
    cloud:{at:now-500,runs:31,calls:62,compared:40,agreed:30,wins:16,kept:12,level:2,model:'gpt '+XSS,method:'пара фраз',
      reason:'Сравнение по техническим признакам',
      ideas:[{topic:'reserve',text:'Запас уже со мной '+XSS,at:now-1000,method:'суффикс'},{topic:'windfall',text:'Удача рядом',at:now-5000,method:'синоним'},{topic:'reserve',text:'Мой запас растёт тихо',at:now-9000,method:''}],
      last:{topic:'reserve',before:'Запас придёт',after:'Запас уже со мной',choice:'B',reason:'Короче и без обещания '+XSS},
      arms:[{name:'Суффикс',n:20,wins:12},{name:'Синоним',n:20,wins:4}],
      papers:[{title:'Sampling <b>'+XSS,url:'https://arxiv.org/abs/1706.03762',year:2017,method:'transformer'},{title:'Doi paper',url:'https://doi.org/10.1000/x',year:2020,method:'m'},
        {title:'Bad host',url:'https://evil.arxiv.org/abs/1',year:2021,method:'m'},{title:'Http',url:'http://arxiv.org/abs/2',year:2021,method:'m'},{title:'Script',url:'javascript:alert(1)',year:2021,method:'m'},{title:'No url',year:2022,method:'m'}],
      researchAt:now-86400000},
    local:{selected:31,read:12,unique:7,round:3}},extra||{});
}
let mode='ok',hits=0,served=0;
const requests=[];
process.on('unhandledRejection',e=>{if(!/closed/i.test(String(e&&e.message)))console.error('unhandled',e)});
const baseCss=':root{--text:#eee;--gold:#d9b45b;--rule:#1b2740;--dim:#22304d;--faint:#8a94a8;--mint:#7fd3b5;--serif:Georgia,serif}body{margin:0;padding:0 24px;background:#060a12;color:var(--text);font:16px/1.5 system-ui}.tag{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px}';
(async()=>{
  const browser=await chromium.launch();const errors=[];
  try{
    const page=await browser.newPage({viewport:{width:1112,height:800}});
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>requests.push(r.method()+' '+new URL(r.url()).pathname));
    await page.clock.install();
    await page.route('**/api/p5',route=>{
      hits++;
      if(mode==='fail')return route.fulfill({status:503,contentType:'application/json',body:'{}'});
      if(mode==='empty')return route.fulfill({status:200,contentType:'application/json',body:'{}'});
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(answer(mode==='stale'?400000:0))});
    });
    const doc='<html lang="ru"><head><meta charset="utf-8"><style>'+baseCss+css+'</style></head><body><main>'+html+'</main><script>'+js+'<\/script></body></html>';
    const server=http.createServer((q,r)=>{served++;r.writeHead(200,{'content-type':'text/html; charset=utf-8'}).end(doc)});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const url='http://127.0.0.1:'+server.address().port;
    const state=()=>page.locator('#p5').getAttribute('data-status');
    const txt=id=>page.locator('#'+id).innerText();
    const waitState=st=>page.waitForFunction(x=>document.getElementById('p5').getAttribute('data-status')===x,st,{timeout:8000});
    try{
      await page.goto(url);await page.clock.runFor(500);await page.waitForTimeout(300);
      assert.equal(await state(),'live','fresh data is live');
      assert.match(await txt('p5-state'),/^Активно · /,'status shows data time');
      // last pair and the real judge choice
      assert.equal(await txt('p5-before'),'Запас придёт');assert.equal(await txt('p5-after'),'Запас уже со мной');
      assert.match(await txt('p5-verdict'),/^Судья выбрал B — новая редакция/,'judge choice shown as is');
      assert.match(await txt('p5-last-reason'),/^Короче и без обещания <img/,'reason as text');
      assert.equal(await page.locator('#p5 img').count(),0,'strings never become elements');
      assert.equal(await page.evaluate(()=>window.__p5xss||0),0,'no handler executed');
      assert.equal(await page.locator('#p5-verdict').evaluate(n=>n.closest('#p5').dataset.choice),'B');
      // metrics
      assert.equal(await txt('p5-m-compared'),'40');assert.match(await txt('p5-m-compared-note'),/Согласий 30 · 75%/,'agreed share');
      assert.equal(await txt('p5-m-wins'),'16');assert.match(await txt('p5-m-kept-note'),/Уровень 2 из 3/);
      assert.equal(await txt('p5-m-read'),'12');assert.match(await txt('p5-m-read-note'),/Из 31 выбора · новых 7 · раунд 3/);
      // topics: five, in contract order, Russian labels
      assert.deepEqual(await page.locator('#p5-tabs button').evaluateAll(b=>b.map(x=>x.dataset.p5Topic)),TOPICS,'five topics in order');
      assert.equal(await page.locator('#p5-tabs button').nth(2).innerText(),'Свобода выбора','business_offer is not about deals');
      // history per topic, newest first, real ideas only
      assert.deepEqual(await page.locator('#p5-ideas p').allInnerTexts(),['Удача рядом'],'first topic selected by default');
      await page.locator('#p5-tabs button[data-p5-topic="reserve"]').click();
      assert.deepEqual(await page.locator('#p5-ideas p').allInnerTexts(),['Запас уже со мной <img src=x onerror=window.__p5xss=1>','Мой запас растёт тихо'],'reserve history newest first');
      assert.match(await txt('p5-ideas'),/метод не указан/,'empty method is honest');
      await page.locator('#p5-tabs button[data-p5-topic="windfall"]').click();
      assert.deepEqual(await page.locator('#p5-ideas p').allInnerTexts(),['Удача рядом'],'windfall history');
      await page.locator('#p5-tabs button[data-p5-topic="debt_relief"]').click();
      assert.match(await txt('p5-ideas'),/ещё нет/,'empty topic is honest');
      assert.doesNotMatch(await txt('p5-ideas')+txt('p5-ideas-all'),/Запас|Удача рядом/,'history of other topics does not leak');
      // judge and arms
      assert.equal(await txt('p5-judge'),'Модель\ngpt <img src=x onerror=window.__p5xss=1>\nМетод\nпара фраз\nЗапусков\n31\nВызовов\n62','judge facts');
      assert.match(await txt('p5-arms'),/Суффикс[\s\S]*12 из 20[\s\S]*Синоним[\s\S]*4 из 20/,'arms with wins of n');
      // links: only https on the five allowed hosts
      const hrefs=await page.locator('#p5-papers a').evaluateAll(a=>a.map(x=>[x.getAttribute('href'),x.target,x.rel]));
      assert.deepEqual(hrefs,[['https://arxiv.org/abs/1706.03762','_blank','noopener noreferrer'],['https://doi.org/10.1000/x','_blank','noopener noreferrer']],'only allowed https links');
      assert.equal(await page.locator('#p5-papers li').count(),6,'rejected urls stay as plain titles');
      assert.match(await page.locator('#p5-papers').textContent(),/Bad host[\s\S]*Http[\s\S]*Script[\s\S]*No url/);
      assert.equal(await page.locator('#p5-papers b').count(),0,'title markup dropped');
      assert.match(await txt('p5-research-at'),/^Источники проверены /);
      // loop and visibility
      const before=hits;await page.clock.runFor(21000);await page.waitForTimeout(400);
      assert.ok(hits-before>=1&&hits-before<=2,'reads about every 10 s ('+(hits-before)+')');
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
      const hidden=hits;await page.clock.runFor(30000);await page.waitForTimeout(300);assert.equal(hits,hidden,'no reads on hidden tab');
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});
      await page.waitForFunction(()=>true);await page.clock.runFor(100);await page.waitForTimeout(300);assert.equal(hits,hidden+1,'reads when visible again');
      // stale, failure, empty
      mode='stale';await page.clock.runFor(10000);await waitState('cached');
      assert.doesNotMatch(await page.locator('#p5').innerText(),/NaN|undefined|Invalid Date|null|Infinity/,'no false values when stale');
      mode='fail';const h1=hits;await page.clock.runFor(10000);while(hits===h1)await page.waitForTimeout(50);await page.waitForTimeout(300);
      assert.equal(await state(),'cached','failed read keeps last data as cached');
      mode='empty';await page.clock.runFor(10000);await page.waitForFunction(()=>document.getElementById('p5-m-compared').textContent==='—',null,{timeout:8000});
      assert.doesNotMatch(await page.locator('#p5').innerText(),/NaN|undefined|Invalid Date|null|Infinity|\[object/,'no false values on empty body');
      assert.match(await txt('p5-verdict'),/Пока нет сравнённой пары/,'no pair is stated, not invented');
      assert.match(await txt('p5-ideas'),/ещё нет/,'no invented phrases');
      // offline from start
      mode='fail';
      const p2=await browser.newPage({viewport:{width:1112,height:800}});p2.on('pageerror',e=>errors.push(e.message));
      await p2.clock.install();await p2.goto(url);await p2.clock.runFor(500);await p2.waitForTimeout(300);
      assert.equal(await p2.locator('#p5').getAttribute('data-status'),'offline','no data is offline');
      assert.doesNotMatch(await p2.locator('#p5').innerText(),/NaN|undefined|Invalid Date|null|Infinity/,'no false values offline');
      await p2.close();mode='ok';
      // partial body: cloud only
      const p3=await browser.newPage({viewport:{width:1112,height:800}});p3.on('pageerror',e=>errors.push(e.message));
      await p3.route('**/api/p5',rt=>rt.fulfill({status:200,contentType:'application/json',body:JSON.stringify({at:Date.now(),cloud:{last:{choice:'tie'}}})}));
      await p3.goto(url);await p3.waitForTimeout(400);
      assert.match(await p3.locator('#p5-verdict').innerText(),/ничья/,'tie shown');
      assert.doesNotMatch(await p3.locator('#p5').innerText(),/NaN|undefined|Invalid Date|null|Infinity/,'no false values on partial body');
      await p3.close();
      // layout: desktop 1112 and mobile 360
      await page.clock.runFor(10000);await waitState('live');
      const sizes={};
      for(const [w,h] of [[1112,800],[360,740]]){
        await page.setViewportSize({width:w,height:h});await page.waitForTimeout(80);
        const m=await page.evaluate(()=>{const r=document.getElementById('p5').getBoundingClientRect();
          const bad=[...document.querySelectorAll('#p5 button, #p5 strong, #p5 dd, #p5 li')].filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).length;
          return {spill:document.documentElement.scrollWidth-innerWidth,tall:Math.round(r.height),bad}});
        sizes[w]=m;
        assert.ok(m.spill<=0,w+': no horizontal spill '+m.spill);
        assert.equal(m.bad,0,w+': no clipped text');
        assert.ok(m.tall<=h*3,w+': fits three screens ('+m.tall+'px of '+h+')');
      }
      assert.ok(await page.locator('#p5-details[open]').count()===0,'details start collapsed');
      await page.locator('#p5-papers-summary').click();assert.equal(await page.locator('#p5-papers-details').getAttribute('open'),'','links expand');
      // only GET /api/p5 besides the page itself
      assert.deepEqual([...new Set(requests)],['GET /','GET /api/p5'],'no other requests: '+[...new Set(requests)].join(', '));
      assert.deepEqual(errors,[],'no page errors');
      console.log(JSON.stringify({ok:true,hits,served,sizes}));
    }finally{server.close()}
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
