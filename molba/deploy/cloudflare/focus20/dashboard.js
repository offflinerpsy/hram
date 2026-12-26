const themes = [
 ['Силы','Я замечаю усталость и даю себе передышку.','Я выбираю посильный темп и оставляю силы на завтра.','Я могу начать с короткой прогулки или отдыха.'],
 ['Внимание','Я выбираю одно дело и даю ему десять спокойных минут.','Я записываю отвлекающие мысли и возвращаюсь к главному.','Мне достаточно увидеть один следующий шаг.'],
 ['Устойчивость','Я могу испытывать тревогу и всё же принимать взвешенные решения.','Я отделяю то, что знаю, от того, чего опасаюсь.','Я могу попросить поддержки, когда мне трудно.'],
 ['Эмоции','Я замечаю, что чувствую, и не тороплю себя.','Мне можно остановиться и перевести дух.','Я оставляю в этом дне место для того, что мне нравится.'],
 ['Идеи','Какие две знакомые мне вещи можно соединить впервые?','Как бы я решил эту задачу, если бы у меня был только час?','Какую свою недавнюю находку я мог бы применить в новом деле?'],
 ['Возможности','Я замечаю неожиданные возможности и проверяю их.','Я открыт новым знакомствам и интересным предложениям.','Я замечаю, где мой опыт может принести пользу.']
];
function plan(slot) {
 const lines=themes.map(([title,...phrases],i)=>[title,phrases[(slot+Math.floor(slot/3**(i+1))+i)%3]]);
 return lines;
}
var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// main.mjs
var headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow, noarchive", "Permissions-Policy": "camera=(), microphone=(), geolocation=()", "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
var plain = "text/plain; charset=utf-8";
var json = "application/json; charset=utf-8";
var reply = /* @__PURE__ */ __name((text, status = 200, type = plain) => new Response(text, { status, headers: { ...headers, "Content-Type": type } }), "reply");
function decode(str) {
  return Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}
