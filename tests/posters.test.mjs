// Pure helpers of src/posters.js (a fragment spliced into inject.js). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/posters.js', import.meta.url), 'utf8');
const { posterPick, isPoster } = new Function('isTop', 'window', 'location', `${src}\nreturn { posterPick, isPoster };`)(
  false, {}, { origin: 'https://www.hdfilmcehennemi.nl' });

const S = 'https://x.nl/images/list/poster/a.webp 1x, https://x.nl/images/list/poster/a@2x.webp 2x';

test('posterPick takes the 2x poster on a 1.375 screen, like the browser would', () => {
  assert.equal(posterPick(S, 1.375), 'https://x.nl/images/list/poster/a@2x.webp');
});

test('posterPick takes the 1x poster on a 1x screen', () => {
  assert.equal(posterPick(S, 1), 'https://x.nl/images/list/poster/a.webp');
});

test('posterPick takes the largest when the screen is denser than every candidate', () => {
  assert.equal(posterPick(S, 3), 'https://x.nl/images/list/poster/a@2x.webp');
});

test('posterPick is null without a srcset', () => {
  assert.equal(posterPick('', 2), null);
});

test('isPoster accepts the site\'s poster images only', () => {
  assert.equal(isPoster('https://www.hdfilmcehennemi.nl/images/list/cover/teror-izle@2x.webp'), true);
  assert.equal(isPoster('data:image/png;base64,iVBOR'), false);
  assert.equal(isPoster('https://www.hdfilmcehennemi.nl/assets/front/img/player-play.webp'), false);
  assert.equal(isPoster('https://evil.example/images/list/a.webp'), false);
});
