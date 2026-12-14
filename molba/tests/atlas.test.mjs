// Offline test for panel/atlas.js via node:vm with a canvas stub.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const src = readFileSync(fileURLToPath(new URL('../panel/atlas.js', import.meta.url)), 'utf8');

function makeCtx() {
  const ops = [];
  const grad = { addColorStop() {} };
  return new Proxy({ ops }, {
    get(t, k) {
      if (k === 'ops') return t.ops;
      if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => grad;
      if (k === 'measureText') return () => ({ width: 0 });
      return (...a) => { t.ops.push([k, a]); };
    },
    set(t, k, v) { t.ops.push(['set:' + k, v]); return true; }
  });
}

function makeCanvas() {
  const ctx = makeCtx();
  const c = {
    width: 0, height: 0,
    getContext(kind) { return kind === '2d' || kind === undefined ? ctx : null; },
    parentElement: null
  };
  return c;
}

function run() {
  const sandbox = {
    document: { createElement() { return makeCanvas(); } },
    Math
  };
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'atlas.js' });
  assert.equal(typeof sandbox.createAtlas, 'function', 'global createAtlas must exist');
  return sandbox;
}

test('createAtlas returns paint and sets 480x152', () => {
  const s = run();
  const c = makeCanvas();
  const api = s.createAtlas(c);
  assert.ok(api && typeof api.paint === 'function');
  assert.equal(c.width, 480);
  assert.equal(c.height, 152);
});

test('paint handles null view / static frame and all selections', () => {
  const s = run();
  const api = s.createAtlas(makeCanvas());
  assert.doesNotThrow(() => api.paint());
  assert.doesNotThrow(() => api.paint({}, 0));
  for (const sel of ['mac', 'linux', 'cloud']) {
    assert.doesNotThrow(() => api.paint({ selected: sel, mac: true, linux: true, cloud: true, linked: true, macPulse: 1, linuxPulse: 1, cloudPulse: 1 }, 12345));
  }
  assert.doesNotThrow(() => api.paint({ selected: 'mac', macPulse: 2, linuxPulse: -3, cloudPulse: 0.5 }, NaN));
});

test('no traffic drawn in quiet state, traffic drawn when linked+fresh+pulse', () => {
  const s = run();
  const c = makeCanvas();
  const api = s.createAtlas(c);
  const quietOps = c.getContext('2d').ops.length;
  api.paint({ mac: true, linux: true, cloud: true, linked: false, macPulse: 0, linuxPulse: 0, cloudPulse: 0 }, 5000);
  const afterQuiet = c.getContext('2d').ops.length;
  assert.ok(afterQuiet > quietOps, 'quiet frame still draws scenery+markers');
  api.paint({ mac: true, linux: true, cloud: true, linked: true, macPulse: 1, linuxPulse: 0.6, cloudPulse: 0.9 }, 8000);
  const afterLive = c.getContext('2d').ops.length;
  assert.ok(afterLive > afterQuiet + 50, 'live traffic adds many draw ops');
});

test('no script-closing HTML string in source', () => {
  assert.ok(!src.includes('</script'), 'must not contain closing script tag');
  assert.ok(!/<\/script/i.test(src));
});
