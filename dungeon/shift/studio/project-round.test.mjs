import { projectRound } from './project-round.mjs';
const at=1797360000000, asOf=at+60000;
const receipt={at,hash:'a'.repeat(64),unique:15,maxCos:.91,indexed:true,ready:true};
const audio={at,unique:15,produced:at+5000,original:8,baseline:6,final:5,
  path:'voice/'+at+'.mp3',solver:'held-karp',audit:false,
  size:35000,sha256:'b'.repeat(64),order:Array.from({length:16},(_,i)=>15-i)};
const artifact={size:35000,sha256:'b'.repeat(64)};
const args={receipt,audio,artifact,asOf};
let count=0;
function ok(value,label) { if (!value) throw Error(label); count++; }
function expect(changes,state,reason) {
  const result=projectRound({...args,...changes});
  ok(result.state===state && result.reason===reason, reason);
  if(state!=='verified') ok(!('after' in result),'No scores from failed evidence');
}
expect({},'verified','receipts_match');
expect({asOf:at-1},'unknown','no_valid_round');
expect({receipt:null},'unknown','no_valid_round');
expect({receipt:{...receipt,unique:17}},'blocked','invalid_receipt');
expect({receipt:{...receipt,maxCos:NaN}},'blocked','invalid_receipt');
expect({receipt:{...receipt,hash:''}},'blocked','invalid_receipt');
expect({receipt:{...receipt,indexed:1}},'pending','not_indexed');
expect({audio:null},'pending','awaiting_voice');
expect({audio:{...audio,at:at-1}},'pending','awaiting_voice');
expect({audio:{...audio,at:at+1}},'blocked','different_round');
for(const bad of [{path:'voice/0.mp3'},{audit:true},{unique:14},{solver:null},
  {produced:at-1},{produced:asOf+1}])
  expect({audio:{...audio,...bad}},'blocked','inconsistent_voice');
for(const bad of [null,[...audio.order.slice(0,15)],Array(16).fill(1),[...audio.order.slice(1),16]])
  expect({audio:{...audio,order:bad}},'blocked','invalid_order');
for(const bad of [{baseline:9},{final:7},{original:Infinity},{final:null}])
  expect({audio:{...audio,...bad}},'blocked','invalid_comparison');
expect({artifact:null},'pending','awaiting_artifact');
expect({artifact:{...artifact,size:30000}},'blocked','artifact_mismatch');
expect({artifact:{...artifact,sha256:'c'.repeat(64)}},'blocked','artifact_mismatch');
expect({audio:{...audio,original:5.999996,baseline:6}},'verified','receipts_match');
const x=projectRound({...args,receipt:{...receipt,other:'not-for-output'},
  audio:{...audio,private:'not-for-output'}});
ok(JSON.stringify(x)===JSON.stringify({roundAt:at,state:'verified',reason:'receipts_match',
  producedAt:audio.produced,distinct:15,repeated:1,similar:true,before:8,baseline:6,after:5}),'whitelist');
ok(Object.isFrozen(x),'immutable view');
const rounds=new Map();
for(const a of [null,audio,audio]) {
  const view=projectRound({...args,audio:a});
  if (view.roundAt!==null) rounds.set(view.roundAt,view);
}
ok(rounds.size===1 && rounds.get(at).state==='verified','replace, do not duplicate');
console.log('project-round:',count,'checks passed');
