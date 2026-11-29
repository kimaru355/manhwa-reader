import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addCategory, emptyCategories, setInCategory } from '../src/lib/listCategories.ts';
import { eachLimit, followedIn, isFollowed, newChapterCount, trimIds, MAX_IDS, updatesCategoryId } from '../src/lib/updates.ts';

const ids = ['c1', 'c2', 'c3', 'c4', 'c5'];

test('nothing is new when the newest chapter was read', () => {
  assert.equal(newChapterCount(ids, new Set(['c5']), { baseline: 'c2' }), 0);
});

test('chapters after the furthest read are new', () => {
  assert.equal(newChapterCount(ids, new Set(['c1', 'c3']), { baseline: 'c1' }), 2);
});

test('chapters out before following are not new, even if unread', () => {
  assert.equal(newChapterCount(ids, new Set(), { baseline: 'c4' }), 1);
  assert.equal(newChapterCount(ids, new Set(['c1']), { baseline: 'c4' }), 1);
});

test('the reading position counts as read', () => {
  assert.equal(newChapterCount(ids, new Set(), { baseline: 'c1' }, 'c4'), 1);
});

test('with nothing to compare against, a title is not called new', () => {
  assert.equal(newChapterCount(ids, new Set(), {}), 0);
  assert.equal(newChapterCount(ids, new Set(), { baseline: 'gone' }), 0);
  assert.equal(newChapterCount(undefined, new Set(['c1']), { baseline: 'c1' }), 0);
});

test('the Updates category is found by name in either list', () => {
  let s = addCategory(emptyCategories(), 'wishlist', 'updates', 'u1');
  s = addCategory(s, 'favorites', 'Romance', 'r1');
  assert.equal(updatesCategoryId(s, 'wishlist'), 'u1');
  assert.equal(updatesCategoryId(s, 'favorites'), null);
  assert.equal(isFollowed(s, 'k'), false);
  s = setInCategory(s, 'wishlist', 'k', 'u1', true);
  assert.deepEqual(followedIn(s, 'k'), ['wishlist']);
  assert.equal(isFollowed(s, 'k'), true);
});

test('only the newest ids are kept', () => {
  const many = Array.from({ length: MAX_IDS + 5 }, (_, i) => `c${i}`);
  const kept = trimIds(many);
  assert.equal(kept.length, MAX_IDS);
  assert.equal(kept[kept.length - 1], many[many.length - 1]);
});

test('eachLimit runs every item, a few at a time', async () => {
  let running = 0;
  let peak = 0;
  const seen: number[] = [];
  await eachLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    seen.push(n);
    running--;
  });
  assert.equal(seen.length, 7);
  assert.ok(peak <= 3);
});
