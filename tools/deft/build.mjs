import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = file => readFileSync(file, 'utf8');
const targets = {
  main: 'electronic-church/public/index.html',
  dungeon: 'dungeon/index.html',
};
const marker = '<style id="hram-deft">';
const close = '</style>';

function compile(source) {
  // Anchor module resolution at the locked toolchain. No CDN, global CLI or network.
  const tmp = mkdtempSync(path.join(here, '.build-'));
  try {
    writeFileSync(path.join(tmp, 'page.html'), source);
    writeFileSync(path.join(tmp, 'styles.css'), read(path.join(here, 'styles.css')));
    execFileSync(process.execPath, [
      path.join(here, 'node_modules/@tailwindcss/cli/dist/index.mjs'),
      '-i', 'styles.css', '-o', 'output.css', '--minify',
    ], {cwd: tmp, stdio: ['ignore', 'ignore', 'pipe']});
    const css = read(path.join(tmp, 'output.css')).trim();
    // Quoted SVG data URIs can themselves contain url(%23...) filter references.
    const external = [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)]
      .some(([, double, single, raw]) => !/^(?:data:|#)/i.test(double ?? single ?? raw));
    if (!css.includes('--color-primary:') || /<\/style|@import\b/i.test(css) || external) {
      throw new Error('Missing theme or non-self-contained CSS; refusing to inline.');
    }
    // Each independently portable HTML file carries the upstream licenses.
    const licenses = ['daisyui', 'tailwindcss'].map(name =>
      '/*! ' + name + '\n' + read(path.join(here, 'node_modules', name, 'LICENSE')).trim() + '\n*/'
    );
    // The dashboard reuses inline SVG paths from the daisyUI documentation.
    if (source.includes('<symbol id="mark"')) {
      for (const name of ['ionicons', 'unicons']) {
        const notice = read(path.join(here, 'notices', name + '.txt')).trim();
        if (/\*\/|<\/style/i.test(notice)) throw new Error('Invalid icon notice: ' + name);
        licenses.push('/*! ' + name + '\n' + notice + '\n*/');
      }
    }
    return [...licenses, css].join('\n');
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
}

export function inlineCss(html) {
  const start = html.indexOf(marker);
  const end = html.indexOf(close, start + marker.length);
  const previous = html.slice(start + marker.length, end);
  if (start < 0 || start !== html.lastIndexOf(marker) || end < 0 ||
      !/^(?:\s*$|\s*\/\*! daisyui\r?\n)/.test(previous) ||
      /<\/?(?:style|head|body|script|html)\b/i.test(previous)) {
    throw new Error('Expected a single complete hram-deft style block.');
  }
  const before = html.slice(0, start + marker.length);
  const after = html.slice(end);
  // Do not scan generated CSS. Keep scripts: they contain dynamic view templates.
  const eol = html.includes('\r\n') ? '\r\n' : '\n';
  const styles = compile(before + after).replace(/\r?\n/g, eol);
  return before + eol + styles + eol + after;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const names = args.filter(a => a !== '--check');
  if (names.length > 1 || names.some(name => !Object.hasOwn(targets, name))) {
    throw new Error('Usage: node build.mjs [--check] [main|dungeon]');
  }
  const results = (names.length ? names : Object.keys(targets)).map(name => {
    const file = path.resolve(here, '../..', targets[name]);
    const html = read(file);
    return {name, file, html, output: inlineCss(html)};
  });
  for (const {name, file, html, output} of results) {
    if (output === html) {
      console.log(name + ': up to date');
    } else if (check) {
      console.error(name + ': stale inline CSS');
      process.exitCode = 1;
    } else {
      if (read(file) !== html) throw new Error(name + ': page changed during build, retry.');
      writeFileSync(file, output);
      console.log(name + ': updated inline CSS');
    }
  }
}
