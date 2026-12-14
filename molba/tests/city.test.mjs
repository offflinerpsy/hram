import test from 'node:test';
import assert from 'node:assert/strict';
import {createCity} from '../panel/city.mjs';
const people=['I','II'].map((clan,i)=>({id:clan+'-1',clan,name:'Голос',count:i,chief:i===1,lastRiteAt:0}));
const ev={type:'rite',clan:'II',shaman:'Голос',ts:150,rite:'Свет',text:'Старая летопись',private:'skip'};

test('only verified plan marker survives in a resident history, separate from text source',()=>{
  const city=createCity(people);
  city.remember({...ev,order:'d1',source:'corpus'});
  city.remember({...ev,ts:200,order:'unsafe',source:'model'});
  const next=createCity(people,{recent:city.exportHistory()}).person('II-1').recent;
  assert.equal(next[0].order,undefined);
  assert.equal(next[1].source,'corpus');
  assert.equal(next[1].order,'d1');
});

test('same name in different houses is resolved independently, transport never invents work',()=>{
  const city=createCity(people,{feed:[ev,ev]},()=>450);
  assert.equal(city.person('I-1').recent.length,0);
  assert.equal(city.person('II-1').recent.length,1);
  assert(!JSON.stringify(city.person('II-1')).includes('skip'));
  assert.equal(city.person('unlisted'),null);
  city.schedule(530,['I-1'],'wave');
  assert.equal(city.person('I-1').next.at,530);
  assert.equal(city.person('II-1').next,null);
  assert.equal(city.begin(people[0],'Новый обряд','rite'),true);
  assert.equal(city.begin(people[0],'Чужой обряд','rite'),false);
  assert.equal(city.snapshot().jobs[0].since,450);
  assert.equal(city.person('I-1').active.rite,'Новый обряд');
  city.end(people[0]);
  assert.equal(city.person('I-1').active,null);
  assert.equal(city.person('I-1').recent.length,0);
});
test('restart retains the actual last six events, deduplicates feed and includes common rites',()=>{
  const city=createCity(people);
  for(let i=0;i<12;i++)city.remember({...ev,ts:i,actor:'I-1'});
  const all={type:'resonance',ts:16,rite:'Общий хор',text:'Вместе'};
  city.remember(all);
  const after=createCity(people,{feed:[all],recent:city.exportHistory()});
  assert.deepEqual(after.person('I-1').recent.map(x=>x.ts),[16,11,10,9,8,7]);
  assert.equal(after.person('II-1').recent.length,1);
  assert.equal(after.person('I-1').count,0);
});
