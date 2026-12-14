import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { dungeonFragments, updateDungeon } from './embed.mjs';

const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n','\n');
const standalone = read('dungeon/index.html');
const fragments = dungeonFragments(standalone);
const {html, js} = fragments;

test('the room is self-contained and scoped; the city owns its one CSS bundle', () => {
  new Script(js);
  assert.match(html, /<template id="dungeon-template">/);
  assert.match(html, /<slot name="gate-return">/);
  assert.doesNotMatch(html, /id="hram-deft"|<main\b|<h1\b|<script\b|<iframe\b|<link\b|@font-face/);
  assert.match(js, /attachShadow\(\{mode:'open'/);
  assert.match(js, /host\.lang=lang;/);
  assert.doesNotMatch(js, /document\.(title|documentElement|querySelectorAll)|\b(fetch|localStorage|sessionStorage)\b/);
  assert.equal(js.match(/\bsetInterval\(/g)?.length, 1);
  assert.match(js, /clearInterval\(timer\)/);
  assert.match(js, /room\.hidden && \$\('modal'\)\.open/);
});

test('the demo owns all actors, rules, artwork, action handlers and the 420ms clock', () => {
  const between = (a,b) => standalone.slice(standalone.indexOf(a), standalone.indexOf(b,standalone.indexOf(a)));
  for (const part of [
    between('const words=', 'const $='),
    between('function pxTiles()', '$("artMotion").onclick='),
    between('$("lang").onchange=', 'document.querySelectorAll("[data-donate]")'),
    between('("[data-donate]").forEach', '\nrender();'),
    'setInterval(()=>{frame++;draw()},420)',
  ]) {
    assert.ok(part.length > 20 && js.includes(part));
  }
  for (const id of ['art','lang','inmates','staffList','ledger','modal','challenge','appeal','close','fund']) {
    assert.equal(html.split('id="' + id + '"').length, 2);
  }
  assert.deepEqual([...html.matchAll(/data-donate="(\d+)"/g)].map(match => match[1]), ['5','10','25']);
});

test('regeneration changes only the two generated fragments; ambiguity fails closed', () => {
  const city = 'prefix\n' + html + '\nmiddle\n' + js + '\nsuffix';
  const stale = city.replace('id="art"', 'id="obsolete"').replace('fund=24', 'fund=0');
  assert.notEqual(stale, city);
  assert.equal(updateDungeon(stale, fragments), city);
  assert.equal(updateDungeon(city, fragments), city);
  const win = city.replaceAll('\n','\r\n');
  assert.equal(updateDungeon(win, dungeonFragments(standalone.replaceAll('\n','\r\n'))), win);
  assert.throws(() => updateDungeon(city + html, fragments), /ambiguous/);
  assert.throws(() => updateDungeon(html, fragments), /Missing/);
  assert.throws(() => dungeonFragments(standalone.replace('let frame=', 'fetch("/");let frame=')), /review/);
  assert.throws(() => dungeonFragments(standalone.replace('draw()},420)', 'draw()},50)')), /marker/);
});
