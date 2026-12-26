import assert from 'node:assert/strict';
import { test } from 'node:test';

import { looksLikeText, textFileParagraphs, toParagraphs } from '../src/lib/pdfText.ts';

test('a PDF is text when most of its sampled pages hold a good amount of it', () => {
  assert.equal(looksLikeText([1800, 1500, 0, 2100, 900]), true);
  assert.equal(looksLikeText([0, 0, 12, 0, 1500]), false);
  assert.equal(looksLikeText([40, 60, 35]), false);
  assert.equal(looksLikeText([]), false);
});

test('wrapped lines are joined and a short last line ends the paragraph', () => {
  const page = [
    'The road went on for a long way before it turned towards the',
    'river, and nobody spoke until the lights of the town came',
    'into view.',
    'By then it was late and the gates had already been closed for',
    'the night.',
  ].join('\r\n');
  assert.deepEqual(toParagraphs([page]), [
    'The road went on for a long way before it turned towards the river, and nobody spoke until the lights of the town came into view.',
    'By then it was late and the gates had already been closed for the night.',
  ]);
});

test('a paragraph carries on over a page break', () => {
  const pages = ['She opened the letter slowly, reading each of the words as', 'though they might change if she hurried through them at all.'];
  assert.deepEqual(toParagraphs(pages), [
    'She opened the letter slowly, reading each of the words as though they might change if she hurried through them at all.',
  ]);
});

test('words split at the end of a line are put back together', () => {
  const page = 'It was an extraordi-\r\nnary evening and every one of the guests had some\uFFFE\r\nthing to say about the well-\r\nKnown singer.';
  assert.deepEqual(toParagraphs([page]), [
    'It was an extraordinary evening and every one of the guests had something to say about the well-Known singer.',
  ]);
});

test('headings stand on their own', () => {
  const page = [
    'Chapter 5',
    'The Long Night',
    'Nobody had slept, and the fire had burned down to a few small',
    'embers by the time the watch was changed again.',
  ].join('\n');
  assert.deepEqual(toParagraphs([page]), [
    'Chapter 5',
    'The Long Night',
    'Nobody had slept, and the fire had burned down to a few small embers by the time the watch was changed again.',
  ]);
});

test('page numbers and running headers are left out, chapter headings are not', () => {
  const body = (n: number) => `Line one of page ${n} which is long enough to look like prose\nand ends here ${n}.`;
  const pages = [1, 2, 3, 4, 5, 6].map((n) => `${n % 2 ? 'MY GREAT NOVEL' : 'A. WRITER'}\n${n === 4 ? 'Chapter 2\n' : ''}${body(n)}\n${n + 10}`);
  const text = toParagraphs(pages).join('\n');
  assert.doesNotMatch(text, /MY GREAT NOVEL|A\. WRITER|^\d+$/m);
  assert.match(text, /^Chapter 2$/m);
  for (const n of [1, 2, 3, 4, 5, 6]) assert.match(text, new RegExp(`ends here ${n}\\.`));
});

test('a page number and header are left out in whichever order the PDF has them', () => {
  const body = (n: number) => `Line one of page ${n} which is long enough to look like prose\nand ends here ${n}.`;
  for (const top of [(n: number) => `${n}\nTHE LONG ROAD\n`, (n: number) => `THE LONG ROAD\n${n}\n`]) {
    const text = toParagraphs([1, 2, 3, 4, 5].map((n) => top(n) + body(n))).join('\n');
    assert.doesNotMatch(text, /LONG ROAD|^\d+$/m);
  }
  const below = toParagraphs([1, 2, 3, 4, 5].map((n) => `${body(n)}\nTHE LONG ROAD\n${n}`)).join('\n');
  assert.doesNotMatch(below, /LONG ROAD|^\d+$/m);
});

test('chapter headings at the top of many pages are not taken for running headers', () => {
  const pages = [1, 2, 3, 4].map((n) => `Chapter ${n}\nA short tale about the number that is told in one single line ${n}.`);
  assert.equal(toParagraphs(pages).filter((p) => /^Chapter \d$/.test(p)).length, 4);
});

test('a line of speech after a finished sentence starts a new paragraph', () => {
  const page = 'He put the cup down on the table and looked at her for a while.\n“You came back,” he said, and it was not quite a question then.';
  assert.equal(toParagraphs([page]).length, 2);
});

test('Chinese and Japanese lines are joined without a space', () => {
  assert.deepEqual(toParagraphs(['吾輩は猫である名前はまだ無いどこで生れたかとんと見当が\nつかぬ何でも薄暗いじめじめした所でニャーニャー泣いて\nいた。']), [
    '吾輩は猫である名前はまだ無いどこで生れたかとんと見当がつかぬ何でも薄暗いじめじめした所でニャーニャー泣いていた。',
  ]);
});

test('pages without text give nothing', () => {
  assert.deepEqual(toParagraphs(['', ' \r\n ', '\u0000']), []);
});

test('a text file splits on blank lines, or on every line when it has none', () => {
  assert.deepEqual(textFileParagraphs('\uFEFFOne line\r\nand more.\r\n\r\n  Two.  \r\n\r\n\r\nThree.'), ['One line and more.', 'Two.', 'Three.']);
  assert.deepEqual(textFileParagraphs('First paragraph.\nSecond paragraph.\n'), ['First paragraph.', 'Second paragraph.']);
  assert.deepEqual(textFileParagraphs('  \n \n'), []);
});
