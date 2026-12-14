// Храм. Only the owner's Cloudflare Access identity can read this projection.
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const plain='text/plain; charset=utf-8',json='application/json; charset=utf-8';
const reply=(text,status=200,type=plain)=>new Response(text,{status,headers:{...headers,'Content-Type':type}});
function decode(str){return Uint8Array.from(atob(str.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))}
const parse=x=>JSON.parse(new TextDecoder().decode(decode(x)));
async function authorized(r,env){
 const raw=r.headers.get('Cf-Access-Jwt-Assertion')||r.headers.get('Cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
 if(!raw||raw.length>16384)return false;
 const pieces=raw.split('.');
 if(pieces.length!==3)return false;
 const [a,b,c]=pieces, h=parse(a),p=parse(b),sec=Date.now()/1000;
 if(h.alg!=='RS256'||!h.kid||p.iss!==env.ISSUER||typeof p.email!=='string'||p.email.toLowerCase()!==env.OWNER||
 !Array.isArray(p.aud)||!p.aud.includes(env.AUDIENCE)||!Number.isFinite(p.exp)||sec>=p.exp||
 !Number.isFinite(p.iat)||p.iat>sec+30||(p.nbf!==undefined&&p.nbf>sec+30))return false;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
 let res;
 try{res=await fetch(env.ISSUER+'/cdn-cgi/access/certs',{signal:controller.signal,redirect:'manual',cf:{cacheEverything:true,cacheTtl:1800}})}
 finally{clearTimeout(timer)}
 if(res.status!==200||res.redirected)return false;
 const {keys}=await res.json(),jwk=keys.find(k=>k.kid===h.kid&&k.kty==='RSA');
 if(!jwk)return false;
 const alg={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
 const key=await crypto.subtle.importKey('jwk',jwk,alg,false,['verify']);
 return crypto.subtle.verify(alg,key,decode(c),new TextEncoder().encode(a+'.'+b));
}
async function unpack(body){
 const bytes=decode(body);
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}
async function recording(req,env,url){
 const t=url.searchParams.get('at');
 if(!t||!/^\d{13}$/.test(t))return reply('Not found',404);
 const row=await env.DATA.prepare('SELECT audio FROM voice9 WHERE at=?').bind(Number(t)).first();
 if(!row)return reply('Recording unavailable',404);
 const buf=decode(row.audio),n=buf.length;
 let start=0,end=n-1,code=200;
 const h={...headers,'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Disposition':'inline; filename="Hram.mp3"'};
 const range=req.headers.get('Range');
 if(range){
  const m=/^bytes=(\d*)-(\d*)$/.exec(range);
  if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+n}});
  if(!m[1])start=Math.max(0,n-Number(m[2]));
  else {start=Number(m[1]);if(m[2])end=Math.min(n-1,Number(m[2]))}
  if(!Number.isSafeInteger(start)||start>=n||start>end)return new Response(null,{status:416,headers:{...h,'Content-Range':'bytes */'+n}});
  code=206;h['Content-Range']='bytes '+start+'-'+end+'/'+n;
 }
 h['Content-Length']=String(end-start+1);
 return new Response(req.method==='HEAD'?null:buf.slice(start,end+1),{status:code,headers:h});
}
async function serve(req,env){
 const url=new URL(req.url);
 if((url.hostname!==env.HOST&&url.hostname!==env.HOST2)||url.protocol!=='https:')return reply('Not found',404);
 try{if(!await authorized(req,env))return reply('Access required',403)}catch{return reply('Access required',403)}
 if(!['GET','HEAD'].includes(req.method))return reply('Read only',405);
 const finish=(data,type=json)=>reply(req.method==='HEAD'?null:data,200,type);
 const path=url.pathname;
 if(path==='/dungeon'||path==='/dungeon/'){
  const dungeon=await env.DATA.prepare('SELECT body FROM current WHERE name=?').bind('dungeon').first();
  if(!dungeon)return reply('Dungeon unavailable',503);
  const html=await unpack(dungeon.body);
  return finish(html,'text/html; charset=utf-8');
 }
 if(path==='/api/voice'){try{return await recording(req,env,url)}catch{return reply('Recording unavailable',503)}}
 const page=path==='/'||path==='/index.html';
 const endpoint=path.slice(5);
 if(!page&&(!path.startsWith('/api/')||!['state','personal','swarm','p4','p5','memory','participant','history'].includes(endpoint)))return reply('Not found',404);
 try{
  if(!page&&endpoint==='history'){
   const list=await env.DATA.prepare('SELECT day,at,body FROM daily ORDER BY day DESC LIMIT 90').all();
   return finish(JSON.stringify(list.results.map(x=>({...JSON.parse(x.body),day:x.day,at:x.at}))));
  }
  const row=await env.DATA.prepare('SELECT at,body FROM current WHERE name=?').bind(page?'ui':endpoint==='participant'?'people':endpoint).first();
  if(!row)return reply('Sync pending',503);
  const raw=await unpack(row.body);
  if(page)return finish(raw,'text/html; charset=utf-8');
  let data=JSON.parse(raw);
  if(endpoint==='participant'){
    const id=url.searchParams.get('id');
    if(!id||!Object.hasOwn(data,id))return reply('Not found',404);
    data=data[id];
  }
  if(endpoint==='memory'){
   data.sync={mode:'cloud',at:row.at,cloudAt:Date.now()};
   if(Date.now()-row.at>100000) for(const n of data.nodes)n.status='stale';
  }
  data.snapshotAt=row.at;
  if(Date.now()-row.at>100000){
   if(endpoint==='swarm'){data.network.linked=false;for(const n of ['mac','linux'])if(data.network[n])data.network[n].status='stale';data.status='stale'}
   if(endpoint==='p5')data.cloud.synced=false;
  }
  return finish(JSON.stringify(data));
 }catch{return reply('Sync unavailable',503)}
}
export default {fetch:serve};
