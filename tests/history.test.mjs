// Pure episode helpers of src/history.js. That file is a fragment spliced into inject.js, so it is loaded here
// with stand-ins for the page globals it touches at load time. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/history.js', import.meta.url), 'utf8');
const store = { getItem: () => null, setItem: () => {} };
const page = { addEventListener: () => {}, ipc: { postMessage: () => {} } };
const { epIndex, epDate, epNewSince, histPosterOf } = new Function('isTop', 'localStorage', 'window', 'location', 'document',
  `${src}\nreturn { epIndex, epDate, epNewSince, histPosterOf };`)(false, store, page, { origin: 'https://x', pathname: '/' }, {});

const S = '/dizi/teror-izle-5/';
const list = [
  { p: `${S}sezon-1/bolum-1/`, s: 1, n: 1, d: '25 Mart 2018' },
  { p: `${S}sezon-2/bolum-5/`, s: 2, n: 5, d: '09 Eylül 2019' },
  { p: `${S}sezon-2/bolum-6-hd1/`, s: 2, n: 6, d: '16 Eylül 2019' },
];

test('epIndex finds the episode by its address', () => {
  assert.equal(epIndex(list, `${S}sezon-2/bolum-5/`, ''), 1);
});

test('epIndex falls back to the season/episode label when the address differs', () => {
  assert.equal(epIndex(list, `${S}sezon-2/bolum-6/`, '2. Sezon 6. Bölüm'), 2);
});

test('epIndex is -1 for an episode not in the list', () => {
  assert.equal(epIndex(list, `${S}sezon-9/bolum-1/`, '9. Sezon 1. Bölüm'), -1);
});

test('epDate reads the site\'s Turkish dates as local midnight', () => {
  assert.equal(epDate('03 Şubat 2011'), new Date(2011, 1, 3).getTime());
  assert.equal(epDate('18 Kasım 2010'), new Date(2010, 10, 18).getTime());
});

test('epDate is 0 for text that is not a date', () => {
  assert.equal(epDate(''), 0);
  assert.equal(epDate('31 Foo 2020'), 0);
});

test('epNewSince returns the newest episode released after the day you last watched', () => {
  const at = new Date(2019, 8, 10, 22, 0).getTime(); // watched 2.5 on 10 Sep
  assert.equal(epNewSince(list, 1, at).n, 6);
});

test('epNewSince is null when nothing came out after that day', () => {
  assert.equal(epNewSince(list, 1, new Date(2019, 8, 16, 23, 0).getTime()), null); // same day as 2.6
});

test('epNewSince ignores episodes at or before where you are', () => {
  assert.equal(epNewSince(list, 2, new Date(2019, 8, 10).getTime()), null);
});

test("histPosterOf takes a film page's cover as its poster", () => {
  const html = '<img data-found="1" src="https://x/images/list/cover/evil-dead-burn.webp"><img src="https://x/images/list/poster/other.webp">';
  assert.equal(histPosterOf(html), '/images/list/poster/evil-dead-burn.webp');
});

test("histPosterOf takes a series page's first poster", () => {
  const html = '<img srcset="a 2x" loading="lazy" data-src="https://x/images/list/poster/the-mentalist-izle.webp">';
  assert.equal(histPosterOf(html), '/images/list/poster/the-mentalist-izle.webp');
});

test("histPosterOf is empty for a page without one (e.g. Cloudflare's check)", () => {
  assert.equal(histPosterOf('<title>Just a moment...</title>'), '');
});
