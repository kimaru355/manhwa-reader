import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canRead, chaptersFor, foldersOverlap, planFolder, splitPdf, titleFromName, type Entry, type OutlineItem } from '../src/lib/importPlan.ts';

const item = (title: string, page: number, level = 0): OutlineItem => ({ title, page, level });
const names = (parts: { name: string }[]) => parts.map((p) => p.name);

const file = (name: string, size = 10): Entry => ({ uri: `u/${name}`, name, dir: false, size });
const dir = (name: string, children: Entry[]): Entry => ({ uri: `u/${name}`, name, dir: true, size: 0, children });

// ---- PDFs ----

test('a PDF without a chapter list is split every 100 pages', () => {
  const { parts, listed } = splitPdf(20_000, []);
  assert.equal(listed, false);
  assert.equal(parts.length, 200);
  assert.deepEqual(parts[0], { name: 'Chapter 1 · pages 1–100', from: 0, count: 100 });
  assert.deepEqual(parts[199], { name: 'Chapter 200 · pages 19901–20000', from: 19_900, count: 100 });
});

test('the last 100-page part holds what is left, and a short PDF is one chapter', () => {
  assert.deepEqual(splitPdf(250, []).parts.map((p) => p.count), [100, 100, 50]);
  assert.deepEqual(splitPdf(100, []).parts.map((p) => p.count), [100]);
  assert.deepEqual(splitPdf(1, []).parts, [{ name: 'Chapter 1', from: 0, count: 1 }]);
  assert.deepEqual(splitPdf(0, []).parts, []);
});

test("a PDF's own chapters are used, whatever their length", () => {
  const { parts, listed } = splitPdf(900, [item('Chapter 1', 0), item('Chapter 2', 12), item('Epilogue', 700)]);
  assert.equal(listed, true);
  assert.deepEqual(parts, [
    { name: 'Chapter 1', from: 0, count: 12 },
    { name: 'Chapter 2', from: 12, count: 688 },
    { name: 'Epilogue', from: 700, count: 200 },
  ]);
});

test('pages before the first chapter are kept', () => {
  const { parts } = splitPdf(50, [item('Chapter 1', 5), item('Chapter 2', 20)]);
  assert.deepEqual(parts[0], { name: 'Opening pages', from: 0, count: 5 });
  assert.equal(parts.reduce((n, p) => n + p.count, 0), 50);
});

test('chapters inside volumes are found', () => {
  const { parts } = splitPdf(100, [
    item('Prologue', 0),
    item('Volume 1', 5),
    item('Chapter 1', 5, 1),
    item('Chapter 2', 20, 1),
    item('Volume 2', 50),
    item('Chapter 3', 50, 1),
    item('Chapter 4', 70, 1),
  ]);
  assert.deepEqual(names(parts), ['Prologue', 'Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4']);
});

test('sections inside chapters do not split them further', () => {
  const { parts } = splitPdf(100, [
    item('Chapter 1', 0),
    item('The road', 3, 1),
    item('The inn', 9, 1),
    item('Chapter 2', 30),
    item('Morning', 31, 1),
  ]);
  assert.deepEqual(names(parts), ['Chapter 1', 'Chapter 2']);
});

test('a list wrapped in one entry with the book’s name uses what is inside it', () => {
  const { parts } = splitPdf(60, [item('My Book', 0), item('Dawn', 0, 1), item('Noon', 20, 1), item('Dusk', 40, 1)]);
  assert.deepEqual(names(parts), ['Dawn', 'Noon', 'Dusk']);
});

test('a chapter list that is out of order, repeated or broken still covers every page once', () => {
  const { parts } = splitPdf(100, [
    item('Chapter 3', 60),
    item('Chapter 1', 0),
    item('Chapter 2', 30),
    item('Chapter 2b', 30),
    item('Nowhere', -1),
    item('Past the end', 500),
    item('   ', 80),
  ]);
  assert.deepEqual(names(parts), ['Chapter 1', 'Chapter 2 · Chapter 2b', 'Chapter 3', 'Chapter 4']);
  let next = 0;
  for (const p of parts) {
    assert.equal(p.from, next);
    next += p.count;
  }
  assert.equal(next, 100);
});

test('a chapter list with a single usable entry counts as none', () => {
  const r = splitPdf(250, [item('Cover', 0), item('Broken', -1)]);
  assert.equal(r.listed, false);
  assert.equal(r.parts.length, 3);
});

// ---- Folders ----

