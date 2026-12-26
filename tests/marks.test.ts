import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chapterNumber, markedChapters, placeMarks, rangeLabel } from '../src/lib/marks.ts';

const chapters = ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4.1', 'Chapter 4.2', 'Chapter 7'].map((name, i) => ({ id: `c${i}`, name }));
const guide = (chapterStart: number, chapterEnd = chapterStart) => ({ chapterId: null, chapterStart, chapterEnd });
const own = (chapterId: string) => ({ chapterId, chapterStart: null, chapterEnd: null });

test('reads the number out of a chapter name', () => {
  assert.equal(chapterNumber('Chapter 12'), 12);
  assert.equal(chapterNumber('Chapter 12.5 END'), 12.5);
  assert.equal(chapterNumber('Season 2 Ch. 14'), 14);
  assert.equal(chapterNumber('Ep. 3 - 100 days'), 3);
  assert.equal(chapterNumber('12'), 12);
  assert.equal(chapterNumber('Prologue'), null);
});

test('a chapter number goes to that chapter, whatever order the list is in', () => {
  assert.equal(placeMarks(chapters, [guide(2)])[0].chapterId, 'c1');
  assert.equal(placeMarks([...chapters].reverse(), [guide(2)])[0].chapterId, 'c1');
});

test('a split chapter takes the bookmark of the whole one', () => {
  assert.equal(placeMarks(chapters, [guide(4)])[0].chapterId, 'c3');
  assert.deepEqual([...markedChapters(chapters, [guide(4)])], ['c3', 'c4']);
});

test('a range starts at its first listed chapter and marks all of them', () => {
  assert.equal(placeMarks(chapters, [guide(5, 9)])[0].chapterId, 'c5');
  assert.deepEqual([...markedChapters(chapters, [guide(2, 4)])], ['c1', 'c2', 'c3', 'c4']);
});

test('chapters the source does not have are left out; own chapter ids are kept as they are', () => {
  assert.deepEqual(placeMarks(chapters, [guide(50)]), []);
  assert.equal(placeMarks([], [own('gone')])[0].chapterId, 'gone');
});

test('only a range of several chapters gets a label', () => {
  assert.equal(rangeLabel(guide(2, 9)), 'Ch. 2–9');
  assert.equal(rangeLabel(guide(2)), null);
  assert.equal(rangeLabel(own('c1')), null);
});
