import assert from 'node:assert/strict';
import { test } from 'node:test';

import { coverFor, coverInPage, coverPages, CoverTries, novelbuddyCover } from '../src/lib/covers.ts';

test('novel covers on hosts that are gone come from NovelBuddy, other covers are kept', () => {
  const buddy = 'https://rs.novelbuddy.me/covers/shadow-slave.png';
  assert.equal(novelbuddyCover('shadow-slave'), buddy);
  assert.equal(coverFor({ source: 'novelbin', id: 'shadow-slave', cover: 'https://images.novelbin.me/novel_80_113/shadow-slave.jpg' }), buddy);
  // Saved by earlier versions, or synced from the website.
  assert.equal(coverFor({ source: 'novelbin', id: 'shadow-slave', cover: 'https://novelfire.net/server-1/shadow-slave.jpg' }), buddy);
  assert.equal(coverFor({ source: 'novelfire', id: 'shadow-slave', cover: 'https://novelfire.net/server-1/shadow-slave.jpg' }), buddy);
  assert.equal(coverFor({ source: 'novelbin', id: 'shadow-slave' }), buddy);
  assert.equal(coverFor({ source: 'novelbin', id: 'x', cover: 'https://example.com/x.png' }), 'https://example.com/x.png');
  assert.equal(coverFor({ source: 'webtoons', id: 'x', cover: 'https://images.novelbin.me/x.jpg' }), 'https://images.novelbin.me/x.jpg');
  assert.equal(coverFor({ source: 'webtoons', id: 'x' }), undefined);
});

test('pages to look a missing cover up on, only for titles whose own cover is gone', () => {
  assert.deepEqual(coverPages({ source: 'novelbin', id: 'a-b' }), ['https://novgo.net/a-b.html', 'https://novelbuddy.me/a-b']);
  assert.deepEqual(coverPages({ source: 'novelbin', id: 'a-b', cover: 'https://example.com/x.png' }), []);
  assert.deepEqual(coverPages({ source: 'mangapill', id: 'a-b' }), []);
});

test('the cover named in a page', () => {
  assert.equal(coverInPage('<meta property="og:image" content="https://x.net/a.jpg?a=1&amp;b=2">'), 'https://x.net/a.jpg?a=1&b=2');
  assert.equal(coverInPage('<meta property="og:image:alt" content="Title">'), undefined);
  assert.equal(coverInPage('<meta property="og:image" content="/a.jpg">'), undefined);
});

test('a cover is fetched once at a time, and one that failed is left alone for a while', () => {
  let now = 0;
  const tries = new CoverTries(1000, () => now);
  assert.equal(tries.begin('a'), true);
  assert.equal(tries.begin('a'), false, 'already being fetched');
  assert.equal(tries.begin('b'), true, 'another title is not held up');
  tries.end('a', false);
  assert.equal(tries.begin('a'), false, 'failed just now');
  now = 1000;
  assert.equal(tries.begin('a'), true);
  tries.end('a', true);
  assert.equal(tries.begin('a'), true, 'fetched again if the title was deleted and downloaded anew');
});
