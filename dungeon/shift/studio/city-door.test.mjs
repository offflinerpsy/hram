// Run: node --test dungeon/shift/studio/city-door.test.mjs
// Read-only fixtures, no initialization of the city server or the swarm.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import path from 'node:path';

const read = name => readFileSync(new URL('../../../' + name, import.meta.url), 'utf8');
const city = read('electronic-church/public/index.html');
const server = read('electronic-church/server.mjs');
const sync = read('molba/tools/p6_sync.py');
const worker = read('molba/deploy/cloudflare/p6-domain-20261214/main.mjs');

test('the six city rooms and the seventh same-origin passage coexist', () => {
  const arcade = city.split('<nav class="px-arcade"')[1].split('</nav>')[0];
  assert.deepEqual([...arcade.matchAll(/<a[^>]+href="([^"]+)"/g)].map(m=>m[1]),
    ['#p5', '#p4', '#pn', '#memory', '#swarm', '#chronicle', '/dungeon']);
  assert.equal(arcade.match(/<svg /g).length, 7);
  assert.equal(city.split('id="dungeon-gate"').length, 2);
  assert.ok(city.includes('id="sound11"'));
  assert.ok(!city.includes('id="dungeon-template"'));
  assert.match(arcade, /id="dungeon-gate"[^>]*>[\s\S]*?<span>Темница<\/span>/);
});

test('actual local request dispatcher serves the practice build only on loopback', () => {
  const start = 'http.createServer((req, res) => {';
  const end = "  if(url.pathname==='/api/voice'){";
  assert.equal(server.split(start).length, 2);
  const block = server.split(start)[1].split(end);
  assert.equal(block.length, 2);
  const html = read('dungeon/shift/index.html');
  assert.ok(html.length > 1000);
  const ROOT = path.resolve('electronic-church');
  for (const [method, url, remoteAddress, expected] of [
    ['GET','/dungeon','::1',200], ['GET','/dungeon/','127.0.0.1',200],
    ['HEAD','/dungeon','::ffff:127.0.0.1',200], ['POST','/dungeon','::1',405],
    ['GET','/dungeon','192.0.2.5',404], ['GET','/dungeon','::1',503],
    ['GET','/dungeon/later','::1',0]
  ]) {
    let status = 0, body, reads = 0;
    const headers = {};
    const req = {method, url, socket:{remoteAddress}};
    const res = {
      setHeader(k,v){ headers[k] = v; },
      writeHead(n,h){ status = n; Object.assign(headers,h); },
      end(b){ body = b; }
    };
    const fs = {readFileSync(file) {
      reads++;
      assert.equal(file, path.resolve(ROOT,'../dungeon/shift/index.html'));
      if (expected === 503) throw Error('fixture: missing');
      return Buffer.from(html);
    }};
    runInNewContext('(()=>{'+block[0]+'})()', {req,res,URL,path,ROOT,fs}, {timeout:1000});
    assert.equal(status, expected);
    assert.equal(reads, Number(status === 200 || status === 503));
    if (status === 200) {
      assert.equal(headers['Content-Length'], Buffer.byteLength(html));
      assert.match(headers['Content-Security-Policy'], /connect-src 'none'/);
      assert.equal(body?.toString(), method === 'HEAD' ? undefined : html);
    }
  }
});

test('legacy --page fails closed while live snapshot updates and Access remain', () => {
  const main = sync.split("if __name__=='__main__':")[1];
  assert.match(main,/^\s+if '--page' in sys\.argv:\s+raise SystemExit\(/);
  assert.match(main,/try:\s+publish\(\)/);
  assert.ok(!main.includes('push('));
  assert.ok(worker.includes("if(!await authorized(req,env))return reply('Access required',403)"));
  assert.ok(worker.includes("if(!['GET','HEAD'].includes(req.method))return reply('Read only',405)"));
  assert.ok(worker.includes("if(path==='/dungeon'||path==='/dungeon/')"));
  assert.ok(worker.includes(".bind('dungeon').first()"));
});
