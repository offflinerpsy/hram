import assert from 'node:assert/strict';
import test from 'node:test';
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
  const body = '</head><body><svg><symbol id="mark"></symbol></svg><button class="btn btn-primary md:flex">A</button>' +
    '<script>const row = \'<span class="badge badge-outline">ok</span>\';</script></body></html>';
  const built = inlineCss(head + slot + body);
  assert.ok(built.startsWith(head + '<style id="hram-deft">'));
  assert.ok(built.endsWith('</style>' + body));
  const css = built.slice(head.length, -body.length);
  for (const fragment of ['Pouya Saadeghi', 'Tailwind Labs', 'IconScout Simple License', '2015-present Ionic', '.btn-primary', '.badge-outline', '.md\\:flex', '--color-base-100:']) {
    assert.ok(css.includes(fragment), fragment);
  }
  assert.doesNotMatch(css, /\.mockup-phone\b|@import\b/);
  assert.equal(inlineCss(built), built);
  const windows = built.replaceAll('\n', '\r\n');
  assert.equal(inlineCss(windows), windows);
});

test('external assets cannot leak into a standalone build', () => {
  assert.throws(() => inlineCss(slot + '<div class="bg-[url(https://example.invalid/a.svg)]"></div>'), /non-self-contained/);
});
