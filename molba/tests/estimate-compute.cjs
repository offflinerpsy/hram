// Offline V8 microbenchmark. No credentials, user content, Worker or timer registration.
// 33 numeric choices per ten voices per minute. Memory bounded independently of N.
'use strict';
const assert=require('node:assert/strict');
function batch(voices,minute){
  const n=Math.floor(33*voices/10), topics=new Uint32Array(10), slots=new Uint32Array(16);
  let x=(minute^0x12345678)>>>0;
  for(let i=0;i<n;i++){
    x ^= x<<13; x ^= x>>>17; x ^= x<<5;
    const q=(x>>>0)%100;
    topics[q<22?0:q<35?1:q<52?2:q<65?3:q<75?4:q<85?5:q<89?6:q<93?7:q<96?8:9]++;
    const phase=((x>>>11)&15);
    slots[phase]++;
  }
  const sum=a=>a.reduce((i,j)=>i+j,0);
  assert.equal(sum(topics),n);assert.equal(sum(slots),n);
  let c=0,s=0;
  for(const [j,count] of slots.entries()){
    c+=count*Math.cos(j*Math.PI/8);s+=count*Math.sin(j*Math.PI/8);
  }
  return {n,finance:sum(topics.subarray(0,5)),vector:Math.hypot(c,s)/n};
}
if(require.main===module || process.argv[1]==='-'){
  batch(100000,1);
  for(const voices of [1000,10000,100000,1000000]){
    const samples=[];
    for(let i=0;i<7;i++){
      const prev=process.cpuUsage(),t=process.hrtime.bigint();
      const r=batch(voices,20261213+i);
      const ns=Number(process.hrtime.bigint()-t),u=process.cpuUsage(prev);
      samples.push({ms:(u.user+u.system)/1000,wallMs:ns/1e6,...r});
    }
    console.log(JSON.stringify({v8:process.versions.v8,voices,samples}));
  }
}
