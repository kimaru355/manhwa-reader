import { decodeHtml } from './sources/html.ts';

/**
 * NovelBin's image host (images.novelbin.me / images.novelbin.com) no longer exists, and novelfire.net, which had
 * the same covers, stopped answering in December 2026. NovelBuddy keeps covers under the same names (the novel's id)
 * for a little over half of the titles; most others are found on pages that use the same ids (coverLookup.ts).
 * A cover from anywhere else (for example set in the recommendations file) is kept.
 * Pure, so it is covered by the node tests.
 */
const DEAD_HOST = /^https?:\/\/(images\.novelbin\.[a-z]+|novelfire\.net)\//i;

type Titled = { source: string; id: string; cover?: string };

const coverGone = (s: Titled) => (s.source === 'novelbin' || s.source === 'novelfire') && (!s.cover || DEAD_HOST.test(s.cover));

export const novelbuddyCover = (id: string) => `https://rs.novelbuddy.me/covers/${encodeURIComponent(id)}.png`;

export const coverFor = (s: Titled): string | undefined => (coverGone(s) ? novelbuddyCover(s.id) : s.cover);

/** Pages that name a title's cover, to try in order when NovelBuddy doesn't have it. */
export const coverPages = (s: Titled): string[] =>
  coverGone(s) ? [`https://novgo.net/${encodeURIComponent(s.id)}.html`, `https://novelbuddy.me/${encodeURIComponent(s.id)}`] : [];

/** The cover a page gives for sharing. */
export function coverInPage(html: string): string | undefined {
  const url = html.match(/<meta[^>]*property="og:image"[^>]*content="(https?:\/\/[^"]+)"/)?.[1];
  return url && decodeHtml(url);
}

/**
 * Which titles' covers may be fetched now: each one at a time, and one that failed not again for a while. A cover
 * that can't be had must not be tried again after every single chapter.
 */
export class CoverTries {
  private busy = new Set<string>();
  private failed = new Map<string, number>();
  private waitMs: number;
  private now: () => number;

  constructor(waitMs: number, now: () => number = Date.now) {
    this.waitMs = waitMs;
    this.now = now;
  }

  /** Whether to fetch this title's cover now. If so, `end` must be called afterwards. */
  begin(key: string) {
    const at = this.failed.get(key);
    if (this.busy.has(key) || (at !== undefined && this.now() - at < this.waitMs)) return false;
    this.busy.add(key);
    return true;
  }

  end(key: string, ok: boolean) {
    this.busy.delete(key);
    if (ok) this.failed.delete(key);
    else this.failed.set(key, this.now());
  }
}
