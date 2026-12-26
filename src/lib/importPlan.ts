import { cleanTitle, naturalCompare, stripPdf } from './util.ts';

/**
 * How an imported PDF or folder is turned into chapters. Plain data and pure functions, so the rules can be
 * tested without a phone.
 */

/** How an imported title is read: as text in the novel reader, or as pages in the page reader. */
export type ReadAs = 'text' | 'pages';

// ---- PDFs ----

/** Pages per chapter for a PDF that doesn't list its chapters. */
export const PART_PAGES = 100;

/** One line of a PDF's chapter list, in the order the PDF has them. `page` is 0-based, or -1 when it leads nowhere. */
export type OutlineItem = { title: string; page: number; level: number };

/** A chapter as a range of pages. `from` is 0-based. */
export type PdfPart = { name: string; from: number; count: number };

const CHAPTER = /\b(chapter|chap|ch|episode|ep)\b\.?\s*\d|第.{1,6}[章話话回]|\d+\s*[장화]/i;
const MAX_NAME = 120;

/** The entries that split the book at one level: those at that level, and higher ones with nothing inside them. */
function atLevel(items: OutlineItem[], level: number) {
  return items.filter((o, i) => {
    const hasInside = i + 1 < items.length && items[i + 1].level > o.level;
    return o.level === level || (o.level < level && !hasInside);
  });
}

function listedParts(pages: number, outline: OutlineItem[]): PdfPart[] | null {
  const levels = [...new Set(outline.map((o) => o.level))].sort((a, b) => a - b);
  // Chapters can sit inside volumes, so the level that names the most chapters goes first; then the outermost.
  const named = levels
    .map((level) => ({ level, n: outline.filter((o) => o.level === level && CHAPTER.test(o.title)).length }))
    .filter((l) => l.n > 0)
    .sort((a, b) => b.n - a.n || a.level - b.level)
    .map((l) => l.level);
  for (const level of new Set([...named, ...levels])) {
    const starts = new Map<number, string[]>();
    for (const o of atLevel(outline, level)) {
      if (!Number.isInteger(o.page) || o.page < 0 || o.page >= pages) continue;
      // Two chapters that start on the same page can't be told apart by page, so they stay together.
      starts.set(o.page, [...(starts.get(o.page) ?? []), o.title.replace(/\s+/g, ' ').trim()]);
    }
    if (starts.size < 2) continue;
    const froms = [...starts.keys()].sort((a, b) => a - b);
    const parts = froms.map((from, i) => ({
      name: starts.get(from)!.filter(Boolean).join(' · ').slice(0, MAX_NAME) || `Chapter ${i + 1}`,
      from,
      count: (froms[i + 1] ?? pages) - from,
    }));
    return froms[0] > 0 ? [{ name: 'Opening pages', from: 0, count: froms[0] }, ...parts] : parts;
  }
  return null;
}

/** Splits a PDF by the chapters it lists, or every PART_PAGES pages when it lists none. */
export function splitPdf(pages: number, outline: OutlineItem[]): { parts: PdfPart[]; listed: boolean } {
  const listed = listedParts(pages, outline);
  if (listed) return { parts: listed, listed: true };
  const n = Math.ceil(pages / PART_PAGES);
  const parts = Array.from({ length: n }, (_, i) => {
    const from = i * PART_PAGES;
    const count = Math.min(PART_PAGES, pages - from);
    return { name: n === 1 ? 'Chapter 1' : `Chapter ${i + 1} · pages ${from + 1}–${from + count}`, from, count };
  });
  return { parts, listed: false };
}

// ---- Folders ----

export type Entry = { uri: string; name: string; dir: boolean; size: number; children?: Entry[] };

export type FolderChapter = {
  name: string;
  kind: 'images' | 'pdf' | 'text';
  /** Its pages in order, or its one file. */
  files: Entry[];
};

