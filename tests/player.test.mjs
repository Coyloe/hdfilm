// Pure helpers of src/player.js (the Library player, spliced into titlebar.html). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/player.js', import.meta.url), 'utf8');
const { srtToVtt, subDecode, nextEpisode, startAt, fmtTime, playable } =
  new Function(`${src}\nreturn { srtToVtt, subDecode, nextEpisode, startAt, fmtTime, playable };`)();

test('srt becomes vtt: header, dots in the times, Windows line ends', () => {
  const srt = '﻿1\r\n00:00:01,500 --> 00:00:03,000\r\nMerhaba\r\n\r\n2\r\n01:02:03,004 --> 01:02:05,000\r\nİkinci satır\r\n';
  assert.equal(srtToVtt(srt), 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nMerhaba\n\n2\n01:02:03.004 --> 01:02:05.000\nİkinci satır\n');
});

test('vtt stays as it is', () => {
  assert.equal(srtToVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nA\n'), 'WEBVTT\n\n00:01.000 --> 00:02.000\nA\n');
});

test('subtitles in UTF-8 or the old Turkish Windows code page both read right', () => {
  assert.equal(subDecode(new TextEncoder().encode('Şöyle güzel')), 'Şöyle güzel');
  assert.equal(subDecode(new Uint8Array([0xde, 0xf6, 0x79, 0x6c, 0x65, 0x20, 0xfd])), 'Şöyle ı', 'windows-1254');
});

test('the next episode is the following one of the same series in the library', () => {
  const items = [
    { id: 1, s: 'Dark', n: 1, e: 1 }, { id: 3, s: 'Dark', n: 2, e: 1 }, { id: 2, s: 'Dark', n: 1, e: 2 },
    { id: 4, s: 'Other', n: 1, e: 3 }, { id: 5, s: null },
  ];
  assert.equal(nextEpisode(items, 1).id, 2);
  assert.equal(nextEpisode(items, 2).id, 3, 'into the next season');
  assert.equal(nextEpisode(items, 3), null, 'last one');
  assert.equal(nextEpisode(items, 5), null, 'a film');
});

test('it starts where you left off, unless that was the very start or the end', () => {
  assert.equal(startAt(600, 3000), 600);
  assert.equal(startAt(3, 3000), 0);
  assert.equal(startAt(2900, 3000), 0, 'watched to the credits: from the start');
  assert.equal(startAt(600, null), 600, 'length not known yet');
});

test('times read like a player', () => {
  assert.equal(fmtTime(0), '0:00');
  assert.equal(fmtTime(125.9), '2:05');
  assert.equal(fmtTime(3723), '1:02:03');
  assert.equal(fmtTime(NaN), '0:00');
});

test('only what WebView2 can play opens inside', () => {
  assert.ok(playable({ x: 'mp4' }) && playable({ x: 'mkv' }) && playable({ x: 'webm' }));
  assert.ok(!playable({ x: 'avi' }) && !playable({ x: null }));
});
