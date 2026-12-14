import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {inlineCss} from './build.mjs';

const slot = '<style id="hram-deft"></style>';
test('only a unique, complete style slot is replaceable', () => {
  for (const bad of [
    '', slot + slot, '<style id="hram-deft">',
    '<style id="hram-deft"><script></script></style>',
    '<style id="hram-deft">/*! daisyui\n*/.btn{}<style>.preserve{color:red}</style>',
  ]) {
    assert.throws(() => inlineCss(bad), /single complete/);
  }
});

test('compiled styles are local, stable, contain only the requested page, and preserve the markup', () => {
  const head = '<!doctype html><html data-theme="dim"><head>';
  const body = '</head><body><svg><symbol id="mark"><path d="M21.64,13a1,1,0,0,0-1.05-.14"/></symbol></svg><button class="btn btn-primary md:flex">A</button>' +
    '<script>const row = \'<span class="badge badge-outline">ok</span>\';</script></body></html>';
  const built = inlineCss(head + slot + body);
  assert.ok(built.startsWith(head + '<style id="hram-deft">'));
  assert.ok(built.endsWith('</style>' + body));
  const css = built.slice(head.length, -body.length);
  for (const fragment of ['Pouya Saadeghi', 'Tailwind Labs', 'IconScout Simple License', '2015-present Ionic', '.btn-primary', '.badge-outline', '.md\\:flex', '--color-base-100:']) {
    assert.ok(css.includes(fragment), fragment);
  }
  assert.doesNotMatch(css, /\.mockup-phone\b|@import\b|@font-face/);
  assert.equal(inlineCss(built), built);
  const windows = built.replaceAll('\n', '\r\n');
  assert.equal(inlineCss(windows), windows);
});

test('external assets cannot leak into a standalone build', () => {
  assert.throws(() => inlineCss(slot + '<div class="bg-[url(https://example.invalid/a.svg)]"></div>'), /non-self-contained/);
});

test('display titles bundle only the checked Cyrillic and Latin webfonts, with the OFL', () => {
  const css = inlineCss(slot + '<svg><symbol id="mark"></symbol></svg><h1 class="pixel-title">Храм · Dungeon</h1>');
  assert.match(css, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.match(css, /\.pixel-title\{font-family:HramPixel,/);
  assert.match(css, /unicode-range:U\+0301,U\+0400-045F/);
  assert.doesNotMatch(css, /IconScout Simple License|2015-present Ionic/);
  // fc-query verified U+0400–045F (including Ё and ё) and U+0020–007E.
  // Revalidate glyph coverage before accepting different binaries.
  const fonts = [...css.matchAll(/data:font\/woff2;base64,([a-zA-Z0-9+/=]+)/g)];
  assert.deepEqual(fonts.map(([, data]) => createHash('sha256').update(data, 'base64').digest('hex')), [
    '260b9770eb5139d540b701223e334ef7946b37f3d8aaadfd23c99f680bd99467',
    'd504150ce1ccb5df356609a2bbba16254b7a28f2e41634f792bb2b369f459514',
  ]);
  assert.equal(inlineCss(css), css);
});
