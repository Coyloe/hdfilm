// Download text (src/dlfmt.js) and the İndir panel's progress bar (src/download.js). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const MB = 1048576;
const d = (o) => ({ got: 450 * MB, total: 1800 * MB, speed: 5 * MB, state: 0, ...o });
const { dlText, dlPct } = new Function(read('dlfmt.js') + 'return { dlText, dlPct };')();

function panel() {
  const made = [], window = {};
  const el = () => { const e = { style: {}, textContent: '', append() {}, setAttribute() {} }; made.push(e); return e; };
  new Function('window', 'document', 'location', 'addEventListener', read('dlfmt.js') + read('download.js'))(
    window, { addEventListener() {}, createElement: el, body: { append() {} } }, { host: '' }, () => {});
  const text = () => made.map((e) => e.textContent).join('');
  const width = () => made.map((e) => e.style.width).find(Boolean);
  return { progress: window.hdxProgress, made, text, width };
}

test('percent, size, speed and time left', () => {
  assert.equal(dlText(d()), '%25 · 450 MB / 1.8 GB · 5.0 MB/s · 5 dk');
  assert.match(dlText(d({ got: 1750 * MB })), /10 sn$/);
});
test('unknown size or speed leaves those parts out', () => {
  assert.equal(dlText(d({ got: 3 * MB, total: -1, speed: 0 })), '3 MB');
  assert.equal(dlPct(d({ total: -1 })), 0);
});
test('finished and stopped downloads say so', () => {
  assert.equal(dlText(d({ state: 2 })), 'İndirme bitti ✓');
  assert.equal(dlPct(d({ state: 2 })), 100);
  assert.match(dlText(d({ state: 1 })), /İndirme durdu/);
  assert.equal(dlText(d({ state: 3 })), 'İndirme iptal edildi');
});
test('the panel keeps one bar and moves it', () => {
  const p = panel();
  p.progress(d());
  const count = p.made.length;
  p.progress(d({ got: 900 * MB }));
  assert.equal(p.width(), '50%');
  assert.match(p.text(), /%50/);
  assert.equal(p.made.length, count);
});
