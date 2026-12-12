// Pure helpers of src/libview.js (the Library view, spliced into titlebar.html). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/libview.js', import.meta.url), 'utf8');
const { libGroup, libMatch, libProgress } = new Function(`${src}\nreturn { libGroup, libMatch, libProgress };`)();

const film = (id, t, more) => ({ id, t, s: null, n: null, e: null, p: null, pos: 0, dur: null, w: false, ...more });
const ep = (id, s, n, e, more) => ({ id, t: s, s, n, e, p: null, pos: 0, dur: null, w: false, ...more });

test('films stand alone, the episodes of a series share one card, A-Z in Turkish order', () => {
  const cards = libGroup([film(1, 'Zindan'), ep(2, 'Dark', 1, 2), film(3, 'Çukur'), ep(4, 'Dark', 1, 1), film(5, 'Cesur'), film(6, '10 Things')]);
  assert.deepEqual(cards.map((c) => c.t), ['10 Things', 'Cesur', 'Çukur', 'Dark', 'Zindan']);
  const dark = cards[3];
  assert.deepEqual(dark.eps.map((x) => x.id), [4, 2], 'episodes in order');
  assert.equal(cards[0].eps, null);
});

test('numbers in titles sort naturally', () => {
  assert.deepEqual(libGroup([film(1, 'Film 10'), film(2, 'Film 2')]).map((c) => c.t), ['Film 2', 'Film 10']);
});

test('a series takes the first poster any episode has and is watched only when every episode is', () => {
  const [c] = libGroup([ep(1, 'Dark', 1, 1, { w: true }), ep(2, 'Dark', 1, 2, { p: 's-dark.jpg' })]);
  assert.equal(c.p, 's-dark.jpg');
  assert.equal(c.w, false);
  assert.equal(libGroup([ep(1, 'Dark', 1, 1, { w: true })])[0].w, true);
});

test('progress shows only for something started and not finished', () => {
  assert.equal(libProgress(film(1, 'a', { pos: 600, dur: 3000 })), 0.2);
  assert.equal(libProgress(film(1, 'a', { pos: 0, dur: 3000 })), 0, 'not started');
  assert.equal(libProgress(film(1, 'a', { pos: 2950, dur: 3000 })), 0, 'at the credits');
  assert.equal(libProgress(film(1, 'a', { pos: 600, dur: null })), 0, 'length unknown');
  assert.equal(libProgress(film(1, 'a', { pos: 600, dur: 3000, w: true })), 0, 'marked watched');
});

test('search ignores case and Turkish letters', () => {
  const [c] = libGroup([film(1, 'Kötü Ruh: İlk Işık')]);
  for (const q of ['kötü', 'KOTU', 'ilk isik', 'ruh', '']) assert.ok(libMatch(c, q), q);
  assert.ok(!libMatch(c, 'dark'));
});
