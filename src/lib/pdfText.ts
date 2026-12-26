/**
 * Turns the text of PDF pages into paragraphs. A PDF only knows where each line sits, so lines have to be joined
 * back together, and page numbers and running headers taken out. Pure functions, so the rules can be tested.
 */

/** Characters on a page from which it counts as text (a page of a novel has 1,000 or more). */
const TEXT_PAGE = 200;

/** Whether a PDF is mostly text, from the number of characters on a sample of its pages. */
export function looksLikeText(chars: number[]): boolean {
  if (!chars.length) return false;
  return chars.filter((n) => n >= TEXT_PAGE).length > chars.length / 2;
}

const PAGE_NUMBER = /^[\s\-–—•|]*(page\s*)?\d{1,5}(\s*(of|\/)\s*\d{1,5})?[\s\-–—•|]*$/i;
const HEADING = /^(chapter|chap|ch|episode|ep|volume|vol|part|book)\b/i;
/** A line that finishes a sentence, closing quotes included. */
const FINISHED = /[.!?…。！？]["'”’»」』)\]]*$|["”»」』]$/;
const OPENS_SPEECH = /^["“«「『—–]/;
const CJK_END = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]$/;
const CJK_START = /^[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
/** The marks PDFs leave where a word was split: a soft hyphen, or U+FFFE. */
const SPLIT_WORD = /[\u00ad\ufffe]$/;

/** The same for every page's copy of a header, whatever page number is in it. Chapter headings keep their number. */
const headerKey = (line: string) => {
  const numbered = /^\d/.test(line) || /\d$/.test(line.slice(-1));
  return (numbered && !HEADING.test(line) ? line.replace(/^\d+\s+/, '').replace(/\s+\d+$/, '') : line).toLowerCase();
};

const splitLines = (text: string) =>
  text
    .replace(/\u0000/g, '')
    // Only where there is something to change: most spaces are single ones.
    .replace(/[ \t\u00a0]{2,}|[\t\u00a0]/g, ' ')
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim());

/**
 * How a line ends is all most rules look at. A chapter has thousands of lines and the phone's JavaScript engine is slow
 * at searching through long text, so only the end is searched.
 */
const tail = (s: string) => s.slice(-8);

/** The text of a run of pages as paragraphs. */
export function toParagraphs(pages: string[]): string[] {
  const texts = pages.map((p) => {
    const lines = splitLines(p);
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines;
  });

  // Lines that top or end many pages (left and right pages often differ) are headers and footers.
  const seen = new Map<string, number>();
  for (const lines of texts) {
    if (lines.length < 2) continue;
    // Two at each end: the page number can come before or after the header.
    for (const key of new Set([...lines.slice(0, 2), ...lines.slice(-2)].filter(Boolean).map(headerKey))) seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const often = Math.max(3, texts.length * 0.25);
  const isExtra = (line: string) => PAGE_NUMBER.test(line) || (seen.get(headerKey(line)) ?? 0) >= often;
  for (const lines of texts) {
    // A page number can sit above or below the header, so up to two lines go at each end.
    for (let n = 0; n < 2 && lines.length && (!lines[0] || isExtra(lines[0])); n++) lines.shift();
    for (let n = 0; n < 2 && lines.length && (!lines[lines.length - 1] || isExtra(lines[lines.length - 1])); n++) lines.pop();
  }

  const all = texts.flat();
  const written = all.filter(Boolean);
  if (!written.length) return [];
  const lengths = written.map((l) => l.length).sort((a, b) => a - b);
  /** About how long a full line is. */
  const full = lengths[Math.floor((lengths.length - 1) * 0.8)];
  // Some PDFs have an empty line after every line; those say nothing about paragraphs.
  const blanksCount = all.length - written.length < written.length * 0.6;

  const out: string[] = [];
  let para = '';
  let last = '';
  const end = () => {
    if (para) out.push(para);
    para = '';
  };
  for (const line of all) {
    if (!line) {
      if (blanksCount) end();
      continue;
    }
    if (para && endsBefore(last, line, full)) end();
    para = para ? join(para, line) : line;
    last = line;
  }
  end();
  return out.map((p) => p.replace(/[\u00ad\ufffe]/g, '').trim()).filter(Boolean);
}

/** Whether a paragraph ends between two lines. */
function endsBefore(line: string, next: string, full: number) {
  const end = tail(line);
  if (SPLIT_WORD.test(end)) return false;
  const heading = (l: string) => HEADING.test(l) && l.length < full * 0.6;
  if (heading(line) || (heading(next) && FINISHED.test(end))) return true;
  if (FINISHED.test(end)) return line.length < full * 0.85 || line.length > 200 || OPENS_SPEECH.test(next);
  // A short line that isn't a sentence is a heading, unless the next line plainly carries it on.
  return line.length < full * 0.5 && !/^\p{Ll}/u.test(next);
}

function join(para: string, line: string) {
  const end = tail(para);
  if (SPLIT_WORD.test(end)) return para.slice(0, -1) + line;
  if (end.endsWith('-') && /\p{L}-$/u.test(end)) return (/^\p{Ll}/u.test(line) ? para.slice(0, -1) : para) + line;
  return CJK_END.test(end) && CJK_START.test(line) ? para + line : `${para} ${line}`;
}

/** The paragraphs of a text file: split by empty lines, or one per line when it has none. */
export function textFileParagraphs(text: string): string[] {
  const lines = splitLines(text.replace(/^\ufeff/, ''));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  if (!lines.includes('')) return lines;
  const out: string[] = [];
  let para = '';
  for (const line of [...lines, '']) {
    if (line) para = para ? join(para, line) : line;
    else if (para) {
      out.push(para);
      para = '';
    }
  }
  return out;
}
