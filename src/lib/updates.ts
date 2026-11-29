/**
 * New-chapter updates. A title is followed for updates when it is in the "Updates" category of the favorites or
 * the wishlist (so following syncs like any category). What is known about each followed title (its chapter ids
 * from the last check, and where the reader was when they started following) and which chapters were read stay
 * on the device.
 *
 * Plain data and pure functions only, so the app and the website share the same rules and they can be tested.
 */
import type { CategoryState, Shelf } from './listCategories';

export const UPDATES_NAME = 'Updates';
/** On visiting Favorites or the Wishlist, titles not checked for this long are checked again. */
export const STALE_MS = 30 * 60 * 1000;
/** At most this many chapter ids are kept per title (the newest ones). */
export const MAX_IDS = 3000;

export type Track = {
  /** Newest chapter when the title started being followed: only chapters after it (or after the furthest read) are new. */
  baseline?: string;
  /** Chapter ids from the last check, oldest first. */
  ids?: string[];
  latestName?: string;
  checkedAt?: number;
  /** Why the last check failed, if it did. */
  error?: string;
};

/** The id of the Updates category of a shelf, or null when it has none. */
export function updatesCategoryId(s: CategoryState, shelf: Shelf): string | null {
  return s[shelf].list.find((c) => c.name.toLocaleLowerCase() === UPDATES_NAME.toLocaleLowerCase())?.id ?? null;
}

/** The shelves whose Updates category holds this title. */
export function followedIn(s: CategoryState, key: string): Shelf[] {
  return (['favorites', 'wishlist'] as const).filter((shelf) => {
    const id = updatesCategoryId(s, shelf);
    return !!id && (s[shelf].items[key] ?? []).includes(id);
  });
}

export const isFollowed = (s: CategoryState, key: string) => followedIn(s, key).length > 0;

/**
 * How many chapters came out after both the furthest chapter read and the chapter that was newest when the
 * title was followed. 0 means caught up.
 */
export function newChapterCount(ids: string[] | undefined, read: ReadonlySet<string>, track: Track | undefined, progressId?: string): number {
  if (!ids?.length) return 0;
  let mark = -1;
  for (let i = ids.length - 1; i >= 0; i--) {
    if (read.has(ids[i]) || ids[i] === progressId) {
      mark = i;
      break;
    }
  }
  const base = track?.baseline ? ids.lastIndexOf(track.baseline) : -1;
  mark = Math.max(mark, base);
  // Nothing to compare with (never read, and the starting chapter is gone): don't call the whole title new.
  if (mark < 0) return 0;
  return ids.length - 1 - mark;
}

/** Keeps the newest MAX_IDS ids. */
export const trimIds = (ids: string[]) => (ids.length > MAX_IDS ? ids.slice(ids.length - MAX_IDS) : ids);

/** Runs `fn` over `items`, `limit` at a time. */
export async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
