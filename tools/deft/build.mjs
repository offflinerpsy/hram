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

// Use the unmodified Fontsource subsets. Only display titles opt into this face.
// Keep the WOFF2 inside the document: both Hram servers require font-src data:.
function displayFont() {
  const dir = path.join(here, 'node_modules/@fontsource/tiny5');
  const ranges = {
    cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
    latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
  };
  return Object.entries(ranges).map(([language, range]) => {
    const bytes = readFileSync(path.join(dir, 'files', 'tiny5-' + language + '-400-normal.woff2'));
    if (bytes.toString('ascii', 0, 4) !== 'wOF2') throw new Error('Invalid Tiny5 subset: ' + language);
    return '@font-face{font-family:HramPixel;font-weight:400;font-style:normal;font-display:swap;' +
      'src:url(data:font/woff2;base64,' + bytes.toString('base64') + ') format("woff2");unicode-range:' + range + '}';
  }).join('\n') + '\n.pixel-title{font-family:HramPixel,ui-monospace,monospace;font-weight:400;letter-spacing:0;font-synthesis:none}';
}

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
    const pixel = /\b(?:pixel-title|HramPixel)\b/.test(source);
    const css = read(path.join(tmp, 'output.css')).trim() + (pixel ? '\n' + displayFont() : '');
    // Quoted SVG data URIs can themselves contain url(%23...) filter references.
    const external = [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)]
      .some(([, double, single, raw]) => !/^(?:data:|#)/i.test(double ?? single ?? raw));
    if (!css.includes('--color-primary:') || /<\/style|@import\b/i.test(css) || external) {
      throw new Error('Missing theme or non-self-contained CSS; refusing to inline.');
    }
    // Each independently portable HTML file carries the upstream licenses.
    const packages = ['daisyui', 'tailwindcss'];
    if (pixel) packages.push('@fontsource/tiny5');
    const licenses = packages.map(name =>
      '/*! ' + name + '\n' + read(path.join(here, 'node_modules', name, 'LICENSE')).trim() + '\n*/'
    );
    // Only legacy daisyUI example SVGs need the extra notices. Pixel art uses
    // the same symbol IDs but none of the original icon paths.
    if (/M21\.64,13a1,1|M5\.64,17l-|400 145\.49 366\.51/.test(source)) {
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
