import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {setTimeout as wait} from 'node:timers/promises';
import vm from 'node:vm';
import {publicSnapshot} from '../../electronic-church/telemetry.mjs';
import {publicSnapshot as otherSnapshot} from '../panel/telemetry.mjs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const book=JSON.parse(read('molba/src/molba/gratitude.json'));
const html=read('electronic-church/public/index.html');

test('one shared catalogue, reversible reader, private prompts and no polling',()=>{
  const panel=html.split('<!-- gratitude:v1 -->')[1].split('<!-- /gratitude:v1 -->')[0];
  const body=panel.split('<script id="thanks-navigation">')[1].split('</script>')[0];
  assert.doesNotMatch(body,/fetch|setInterval|localStorage|sessionStorage/);
  assert.ok(html.indexOf('id="sound11"')<html.indexOf('id="thanks"'));
  const rows=book.lines.map((line,i)=>{
    assert(panel.includes('id="thanks-'+line.id+'"'));
    assert(panel.includes('>'+line.text+'</p>'));
    return {dataset:{themeName:line.theme,prompt:book.prompts[line.theme]},hidden:i!==0};
  });
  const ids={'thanks-lines':{children:rows},'thanks-prev':{},'thanks-next':{},'thanks-prompt':{},'thanks-position':{}};
  vm.runInNewContext(body,{document:{getElementById:id=>ids[id]}});
  const pos=()=>rows.findIndex(r=>!r.hidden);
  ids['thanks-prev'].onclick();
  assert.equal(pos(),23);
  for(let i=0;i<48;i++){
    ids['thanks-next'].onclick();
    assert.equal(rows.filter(r=>!r.hidden).length,1);
    assert.equal(pos(),i%24);
    assert.equal(ids['thanks-prompt'].textContent,rows[pos()].dataset.prompt);
  }
  for(const p of book.letter)assert(panel.includes('>'+p+'</p>'));
});

test('only plausible numeric pair totals, no inferred history or text',()=>{
  const data={workers:108,total_events:40,total_cycles:120,events_60s:0,money_60s:0,
    focus:{windfall:0,money_surprise:0,business_offer:0,reserve:0,debt_relief:0},
    running:true,updated_at:1000,growth:'fixed',money_weight:75,learned:0,
    learned_uses:0,ceiling:108,growth_steps:0,interval:120,corpus_size:4};
  for(const project of [publicSnapshot,otherSnapshot]){
    for(const g of [undefined,{pairs:true,cycles:1},{pairs:41,cycles:90},{pairs:2,cycles:1},
                    {pairs:0,cycles:20},{pairs:2,cycles:130}]){
      assert.equal(project({...data,gratitude:g},1000000).gratitude,undefined);
    }
    const result=project({...data,gratitude:{pairs:24,cycles:72,private:'never'}},1000000);
    assert.deepEqual(result.gratitude,{pairs:24,cycles:72});
    assert.equal(result.total_events,40);
  }
});

test('real offline city completes a four-person wave without double-counting and resumes', {timeout:30000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'hram-gratitude-'));
  const city=join(root,'electronic-church'),state=join(city,'state');
  let child;
  async function stop(){
    if(child&&child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');child.kill('SIGTERM');await done;}
  }
  t.after(async()=>{await stop();rmSync(root,{recursive:true,force:true});});
  mkdirSync(state,{recursive:true});
  const folder=join(root,'molba/src/molba');
  mkdirSync(folder,{recursive:true});mkdirSync(join(root,'molba/state'));
  writeFileSync(join(folder,'gratitude.json'),JSON.stringify(book));
  for(const name of ['server','telemetry','conductor','learning','personal','p4','city','pulse'])
    copyFileSync(new URL('../../electronic-church/'+name+'.mjs',import.meta.url),join(city,name+'.mjs'));
  writeFileSync(join(city,'personal-practices.json'),read('examples/personal-practices.json'));
  const config=JSON.parse(read('examples/liturgy.json'));
  config.resonance.tickSec=.15;
  // No external models, no personal files, no clock rollover in the synthetic state.
  writeFileSync(join(city,'liturgy.json'),JSON.stringify(config));
  writeFileSync(join(state,'state.json'),JSON.stringify({totalRites:77,startedAt:500,hourSlot:999999999}));
  writeFileSync(join(state,'last-feed.json'),JSON.stringify({totalRites:77,startedAt:500,
    feed:[{type:'rite',text:'Старый обряд',clan:'Ковен Пепла',gratitudeId:'g03'}]}));
  for(const pass of [0,1]){
    const listener=createServer().listen(0,'127.0.0.1');
    await once(listener,'listening');
    const port=listener.address().port;
    await new Promise(r=>listener.close(r));
    child=spawn(process.execPath,['server.mjs'],{cwd:city,env:{PATH:process.env.PATH,HRAM_OFFLINE:'1',CHURCH_PORT:String(port),CHURCH_HOST:'127.0.0.1'}});
    let log='';child.stderr.on('data',a=>log+=a);
    const get=async()=> (await fetch('http://127.0.0.1:'+port+'/api/state')).json();
    let value,early;
    for(let n=0;n<110;n++){
      if(child.exitCode!==null)assert.fail(log);
      try{value=await get();}catch{}
      if(value)early??=value;
      if(value?.cityThanks>=4*(pass+1))break;
      await wait(90);
    }
    assert.equal(early?.cityThanks,pass*4,log);
    assert.equal(value?.cityThanks,(pass+1)*4,log);
    assert.equal(value.totalRites,77+value.cityThanks);
    const ids=value.feed.filter(e=>e.type==='rite').map(e=>e.gratitudeId);
    assert.deepEqual(ids,book.lines.slice(0,4*(pass+1)).map(row=>row.id));
    await stop();
    assert.equal(JSON.parse(readFileSync(join(state,'state.json'))).cityThanks,value.cityThanks);
    assert(readFileSync(join(state,'chronicle.log'),'utf8').includes(book.lines[pass*4].text));
  }
});