export type FolderPlan = {
  chapters: FolderChapter[];
  cover?: Entry;
  /** Files that are not part of any chapter; they stay where they are. */
  skipped: Entry[];
};

const IMAGE = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
const TEXT = /\.txt$/i;
const PDF = /\.pdf$/i;
const COVER = /^(cover|folder|poster|thumbnail)\./i;
/** Files a phone or computer puts in folders by itself. */
const SYSTEM = /^\.|^(thumbs\.db|desktop\.ini)$/i;

const byName = (a: Entry, b: Entry) => naturalCompare(a.name, b.name);

/** Finds the chapters in a folder: subfolders of images, PDFs and text files, at any depth, in natural order. */
export function planFolder(root: Entry[]): FolderPlan {
  const found: { path: string[]; kind: FolderChapter['kind']; files: Entry[] }[] = [];
  const skipped: Entry[] = [];
  let loose: Entry[] = [];

  const visit = (entries: Entry[], path: string[]) => {
    const usable = entries.filter((e) => !SYSTEM.test(e.name)).sort(byName);
    const images = usable.filter((e) => !e.dir && e.size !== 0 && IMAGE.test(e.name));
    if (images.length && path.length) found.push({ path, kind: 'images', files: images });
    else loose = loose.concat(images);
    for (const e of usable) {
      if (e.dir) visit(e.children ?? [], [...path, e.name]);
      else if (e.size !== 0 && PDF.test(e.name)) found.push({ path: [...path, stripPdf(e.name)], kind: 'pdf', files: [e] });
      else if (e.size !== 0 && TEXT.test(e.name)) found.push({ path: [...path, e.name.replace(TEXT, '')], kind: 'text', files: [e] });
      else if (!images.includes(e)) skipped.push(e);
    }
  };
  visit(root, []);

  // Images right in the folder are its only chapter, unless there are others: then one of them is the cover.
  if (!found.length && loose.length) {
    return { chapters: [{ name: 'Chapter 1', kind: 'images', files: loose }], skipped };
  }
  const cover = loose.find((e) => COVER.test(e.name)) ?? loose[0];
  skipped.push(...loose.filter((e) => e !== cover));

  // "Book/Chapter 1", "Book/Chapter 2": the part they all share says nothing.
  let shared = 0;
  while (found.length && found.every((f) => f.path.length > shared + 1 && f.path[shared] === found[0].path[shared])) shared++;
  const chapters = found.map(({ path, kind, files }) => ({ name: path.slice(shared).join(' · ').slice(0, MAX_NAME), kind, files }));
  return { chapters, ...(cover ? { cover } : {}), skipped };
}

/** The chapters that can be read that way: images only as pages, text files only as text, PDFs either way. */
export const chaptersFor = (chapters: FolderChapter[], as: ReadAs) =>
  chapters.filter((c) => c.kind === 'pdf' || c.kind === (as === 'text' ? 'text' : 'images'));

export const canRead = (chapters: FolderChapter[], as: ReadAs) => chaptersFor(chapters, as).length > 0;

// ---- Names and places ----

export const titleFromName = (name: string) => {
  const s = stripPdf(name).replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? cleanTitle(s) : 'Untitled';
};

/** Where a picked folder is, e.g. "primary:Books/One". */
function placeOf(uri: string) {
  let s = uri;
  try {
    s = decodeURIComponent(uri);
  } catch {}
  return s.slice(s.includes('/document/') ? s.lastIndexOf('/document/') + 10 : s.indexOf('/tree/') + 6).replace(/\/+$/, '');
}

const holds = (outer: string, inner: string) => inner === outer || inner.startsWith(outer.endsWith(':') ? outer : `${outer}/`);

/** Whether one folder is the other, or is somewhere inside it. */
export function foldersOverlap(a: string, b: string) {
  const [x, y] = [placeOf(a), placeOf(b)];
  return holds(x, y) || holds(y, x);
}
