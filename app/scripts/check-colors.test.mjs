// Tests for the colour-literal gate (scripts/check-colors.mjs). Run: node --test scripts/check-colors.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanCss, scanMarkup, scan } from './check-colors.mjs';

const found = (hits) => hits.map((h) => h.found);

test('a stylesheet literal in any property fails, not only color and background', () => {
  assert.deepEqual(found(scanCss('.a { border: 1px solid #fff; }')), ['#fff']);
  assert.deepEqual(found(scanCss('.a { box-shadow: 0 0 0 2px rgba(0,0,0,.4); }')), ['rgba()']);
  assert.deepEqual(found(scanCss('.a { outline-color: white; }')), ['white']);
  assert.deepEqual(found(scanCss('.a { --mine: oklch(0.7 0.1 200); }')), ['oklch()']);
  assert.deepEqual(found(scanCss('.a { fill: black }')), ['black']);
});

test('tokens, keywords, comments and urls pass', () => {
  assert.deepEqual(scanCss('.a { color: var(--text-primary); border: 1px solid currentColor; background: transparent; }'), []);
  assert.deepEqual(scanCss('/* #fff in a comment */ .a { color: var(--x); }'), []);
  assert.deepEqual(scanCss('.a { background-image: url("data:image/svg+xml;fill=%23fff"); }'), []);
  assert.deepEqual(scanCss(".a { font-family: 'Plex Black', sans-serif; }"), []);
  assert.deepEqual(scanCss('.a:hover { color: var(--x); }'), []);
});

test('Tailwind palette and arbitrary colours fail in templates and TypeScript', () => {
  assert.deepEqual(found(scanMarkup('<div class="bg-black/10 p-2"></div>')), ['bg-black/10']);
  assert.deepEqual(found(scanMarkup("hlm('hover:text-red-500')", { ts: true })), ['hover:text-red-500']);
  assert.deepEqual(found(scanMarkup('<i class="text-[#ff0000]"></i>')), ['text-[#ff0000]']);
  assert.deepEqual(scanMarkup('<div class="bg-(--scrim) text-(--text-muted) border-border"></div>'), []);
  assert.deepEqual(scanMarkup('PR #123 and issue #1182', { ts: true }), []);
});

test('inline style literals fail, token styles pass', () => {
  assert.deepEqual(found(scanMarkup('<b style="color: #c00"></b>')), ['#c00']);
  assert.deepEqual(found(scanMarkup(`<b [style.background]="'red'"></b>`)), ['red']);
  assert.deepEqual(scanMarkup('<b style="color: var(--error-text)"></b>'), []);
});

test('the Workbench sources carry no colour literal outside the token files', () => {
  assert.deepEqual(scan(['src', 'libs', 'package']), []);
});
