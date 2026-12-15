import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../game.js',import.meta.url),'utf8');
const start=source.indexOf('const LIVE_DUNGEON_ORIGINS');
const end=source.indexOf('\nfunction createTempleBridge',start);
assert.ok(start>=0&&end>start,'live origin policy exists before bridge');
const policy=source.slice(start,end);
const isLiveDungeonLocation=new Function(policy+'; return isLiveDungeonLocation;')();

test('both exact protected Hram origins enable the live bridge only on /dungeon',()=>{
  for(const origin of ['https://hram.offflinerpsy.workers.dev','https://templatefap.top']){
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon'}),true);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon/'}),true);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/'}),false);
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon/other'}),false);
  }
});
test('unapproved origins, insecure scheme and lookalike hosts stay in training mode',()=>{
  for(const origin of ['http://hram.offflinerpsy.workers.dev','https://evil-templatefap.top','https://templatefap.top.evil.test','https://localhost','https://preview.hram.offflinerpsy.workers.dev']){
    assert.equal(isLiveDungeonLocation({origin,pathname:'/dungeon'}),false,origin);
  }
  assert.equal(isLiveDungeonLocation(null),false);
  assert.equal(isLiveDungeonLocation({origin:'https://templatefap.top',pathname:'/dungeon?x=1'}),false);
});
console.log('Temple origin policy: exact-host tests passed');
