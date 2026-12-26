// Offline contract test for deploy/cloudflare/p6/worker.mjs. Node --test, no network: the only fetch is a fake JWKS endpoint.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import legacy from '../deploy/cloudflare/p6/worker.mjs';
import dashboard from '../deploy/cloudflare/focus20/dashboard.js';
const worker=process.env.HRAM_TEST_FOCUS==='1' ? dashboard : legacy;

const ISSUER='https://temple.example-access.com',OWNER='owner@example.com',AUD='temple-aud',HOST='temple.example.org';
const originalFetch=globalThis.fetch;
let keys,jwksCalls=0,jwksMode='ok';
const b64url=buf=>Buffer.from(buf).toString('base64url');
const pack=value=>b64url(zlib.gzipSync(Buffer.from(typeof value==='string'?value:JSON.stringify(value))));
async function signed(claims={},head={}){
  const now=Math.floor(Date.now()/1000);
  const h=b64url(JSON.stringify({alg:'RS256',kid:'k1',...head}));
  const p=b64url(JSON.stringify({iss:ISSUER,email:OWNER,aud:[AUD],iat:now-5,exp:now+600,...claims}));
  const sig=await crypto.subtle.sign({name:'RSASSA-PKCS1-v1_5'},keys.privateKey,new TextEncoder().encode(h+'.'+p));
  return h+'.'+p+'.'+b64url(Buffer.from(sig));
}
function fakeD1(rows){
  const calls=[];
  return {calls,prepare(sql){const all=async()=>{calls.push([sql,[]]);return {results:rows.daily||[]}};return {all,bind(...args){return {
    first:async()=>{calls.push([sql,args]);const r=rows.current[args[0]];return r?{...r}:null},
    all:async()=>{calls.push([sql,args]);return {results:rows.daily||[]}}
  }}}}};
}
async function call(path,{method='GET',auth=true,rows,host=HOST,protocol='https:'}={}){
  const req=new Request(protocol+'//'+host+path,{method,headers:auth?{'Cf-Access-Jwt-Assertion':await signed()}:{}});
  return worker.fetch(req,{ISSUER,OWNER,AUDIENCE:AUD,HOST,DATA:fakeD1(rows)});
}
const fresh=()=>Date.now();
function fixtures(at=fresh()){
  return {current:{ui:{at,body:pack('<html>Храм</html>')},memory:{at,body:pack({days:[],nodes:[{name:'Рой',status:'live'},{name:'Хор',status:'unknown'}],choices:3})},
    state:{at,body:pack({status:'live',network:{}})},people:{at,body:pack({abc:{name:'Анна'},x:{name:'Борис'}})}},
    daily:[{day:'2026-12-13',at,body:JSON.stringify({picks:4})},{day:'2026-12-12',at:at-864e5,body:JSON.stringify({picks:2})}]}
}
test.before(async()=>{
  keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const jwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
  globalThis.fetch=async(url,init)=>{jwksCalls++;assert.equal(String(url),ISSUER+'/cdn-cgi/access/certs');assert.equal(init.redirect,'manual');
    if(jwksMode==='redirect')return Response.redirect('https://example.org/');
    if(jwksMode==='fail')return new Response('down',{status:500});
    if(jwksMode==='other')return Response.json({keys:[{kid:'k2',kty:'RSA',...jwk,kid:'k2'}]});
    return Response.json({keys:[{kid:'k1',kty:'RSA',...jwk}]})};
});
test.after(()=>{globalThis.fetch=originalFetch});
test('the harness itself: fake fetch replaces the network and the key verifies',()=>{
  assert.notEqual(globalThis.fetch,originalFetch);assert.equal(typeof worker.fetch,'function');
});

