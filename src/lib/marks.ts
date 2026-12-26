/**
 * Chapter bookmarks a title shows to everyone, and where they go in its chapter list. Pure (no database, no React),
 * so the node tests can run it. The website has the same rules in its lib/web/marks.ts.
 */

/** author: the admin's own. guide: imported, known only by chapter number. community: suggested by readers, approved. */
export type MarkKind = 'author' | 'guide' | 'community';

export type TitleMark = {
  id: string;
  kind: MarkKind;
  /** The source's chapter id. Null when only the chapter number is known (guide bookmarks). */
  chapterId: string | null;
  chapterName: string | null;
  /** First and last chapter number it covers. Null when it has a chapter id. */
  chapterStart: number | null;
  chapterEnd: number | null;
  page: number;
  note: string | null;
  /** What a like or dislike of it is for. */
  vote: { type: 'author_bookmark' | 'community_bookmark'; id: string };
};

type Ch = { id: string; name: string };
type Spot = Pick<TitleMark, 'chapterId' | 'chapterStart' | 'chapterEnd'>;

export const MARK_LABEL: Record<MarkKind, string> = { author: 'Author', guide: 'Guide', community: 'Community' };

/** A bookmark that has been given a chapter of the list. */
export type Placed<M> = Omit<M, 'chapterId'> & { chapterId: string };

/** The number in a chapter's name ("Chapter 12.5" -> 12.5), or null if it has none. */
export function chapterNumber(name: string): number | null {
  const named = [...name.matchAll(/\b(?:chapter|chap|ch|episode|ep)[.\s#-]*(\d+(?:\.\d+)?)/gi)].pop()?.[1];
  const n = named ?? name.match(/\d+(?:\.\d+)?/)?.[0];
  return n === undefined ? null : Number(n);
}

/** The chapters a bookmark covers, lowest number first. Parts of a split chapter (12.1, 12.2) belong to 12. */
function covered<C extends Ch>(numbered: { c: C; n: number }[], m: Spot): C[] {
  if (m.chapterStart === null) return [];
  const end = (m.chapterEnd ?? m.chapterStart) + 1;
  return numbered.filter((x) => x.n >= m.chapterStart! && x.n < end).map((x) => x.c);
}

const number = <C extends Ch>(chapters: C[]) =>
  chapters
    .map((c) => ({ c, n: chapterNumber(c.name) }))
    .filter((x): x is { c: C; n: number } => x.n !== null)
    .sort((a, b) => a.n - b.n);

/**
 * Gives every bookmark a chapter of this list: its own, or the first one in its chapter range. Bookmarks whose
 * chapters the source doesn't have are left out.
 */
export function placeMarks<M extends Spot>(chapters: Ch[], marks: M[]): Placed<M>[] {
  const numbered = number(chapters);
  const out: Placed<M>[] = [];
  for (const m of marks) {
    const chapterId = m.chapterId ?? covered(numbered, m)[0]?.id;
    if (chapterId) out.push({ ...m, chapterId });
  }
  return out;
}

/** Ids of every chapter with a bookmark, including all the chapters of a range. */
export function markedChapters(chapters: Ch[], marks: Spot[]): Set<string> {
  const numbered = number(chapters);
  return new Set(marks.flatMap((m) => (m.chapterId !== null ? [m.chapterId] : covered(numbered, m).map((c) => c.id))));
}

/** "Ch. 2–9" for a bookmark that covers several chapters, otherwise null. */
export const rangeLabel = (m: Spot): string | null =>
  m.chapterStart !== null && m.chapterEnd !== null && m.chapterEnd > m.chapterStart ? `Ch. ${m.chapterStart}–${m.chapterEnd}` : null;