__name(decode, "decode");
var parse = /* @__PURE__ */ __name((x) => JSON.parse(new TextDecoder().decode(decode(x))), "parse");
async function authorized(r, env) {
  const raw = r.headers.get("Cf-Access-Jwt-Assertion") || r.headers.get("Cookie")?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  if (!raw || raw.length > 16384) return false;
  const pieces = raw.split(".");
  if (pieces.length !== 3) return false;
  const [a, b, c] = pieces, h = parse(a), p = parse(b), sec = Date.now() / 1e3;
  if (h.alg !== "RS256" || !h.kid || p.iss !== env.ISSUER || typeof p.email !== "string" || p.email.toLowerCase() !== env.OWNER || !Array.isArray(p.aud) || !p.aud.includes(env.AUDIENCE) || !Number.isFinite(p.exp) || sec >= p.exp || !Number.isFinite(p.iat) || p.iat > sec + 30 || p.nbf !== void 0 && p.nbf > sec + 30) return false;
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5e3);
  let res;
  try {
    res = await fetch(env.ISSUER + "/cdn-cgi/access/certs", { signal: controller.signal, redirect: "manual", cf: { cacheEverything: true, cacheTtl: 1800 } });
  } finally {
    clearTimeout(timer);
  }
  if (res.status !== 200 || res.redirected) return false;
  const { keys } = await res.json(), jwk = keys.find((k) => k.kid === h.kid && k.kty === "RSA");
  if (!jwk) return false;
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", jwk, alg, false, ["verify"]);
  return crypto.subtle.verify(alg, key, decode(c), new TextEncoder().encode(a + "." + b));
}
__name(authorized, "authorized");
async function unpack(body) {
  const bytes = decode(body);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
__name(unpack, "unpack");
async function recording(req, env, url) {
  const t = url.searchParams.get("at");
  if (!t || !/^\d{13}$/.test(t)) return reply("Not found", 404);
  const row = await env.DATA.prepare("SELECT audio FROM voice9 WHERE at=?").bind(Number(t)).first();
  if (!row) return reply("Recording unavailable", 404);
  const buf = decode(row.audio), n = buf.length;
  let start = 0, end = n - 1, code = 200;
  const h = { ...headers, "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Content-Disposition": 'inline; filename="Hram.mp3"' };
  const range = req.headers.get("Range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || !m[1] && !m[2]) return new Response(null, { status: 416, headers: { ...h, "Content-Range": "bytes */" + n } });
    if (!m[1]) start = Math.max(0, n - Number(m[2]));
    else {
      start = Number(m[1]);
      if (m[2]) end = Math.min(n - 1, Number(m[2]));
    }
    if (!Number.isSafeInteger(start) || start >= n || start > end) return new Response(null, { status: 416, headers: { ...h, "Content-Range": "bytes */" + n } });
    code = 206;
    h["Content-Range"] = "bytes " + start + "-" + end + "/" + n;
  }
  h["Content-Length"] = String(end - start + 1);
  return new Response(req.method === "HEAD" ? null : buf.slice(start, end + 1), { status: code, headers: h });
}
__name(recording, "recording");
function focusPanel(raw) {
 const start=raw.indexOf('<section id="sound11"');
 const end=raw.indexOf('</section>',start);
 if(start<0||end<0)return raw;
 const panel=`<section id="focus20" style="padding:12px 16px;border:1px solid #91784e66;border-radius:12px;margin:5px 0;background:#191827;color:#f7e6ba;font:15px/1.45 system-ui">
 <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
 <strong id="f20name">Минута для себя</strong><button type="button" id="f20next" style="color:#ffdb86;background:none;padding:6px;cursor:pointer">Дальше →</button></div>
 <div id="f20text" aria-live="polite">Загружаю серию…</div>
 <small id="f20time" style="color:#c4bcd8"></small></section>
 <script>(()=>{let a=[],i=0,stamp=0;const by=id=>document.getElementById('f20'+id);
 function show(){if(!a.length)return;by('name').textContent=a[i][0]+' · '+(i+1)+' / '+a.length;by('text').textContent=a[i][1]}
 by('next').onclick=()=>{if(a.length){i=(i+1)%a.length;show()}};
 async function refresh(){try{const r=await fetch('/api/focus',{cache:'no-store',redirect:'error'});if(!r.ok)throw Error();const d=await r.json();if(!Array.isArray(d.lines)||d.lines.length!==6)throw Error();
 if(stamp!==d.at){stamp=d.at;a=d.lines;i=Math.floor(stamp/900000)%6;show()}
 by('time').textContent=(d.fresh?'Облако · ':'Расчёт при открытии · ')+new Date(stamp).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Minsk'})+' · Минск';
 }catch{if(!a.length)by('text').textContent='Серия временно недоступна';by('time').textContent='Нет связи с облаком'}}
 refresh();setInterval(()=>{if(!document.hidden)refresh()},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})})();</script>`;
 return raw.slice(0,end+10)+panel+raw.slice(end+10);
}
async function serve(req, env) {
  const url = new URL(req.url);
  if (url.hostname !== env.HOST && url.hostname !== env.HOST2 || url.protocol !== "https:") return reply("Not found", 404);
  try {
    if (!await authorized(req, env)) return reply("Access required", 403);
  } catch {
    return reply("Access required", 403);
  }
  if (!["GET", "HEAD"].includes(req.method)) return reply("Read only", 405);
  const finish = /* @__PURE__ */ __name((data, type = json) => reply(req.method === "HEAD" ? null : data, 200, type), "finish");
  const path = url.pathname;
  if(path==='/api/focus'){
    try {
      const row=await env.DATA.prepare('SELECT body FROM hram_focus_v1 ORDER BY slot DESC LIMIT 1').first();
      const now=Date.now(), slot=Math.floor(now/900000);
      let d;
      try { d=row && JSON.parse(row.body); } catch { d=null; }
      const fresh=Boolean(d && d.at===slot*900000 && Number.isSafeInteger(d.checked) &&
        now-d.checked>=0 && now-d.checked<180000 &&
        Array.isArray(d.lines) && d.lines.length===6 &&
        d.lines.every(x=>Array.isArray(x)&&x.length===2&&x.every(s=>typeof s==='string'&&s.length>0)));
      return finish(JSON.stringify({at:slot*900000,lines:fresh?d.lines:plan(slot),fresh}));
    } catch {return reply('Unavailable',503)}
  }
  if (path === '/dungeon' || path === '/dungeon/') { const dungeon = await env.DATA.prepare('SELECT body FROM current WHERE name=?').bind('dungeon').first(); if (!dungeon) return reply('Dungeon unavailable',503); const html = await unpack(dungeon.body); return finish(html,'text/html; charset=utf-8'); }
  if (path === "/api/voice") {
    try {
      return await recording(req, env, url);
    } catch {
      return reply("Recording unavailable", 503);
    }
  }
  const page = path === "/" || path === "/index.html";
  const endpoint = path.slice(5);
  if (!page && (!path.startsWith("/api/") || !["state", "personal", "swarm", "p4", "p5", "memory", "participant", "history"].includes(endpoint))) return reply("Not found", 404);
  try {
    if (!page && endpoint === "history") {
      const list = await env.DATA.prepare("SELECT day,at,body FROM daily ORDER BY day DESC LIMIT 90").all();
      return finish(JSON.stringify(list.results.map((x) => ({ ...JSON.parse(x.body), day: x.day, at: x.at }))));
    }
    const row = await env.DATA.prepare("SELECT at,body FROM current WHERE name=?").bind(page ? "ui" : endpoint === "participant" ? "people" : endpoint).first();
    if (!row) return reply("Sync pending", 503);
    const raw = await unpack(row.body);
    if (page) return finish(focusPanel(raw), "text/html; charset=utf-8");
    let data = JSON.parse(raw);
    if (endpoint === "participant") {
      const id = url.searchParams.get("id");
      if (!id || !Object.hasOwn(data, id)) return reply("Not found", 404);
      data = data[id];
    }
    const now = Date.now();
    const stale = !Number.isSafeInteger(row.at) || row.at <= 0 || now-row.at > 100000 || row.at-now > 10000;
    if (endpoint === "memory") {
      data.sync = { mode: "cloud", at: row.at, cloudAt: now };
      if (stale) for (const n of data.nodes) n.status = "stale";
    }
    data.snapshotAt = row.at;
    if (stale) {
      if (endpoint === "swarm") {
        data.network.linked = false;
        data.network.phase = null;
        data.network.reason = "stale";
        for (const n of ["mac", "linux"]) if (data.network[n]) data.network[n].status = "stale";
        data.status = "stale";
      }
      if (endpoint === "p5") data.cloud.synced = false;
    }
    return finish(JSON.stringify(data));
  } catch {
    return reply("Sync unavailable", 503);
  }
}
__name(serve, "serve");
var main_default = { fetch: serve };
export {
  main_default as default
};
//# sourceMappingURL=main.js.map