test('authorized GET / serves the gzipped page with private headers',async()=>{
  const r=await call('/',{rows:fixtures()});const body=await r.text();
  assert.equal(r.status,200);assert.equal(body,'<html>Храм</html>');assert.match(r.headers.get('content-type'),/text\/html/);
  assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal(r.headers.get('x-frame-options'),'DENY');
});
test('HEAD / returns headers only',async()=>{const r=await call('/',{method:'HEAD',rows:fixtures()});assert.equal(r.status,200);assert.equal(await r.text(),'')});
test('/api/state is decompressed and stamped with snapshotAt',async()=>{
  const at=fresh(),r=await call('/api/state',{rows:fixtures(at)}),d=await r.json();
  assert.equal(r.status,200);assert.equal(d.status,'live');assert.equal(d.snapshotAt,at);
});
test('/api/memory adds sync mode cloud and keeps fresh nodes live',async()=>{
  const at=fresh(),r=await call('/api/memory',{rows:fixtures(at)}),d=await r.json();
  assert.equal(d.sync.mode,'cloud');assert.equal(d.sync.at,at);assert.equal(d.choices,3);
  assert.deepEqual(d.nodes.map(n=>n.status),['live','unknown']);assert.equal(d.snapshotAt,at);
});
test('/api/memory older than 100 s marks every node stale',async()=>{
  const r=await call('/api/memory',{rows:fixtures(Date.now()-100001)}),d=await r.json();
  assert.equal(r.status,200);assert.ok(d.nodes.every(n=>n.status==='stale'));assert.equal(d.sync.mode,'cloud');
});
test('/api/participant returns only the requested id',async()=>{
  const at=fresh(),r=await call('/api/participant?id=abc',{rows:fixtures(at)});assert.deepEqual(await r.json(),{name:'Анна',snapshotAt:at});
});
test('/api/participant hides unknown or missing ids and prototypes',async()=>{
  const rows=fixtures();for(const q of ['','?id=nope','?id=toString','?id=__proto__'])assert.equal((await call('/api/participant'+q,{rows})).status,404);
});
test('/api/history lists daily rows newest first',async()=>{
  const r=await call('/api/history',{rows:fixtures()});assert.deepEqual((await r.json()).map(x=>[x.day,x.picks]),[['2026-12-13',4],['2026-12-12',2]]);
});
test('other read endpoints and unknown paths',async()=>{
  const rows=fixtures();for(const p of ['/api/p4','/api/p5','/api/personal','/api/swarm'])assert.equal((await call(p,{rows})).status,503,'absent '+p);
  assert.equal((await call('/index.html?x=1',{rows})).status,200);
  assert.equal((await call('/api/nope',{rows})).status,404);
});
test('pending sync is 503, broken body is 503',async()=>{
  assert.equal((await call('/api/state',{rows:{current:{}}})).status,503);
  assert.equal((await call('/api/memory',{rows:{current:{memory:{at:fresh(),body:'bm90IGd6aXA'}}}})).status,503);
});
test('wrong token, host, scheme, method are refused before any data read',async()=>{
  const rows=fixtures();
  const now0=Math.floor(Date.now()/1000),h0=b64url(JSON.stringify({alg:'RS256',kid:'k1'})),p0=b64url(JSON.stringify({iss:ISSUER,email:OWNER,aud:[AUD],iat:now0-5,exp:now0+600}));
  const send=async(path,init={})=>{const req=new Request(init.url||('https://'+HOST+path),{method:init.method||'GET',headers:init.auth===false?{}:{'Cf-Access-Jwt-Assertion':init.token||await signed()}});return worker.fetch(req,{ISSUER,OWNER,AUDIENCE:AUD,HOST,DATA:fakeD1(rows)})};
  const refused=async(name,make,status=403)=>{const r=await make();assert.equal(r.status,status,name);if(status!==404)assert.equal(await r.text(),status===403?'Access required':await r.text())};
  await refused('no header',async()=>send('/api/state',{auth:false}));
  await refused('garbage',async()=>send('/api/state',{token:'abc'}));
  await refused('two pieces',async()=>send('/api/state',{token:'a.b'}));
  await refused('oversize',async()=>send('/api/state',{token:'x'.repeat(16385)}));
  await refused('wrong signature',async()=>send('/api/state',{token:(await signed()).slice(0,-3)+'AAA'}));
  const tampered=h0+'.'+p0+'.'+b64url(Buffer.from('00','hex'));await refused('zero signature',async()=>send('/api/state',{token:tampered}));
  await refused('email',async()=>send('/api/state',{token:await signed({email:'someone@example.com'})}));
  await refused('issuer',async()=>send('/api/state',{token:await signed({iss:'https://other.example.com'})}));
  await refused('audience',async()=>send('/api/state',{token:await signed({aud:['other']})}));
  await refused('expired',async()=>send('/api/state',{token:await signed({exp:Math.floor(Date.now()/1000)-1})}));
  await refused('iat in future',async()=>send('/api/state',{token:await signed({iat:Math.floor(Date.now()/1000)+60})}));
  await refused('nbf in future',async()=>send('/api/state',{token:await signed({nbf:Math.floor(Date.now()/1000)+60})}));
  await refused('missing exp',async()=>send('/api/state',{token:await signed({exp:undefined})}));
  await refused('alg none',async()=>send('/api/state',{token:await signed({}, {alg:'none'})}));
  await refused('no kid',async()=>send('/api/state',{token:await signed({}, {kid:undefined})}));
  await refused('email is not a string',async()=>send('/api/state',{token:await signed({email:1})}));
  await refused('aud is a string',async()=>send('/api/state',{token:await signed({aud:AUD})}));
  await refused('http scheme',async()=>send('/api/state',{url:'http://'+HOST+'/api/state'}),404);
  await refused('wrong host',async()=>send('/api/state',{url:'https://evil.example.org/api/state'}),404);
  for(const m of ['POST','PUT','DELETE','PATCH']){const r=await send('/api/state',{method:m});assert.equal(r.status,405,m);assert.equal(await r.text(),'Read only')}
  await refused('unauthorized POST',async()=>send('/api/state',{method:'POST',auth:false}),403);
});
test('jwks problems fail closed; the owner email in upper case is accepted',async()=>{
  const before=jwksCalls;
  jwksMode='fail';assert.equal((await call('/api/state',{rows:fixtures()})).status,403);
  jwksMode='other';assert.equal((await call('/api/state',{rows:fixtures()})).status,403);
  assert.ok(jwksCalls-before>=2,'jwks was asked');jwksMode='ok';
  const upper=b64url(JSON.stringify({alg:'RS256',kid:'k1'})),now=Math.floor(Date.now()/1000);
  const p=b64url(JSON.stringify({iss:ISSUER,email:OWNER.toUpperCase(),aud:[AUD],iat:now-5,exp:now+600}));
  const sig=await crypto.subtle.sign({name:'RSASSA-PKCS1-v1_5'},keys.privateKey,new TextEncoder().encode(upper+'.'+p));
  const req=new Request('https://'+HOST+'/api/state',{headers:{'Cf-Access-Jwt-Assertion':upper+'.'+p+'.'+b64url(Buffer.from(sig))}});
  assert.equal((await worker.fetch(req,{ISSUER,OWNER,AUDIENCE:AUD,HOST,DATA:fakeD1(fixtures())})).status,200);
});

