// Rebuild the isolated room from the checked-in, trusted standalone demo.
// This is UI/style scoping, not a security boundary for third-party scripts.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => readFileSync(path.join(root, file), 'utf8');
const lf = text => text.replaceAll('\r\n', '\n');

function once(text, needle, replacement) {
  if (!text.includes(needle) || text.indexOf(needle) !== text.lastIndexOf(needle))
    throw Error('Expected one Dungeon marker: ' + needle);
  return text.replace(needle, () => replacement);
}

function inner(text, start, end) {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  if (i < 0 || j < 0 || text.lastIndexOf(start) !== i)
    throw Error('Missing or ambiguous Dungeon source: ' + start);
  return text.slice(i + start.length, j);
}

// Written as normal JS so the lifecycle remains lintable. This function is
// serialized in the build, never compiled dynamically by the browser.
function connectDungeon() {
  'use strict';
  const room = document.getElementById('dungeon');
  const host = document.getElementById('dungeon-mount');
  const template = document.getElementById('dungeon-template');
  const shared = document.getElementById('hram-deft');
  if (!room || !host || !template || !shared || host.shadowRoot) return;

  function mount() {
    const scope = host.attachShadow({mode:'open', delegatesFocus:true});
    const style = shared.cloneNode(true);
    style.removeAttribute('id');
    scope.append(style, template.content.cloneNode(true));

    /* standalone presentation and actions */

    let timer = null, preference = pxMotionPreference.matches;
    return function syncClock(active) {
      if (room.hidden && $('modal').open) $('modal').close();
      if (active && timer === null) {
        if (preference !== pxMotionPreference.matches) onPreference(pxMotionPreference);
        pxMotionPreference.addEventListener('change', onPreference);
        timer = null /* standalone tick */;
      } else if (!active && timer !== null) {
        clearInterval(timer);
        timer = null;
        preference = pxMotionPreference.matches;
        pxMotionPreference.removeEventListener('change', onPreference);
      }
    };
  }

  // One in-memory session per page. Visiting another room stops the animation
  // and closes top-layer dialogs, but keeps the current language and demo data.
  let syncClock;
  function update() {
    const active = !room.hidden && !document.hidden;
    if (active && !syncClock) syncClock = mount();
    if (syncClock) syncClock(active);
  }
  new MutationObserver(update).observe(room, {attributes:true, attributeFilter:['hidden']});
  document.addEventListener('visibilitychange', update);
  update();
}

export function dungeonFragments(source) {
  const page = lf(source);
  const standalone = inner(page, '<script>', '</script>');
  const header = inner(page, '<div class="px-brand">', '</div>');
  const markup = inner(page, '<body class="min-h-screen">', '<script>');
  const hud = inner(page, '<style id="dungeon-hud">', '</style>');
  const css = hud.replace(':root {', ':host { display:block; container-type:inline-size; min-width:0;')
    .replace('body {', '.px-screen {').replace('main {', '.px-main {')
    .replace('padding-inline:clamp(12px,2vw,28px)', 'padding-inline:6px')
    .replaceAll(/@media \((min|max)-width:/g, '@container ($1-width:');
  const brand = '\n        <slot name="gate-return"><a class="btn" href="#temple">В город</a></slot>\n' +
    '        <span id="subtitle" hidden></span>\n      ';
  const body = once(markup, header, brand)
    .replace('<main class="px-wrap">', '<div class="px-main px-wrap">').replace('</main>', '</div>')
    .replaceAll(/<(\/?)h1\b/g, '<$1h3').replaceAll(/<(\/?)h2\b/g, '<$1h4');
  const html = '<!-- dungeon:html:start -->\n<template id="dungeon-template">\n' +
    '<style id="dungeon-hud">' + css + '</style>\n<div class="px-screen" data-theme="dim">' +
    body + '</div>\n</template>\n<!-- dungeon:html:end -->';

  // Adapt only the standalone document bindings; keep the actual data, handlers,
  // pixel drawing and clock body in dungeon/index.html as the single source.
  const clock = 'setInterval(()=>{frame++;draw()},420)';
  const listener = inner(standalone, 'pxMotionPreference.addEventListener("change",', ');\n');
  const localized = once(standalone, 'document.title=t("pageTitle");document.documentElement.lang=lang;', 'host.lang=lang;')
    .replaceAll('document.getElementById(', 'scope.getElementById(')
    .replaceAll('document.querySelectorAll(', 'scope.querySelectorAll(');
  const actions = once(once(localized, 'pxMotionPreference.addEventListener("change",' + listener + ');',
    'const onPreference=' + listener + ';'), 'render();' + clock + ';', 'render();');
  if (/\bdocument\.(?!createElement\("canvas"\))|\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|setInterval|setTimeout)\b|<\/?script\b/.test(actions) ||
      /<(?:script|iframe|link|object|embed)\b|\s(?:on\w+|src)\s*=|@import\b/i.test(html))
    throw Error('New Dungeon side effects require review before embedding.');
  const adapter = once(once(connectDungeon.toString(), '/* standalone presentation and actions */',
    actions.trim()), 'null /* standalone tick */', clock);
  const js = '/* dungeon:js:start */\n;(' + adapter + ')();\n/* dungeon:js:end */';
  return {html, js};
}

export function updateDungeon(city, fragments) {
  let result = lf(city);
  for (const [kind, fragment] of Object.entries(fragments)) {
    const lines = fragment.split('\n');
    const start = lines[0], end = lines.at(-1);
    const old = inner(result, start, end);
    result = once(result, start + old + end, fragment);
  }
  return city.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv.slice(2).join(' ');
  const fragments = dungeonFragments(read('dungeon/index.html'));
  if (mode === '--stage city-ui') {
    mkdirSync(path.join(root, 'city-ui'), {recursive:true});
    for (const [ext, fragment] of Object.entries(fragments))
      writeFileSync(path.join(root, 'city-ui/dungeon.' + ext), fragment + '\n');
  } else if (mode === '--check' || mode === '--update') {
    const target = 'electronic-church/public/index.html';
    const city = read(target);
    const result = updateDungeon(city, fragments);
    if (result !== city) {
      if (mode === '--check') throw Error('Stale Dungeon room: run node tools/dungeon/embed.mjs --update and rebuild Deft.');
      if (read(target) !== city) throw Error('Main page changed during build.');
      writeFileSync(path.join(root, target), result);
    }
    console.log('Dungeon room matches standalone source.');
  } else throw Error('Usage: node tools/dungeon/embed.mjs --check | --update | --stage city-ui');
}
