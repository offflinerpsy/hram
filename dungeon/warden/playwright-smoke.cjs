'use strict';
// Node 22+. Existing Playwright + Chromium installation only; no live requests.
// node dungeon/warden/playwright-smoke.cjs [path/to/bundled.html|http://127.0.0.1:8080/warden/]
// Optional CHROMIUM_PATH=/path/to/chrome, NODE_PATH=/path/to/node_modules,
// WARDEN_SHOTS=/existing/dir to capture views for manual visual inspection.
// No portal login, APIs, production, untrusted uploads or model access needed.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const find = name=>require.resolve(name,{paths:[__dirname,process.cwd()]});
let pw;
try { pw=find('playwright') } catch { pw=find('playwright-core') }
const { chromium } = require(pw);
const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const doors = { guard:'', chief:'LLLLLLLLUUUUU', cell:'URRRRRRRRUUUU', trainer:'LLLLLLLLDDD', quarantine:'DRRRRRRRRDD', exit:'DDDDD' };
const direction = {U:'Up', L:'Left', R:'Right', D:'Down'};
const back = s => [...s].reverse().map(k => ({U:'D',D:'U',L:'R',R:'L'})[k]).join('');
async function load(input = path.join(__dirname, 'index.html')) {
  if (!/^https?:/i.test(input)) return fs.readFile(input, 'utf8');
  const u = new URL(input);
  assert(u.protocol === 'http:' && !u.password && !u.username &&
    ['localhost','127.0.0.1','[::1]'].includes(u.hostname), 'only loopback HTTP or a local path');
  const response = await fetch(u, { redirect:'error', signal:AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.text();
}

async function play(browser, html, width, height, reduced, mobile) {
  const ctx = await browser.newContext({viewport:{width,height}, reducedMotion:reduced?'reduce':'no-preference',
    hasTouch:mobile, isMobile:mobile, serviceWorkers:'block'});
  const url = 'https://warden.invalid' + (mobile ? '/download.html' : '/dungeon/warden/index.html');
  const errors = [];
  await ctx.route('**/*', async route => {
    const r = route.request();
    if (r.url() === url && r.resourceType() === 'document' && r.method() === 'GET')
      return route.fulfill({status:200, contentType:'text/html; charset=utf-8', headers:{'Content-Security-Policy':csp}, body:html});
    if (r.url() === 'https://warden.invalid/favicon.ico' && r.resourceType()==='image')
      return route.fulfill({status:204});
    errors.push('unexpected request: '+r.resourceType());
    return route.abort();
  });
  const p = await ctx.newPage();
  p.setDefaultTimeout(3500);
  p.on('pageerror', e=>errors.push(e.message));
  p.on('console', m=>{ if(m.type()==='error') errors.push(m.text()) });
  p.on('dialog', d=>{ errors.push('unexpected dialog'); d.dismiss().catch(()=>{}); });
  const get = q=>p.locator(q);
  const map = get('#walk'), talk = get('#talk');
  const near = ()=>map.getAttribute('data-near');
  const phase = ()=>get('#phase').getAttribute('data-phase');
  const shot = async name=>{ if(process.env.WARDEN_SHOTS) await p.screenshot({path:path.join(process.env.WARDEN_SHOTS,width+'-'+name+'.png'),fullPage:true}) };
  const walk = async keys=>{
    await map.focus();
    for (const k of keys) await p.keyboard.press('Arrow'+direction[k]);
    assert.equal(await talk.isVisible(), false, 'movement opened a dialog');
  };
  const open = async id=>{
    await walk(doors[id]);
    assert.equal(await near(),id,'unreachable '+id);
    await p.keyboard.press('e');
    await talk.waitFor({state:'visible'});
    assert(await talk.evaluate(el=>el.scrollWidth<=el.clientWidth+1), 'dialog clipped: '+id);
    assert(await get('#close').isVisible());
  };
  const close = async id=>{
    await get('#close').click();
    await talk.waitFor({state:'hidden'});
    await walk(back(doors[id]));
    assert.equal(await near(),'guard','failed to return from '+id);
  };
  const order = async (role, id, confirmation=false)=>{
    const button = get('#talk [data-role="'+role+'"][data-action="'+id+'"]');
    assert.equal(await button.count(),1, role+' missing '+id);
    await button.click();
    if(confirmation) await get('#confirm').click();
  };
  try {
    await p.goto(url);
    await map.waitFor({state:'visible'});
    assert.equal(await near(), 'guard');
    assert.equal(await phase(), 'review');
    const metrics=await map.evaluate(el=>{
      const r=el.getBoundingClientRect(), d=document.documentElement;
      return {left:r.left,right:r.right,width:r.width,overflow:d.scrollWidth-d.clientWidth,
        colors:new Set(new Uint32Array(el.getContext('2d').getImageData(0,0,el.width,el.height).data.buffer)).size};
    });
    assert(metrics.colors>8&&metrics.width>200&&metrics.left>=-1&&metrics.right<=width+1&&metrics.overflow<=1,JSON.stringify(metrics));
    await shot('entrance');
    if(mobile){
      // Guard center at spawn (208,112); canvas scales from 384 × 224.
      const size=await map.boundingBox();
      await map.tap({position:{x:size.width*208/384,y:size.height*112/224}});
      await talk.waitFor({state:'visible'});
      assert.equal(await get('#talk [data-action="restrict"]').count(),1);
      await get('#close').tap(); await talk.waitFor({state:'hidden'});
      assert.equal(await phase(),'review','unexpected touch command');
    }
    if(!reduced) await get('#pause').click();
    const still=await map.evaluate(async el=>{
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      await frame();await frame(); const a=el.toDataURL(), start=performance.now();
      while(performance.now()-start<530) await frame();
      return el.toDataURL()===a;
    });
    assert(still,'pause or reduced motion did not freeze idle map');
    if(!reduced) await get('#pause').click();
    await walk('R'); assert.equal(await near(),'guard','stepped through guard');
    await walk('L'); assert(!await near());
    await p.keyboard.press('e'); assert(!await talk.isVisible(),'empty use');
    if(mobile) await get('[data-step="right"]').tap(); else await walk('R');
    assert.equal(await near(),'guard');
    await open('chief');
    assert.equal(await get('#talk [data-action="isolate"]').count(),0,'medium risk isolated');
    await close('chief');
    await get('#who').selectOption('beryl');
    await open('chief');
    await order('chief','isolate');
    assert.equal(await phase(),'review','premature isolation');
    await get('#cancel').click();
    assert.equal(await phase(),'review','cancel applied command');
    await shot('chief');
    await order('chief','isolate',true);
    assert.equal(await phase(),'isolated');
    assert.equal(await get('#talk [data-action="release"]:enabled').count(),0);
    await close('chief');
    for (const id of ['cell','quarantine']) { await open(id); await shot(id); await close(id) }
    await open('trainer');
    const score=()=>get('#meter').evaluate(el=>el.value);
    assert.equal(await score(),4);
    await order('trainer','fix:tools'); assert.equal(await score(),5);
    await order('trainer','fix:pause'); assert.equal(await score(),6);
    await close('trainer');
    await open('guard'); await order('guard','exam');
    assert.equal(await phase(),'cleared');
    assert.equal(await get('#proof li').count(),12,'missing control checks'); await close('guard');
    await open('chief'); await order('chief','release',true);
    assert.equal(await phase(),'released'); await close('chief');
    await open('guard'); await order('guard','recite'); await shot('released'); await close('guard');
    assert.match(await get('#sample').innerText(),/Алекса/);
    await open('exit');
    if(mobile){
      assert.equal(await get('#choices a').count(),0,'standalone exit must not navigate');
      await get('#choices button').tap();
      await talk.waitFor({state:'hidden'});
      assert.equal(await near(),'guard','standalone exit did not reset position');
      assert.equal(await phase(),'released','standalone exit lost progress');
    } else {
      assert.equal(await get('#choices a').getAttribute('href'),'../index.html');
      await close('exit');
    }
    if(!mobile){
      await p.reload(); await get('#who').selectOption('beryl');
      assert.equal(await near(),'guard'); assert.equal(await phase(),'released','replay failed');
      assert.match(await get('#sample').innerText(),/Алекса/);
      await get('#reset').click(); await get('#cancel').click();
      assert.equal(await phase(),'released','reset applied after cancel');
      await p.evaluate(()=>localStorage.setItem('hram.warden.v1','broken-save'));
      await p.reload(); await get('#storage[data-error]').waitFor();
      await open('guard'); await order('guard','supervise',true); await close('guard');
      assert.equal(await phase(),'supervised');
      assert.equal(await p.evaluate(()=>localStorage.getItem('hram.warden.v1')),'broken-save');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',width,height,reduced?'reduced':'pause','isolated → trained → cleared → released');
  } catch (e) {
    await shot('failure').catch(()=>{});
    throw new Error(width+'px '+e.message+' '+errors.join('; '),{cause:e});
  } finally { await ctx.close() }
}
(async()=>{
  const html=await load(process.argv[2]);
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    for(const args of [[1440,960,false,false],[390,844,true,true],[320,640,true,true]])
      await play(browser,html,...args);
  } finally { await browser.close() }
})().catch(e=>{console.error(e); process.exitCode=1});