test('JWKS redirects never followed',async()=>{
  jwksMode='redirect'
  try{const r=await call('/',{rows:fixtures()});assert.equal(r.status,403)}
  finally{jwksMode='ok'}
})

if(worker===dashboard){
  test('clock anomalies never expose a fresh network phase', async()=>{
    for(const at of [Date.now()+60000,Date.now()-101000,null]){
      const rows=fixtures(at);
      rows.current.swarm={at,body:pack({status:'live',network:{linked:true,phase:{period:4}}})};
      const data=await (await call('/api/swarm',{rows})).json();
      assert.equal(data.status,'stale');
      assert.equal(data.network.linked,false);
      assert.equal(data.network.phase,null);
      assert.ok((await (await call('/api/memory',{rows})).json()).nodes.every(n=>n.status==='stale'));
    }
  });
  test('independent plan works even if a focus row is missing or malformed', async()=>{
    const req=new Request('https://'+HOST+'/api/focus',{headers:{'Cf-Access-Jwt-Assertion':await signed()}});
    for(const row of [null,{body:'broken'},{body:'null'},{body:JSON.stringify({checked:Date.now(),at:Math.floor(Date.now()/900000)*900000,lines:[null]})}]){
      const DATA={prepare:()=>({first:()=>row})};
      const result=await (await dashboard.fetch(req,{ISSUER,OWNER,AUDIENCE:AUD,HOST,DATA})).json();
      assert.equal(result.lines.length,6);
      assert.equal(result.fresh,false);
    }
  });
}