test('subfolders of images become chapters in natural order, pages too', () => {
  const plan = planFolder([
    dir('Chapter 10', [file('1.jpg')]),
    dir('Chapter 2', [file('10.png'), file('2.png'), file('1.webp')]),
    dir('Chapter 1', [file('a.jpeg')]),
  ]);
  assert.deepEqual(names(plan.chapters), ['Chapter 1', 'Chapter 2', 'Chapter 10']);
  assert.deepEqual(plan.chapters[1].files.map((f) => f.name), ['1.webp', '2.png', '10.png']);
  assert.equal(plan.chapters[1].kind, 'images');
});

test('PDF and text files become chapters named without their ending', () => {
  const plan = planFolder([file('002 - Chapter 2.pdf'), file('001 - Chapter 1.PDF'), file('Notes.txt')]);
  assert.deepEqual(plan.chapters.map((c) => [c.name, c.kind]), [
    ['001 - Chapter 1', 'pdf'],
    ['002 - Chapter 2', 'pdf'],
    ['Notes', 'text'],
  ]);
});

test('volumes keep their name in front, but a wrapper every chapter shares is dropped', () => {
  const plan = planFolder([
    dir('Book', [dir('Vol 1', [dir('Ch 1', [file('1.jpg')])]), dir('Vol 2', [dir('Ch 1', [file('1.jpg')])])]),
  ]);
  assert.deepEqual(names(plan.chapters), ['Vol 1 · Ch 1', 'Vol 2 · Ch 1']);
});

test('images beside the chapters are the cover, not a chapter', () => {
  const plan = planFolder([file('banner.jpg'), file('cover.png'), dir('Ch 1', [file('1.jpg')])]);
  assert.deepEqual(names(plan.chapters), ['Ch 1']);
  assert.equal(plan.cover?.name, 'cover.png');
  assert.deepEqual(plan.skipped.map((f) => f.name), ['banner.jpg']);
});

test('a folder of only images is one chapter', () => {
  const plan = planFolder([file('2.jpg'), file('1.jpg')]);
  assert.deepEqual(names(plan.chapters), ['Chapter 1']);
  assert.equal(plan.chapters[0].files.length, 2);
  assert.equal(plan.cover, undefined);
});

test('other files are reported, and system files and empty files are not chapters', () => {
  const plan = planFolder([
    dir('Ch 1', [file('1.jpg'), file('.nomedia'), file('Thumbs.db'), file('ComicInfo.xml'), file('2.jpg', 0)]),
    file('Vol 2.cbz'),
    dir('Empty', []),
  ]);
  assert.deepEqual(plan.chapters.map((c) => c.files.map((f) => f.name)), [['1.jpg']]);
  assert.deepEqual(plan.skipped.map((f) => f.name).sort(), ['2.jpg', 'ComicInfo.xml', 'Vol 2.cbz']);
});

test('a folder with nothing to read has no chapters', () => {
  assert.deepEqual(planFolder([file('a.cbz'), dir('x', [])]).chapters, []);
});

test('text files only count when reading as text, images only as pages, PDFs either way', () => {
  const plan = planFolder([dir('Ch 1', [file('1.jpg')]), file('Ch 2.pdf'), file('readme.txt')]);
  assert.deepEqual(names(chaptersFor(plan.chapters, 'pages')), ['Ch 1', 'Ch 2']);
  assert.deepEqual(names(chaptersFor(plan.chapters, 'text')), ['Ch 2', 'readme']);
  assert.equal(canRead(plan.chapters, 'pages'), true);
  assert.equal(canRead(planFolder([file('a.txt')]).chapters, 'pages'), false);
});

// ---- Names and places ----

test('a title is made from a file or folder name', () => {
  assert.equal(titleFromName('My_Novel_Vol_1.pdf'), 'My Novel Vol 1');
  assert.equal(titleFromName('Panty Note - chapters'), 'Panty Note');
  assert.equal(titleFromName('.pdf'), 'Untitled');
});

test('a folder that holds, or is inside, the downloads is recognised', () => {
  const tree = (p: string) => `content://com.android.externalstorage.documents/tree/${encodeURIComponent(p)}`;
  const doc = (t: string, p: string) => `${tree(t)}/document/${encodeURIComponent(p)}`;
  const downloads = doc('primary:Books', 'primary:Books/manhwa-reader/downloads');
  assert.equal(foldersOverlap(tree('primary:Books'), downloads), true);
  assert.equal(foldersOverlap(tree('primary:Books/manhwa-reader/downloads/One'), downloads), true);
  assert.equal(foldersOverlap(tree('primary:'), downloads), true);
  assert.equal(foldersOverlap(downloads, downloads), true);
  assert.equal(foldersOverlap(tree('primary:Books/manhwa-reader/downloads2'), downloads), false);
  assert.equal(foldersOverlap(tree('primary:Novels'), downloads), false);
  assert.equal(foldersOverlap(tree('1A2B-3C4D:Books'), downloads), false);
});
