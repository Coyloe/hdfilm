// Pure helpers of src/ads.js (a fragment spliced into inject.js). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/ads.js', import.meta.url), 'utf8');
const { adBetHost, adExternal, AD_WORD, AD_SLOT } = new Function('document', 'window', 'location',
  `${src}\nreturn { adBetHost, adExternal, AD_WORD, AD_SLOT };`)(null, {}, { hostname: 'www.hdfilmcehennemi.nl', href: 'https://www.hdfilmcehennemi.nl/' });

test('betting hosts are caught by name, new ones included', () => {
  for (const h of ['sahabet123.com', 'x.1xbet.tr', 'bets10.org', 'super-casino.xyz', 'bahis-giris.net', 'slotking.io'])
    assert.equal(adBetHost(h), true, h);
});
test('ordinary hosts are left alone', () => {
  for (const h of ['hdfilmcehennemi.nl', 'cdn.jsdelivr.net', 'rapidrame.com', 'github.com']) assert.equal(adBetHost(h), false, h);
});
test('external: other sites only; the İndir host is allowed', () => {
  assert.equal(adExternal('img.hdfilmcehennemi.nl'), false);
  assert.equal(adExternal('cehennempass.pw'), false);
  assert.equal(adExternal('evil.example.com'), true);
});
test('ad words in text', () => {
  assert.equal(AD_WORD.test('Deneme Bonusu Veren Siteler'), true);
  assert.equal(AD_WORD.test('Canlı Bahis'), true);
  assert.equal(AD_WORD.test('Film izle'), false);
});
test('the site own ad boxes are all in the slot selector', () => {
  for (const c of ['[data-ad]', '.money-wrapper', '.money-text', '[data-fmh]', '.video-ust-banner']) assert.ok(AD_SLOT.includes(c), c);
});
