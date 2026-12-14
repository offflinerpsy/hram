const {chromium,webkit}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
const dir='state/releases/p10-20261213/',ui=fs.readFileSync(dir+'candidate.html','utf8'),mem=JSON.parse(fs.readFileSync(dir+'mem.json','utf8')),host='https://hram.example.workers.dev';
(async()=>{const width=Number(process.argv[2]),b=await (width<500?webkit:chromium).launch();
try{
 const p=await b.newPage({viewport:{width,height:894}}); p.setDefaultTimeout(2400);
 const errors=[];p.on('pageerror',e=>errors.push(e.message.slice(0,65)));
 await p.route('**/*',async r=>{const u=new URL(r.request().url()); if(u.origin!==host)return r.abort();
 if(u.pathname==='/')return r.fulfill({body:ui,contentType:'text/html;charset=utf-8'});
 if(u.pathname==='/api/memory')return r.fulfill({json:mem});
 return r.fulfill({status:503,body:''})});
 await p.goto(host+'/#memory',{waitUntil:'domcontentloaded'});
 const box=p.locator('#lab10'); await box.locator('summary').click();
 for(const t of ['spacing','rhythm','music','wording']){
  await box.locator('[data-tab="'+t+'"]').click();
  assert.equal(await box.locator('.p10-paper').count(),3);
  assert.equal(await box.locator('.p10-metric').count(),3);
  assert.match(await box.locator('.p10-paper').first().getAttribute('href'),/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/$/);
 }
 await box.locator('input').fill('19493324');assert.equal(await box.locator('.p10-paper').count(),1);
 await box.locator('input').fill('');await box.locator('button').last().click();assert.equal(await box.locator('.p10-paper').count(),8);
 const delta=await box.evaluate(x=>x.scrollWidth-x.clientWidth);assert(delta<=1);assert.equal(await p.locator('#p9-recording audio').count(),1);
 assert.equal(errors.length,0,errors.join('|'));console.log(width,'OK',delta,'overflow 4 tabs + search + pagination + voice');
}finally{await b.close()}})().catch(e=>{console.log(e.message.slice(0,180));process.exitCode=1});
