const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const mode=process.argv[2],w=+process.argv[3],r='state/releases/p8-20261213',local='http://127.0.0.1:7788';
(async()=>{
 const b=await (w<761?webkit:chromium).launch();
 try{
 const p=await b.newPage({viewport:{width:w,height:w<=430?844:945},hasTouch:w<761});const errs=[];
 p.on('pageerror',e=>errs.push(e.message.slice(0,160)));p.setDefaultTimeout(2200);
 await p.route('**/*',q=>{
 const u=new URL(q.request().url());if(u.origin!==local)return q.abort();
 if(mode==='qa'&&u.pathname==='/')return q.fulfill({contentType:'text/html;charset=utf-8',body:fs.readFileSync(r+'/qa/index.html')});
 if(mode==='qa'&&u.pathname==='/api/memory')return q.fulfill({contentType:'application/json',body:fs.readFileSync(r+'/qa/memory.json')});
 return q.continue()});
 await p.goto(local+'/',{waitUntil:'domcontentloaded'});await p.waitForSelector('#series8:enabled');
 let snap=await p.evaluate(()=>[document.body.scrollWidth-innerWidth,document.body.scrollHeight,window.hramTargets().houses.length]);
 console.log('screen',w,snap,errs);assert.equal(snap[0],0);assert.equal(snap[2],10);
 await p.locator('#series8').click();await p.waitForSelector('#series-dialog8[open]');
 const get=async()=>p.evaluate(()=>({from:document.querySelector('.s8-topic').textContent.split(' · ')[0],width:document.querySelector('#series-dialog8').scrollWidth-innerWidth,phrase:document.querySelector('.s8-phrase').textContent.length,part:document.querySelector('.s8-part').textContent}));
 let a=await get();console.log('dialog',a);assert.equal(a.width,0);assert.ok(a.phrase>18);assert.equal(a.from,'Cloudflare');
 if(w===390)await p.screenshot({path:r+'/'+mode+'8-390.jpg',type:'jpeg',quality:56});
 await p.locator('#series8-pause').click();assert.equal(await p.locator('#series8-pause').textContent(),'Продолжить');
 await p.locator('#series8-pause').click();assert.equal(await p.locator('#series8-pause').textContent(),'Пауза');
 await p.locator('#series8-exit').click();assert.equal(await p.locator('dialog[open]').count(),0);
 await p.locator('header a[href="#p5"]').click();await p.waitForSelector('#p5:visible');await p.locator('#subnav7 a[href="#p4"]').click();await p.waitForSelector('#p4:visible'); console.log('gain',await p.locator('#gain8').evaluate(x=>[x.hidden,x.innerText.length,x.clientWidth]));
 await p.waitForSelector('#gain8:visible');assert.ok((await p.locator('#p4-cloud').innerText()).includes('Доля разных фраз'));
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.locator('header nav a[href="#temple"]').click();await p.waitForSelector('#series8:visible');assert.equal(await p.locator('#series8').isEnabled(),true);
 assert.deepEqual(errs,[]);console.log('PASS',mode,w)
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1})
