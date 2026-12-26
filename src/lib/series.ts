import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking } from 'react-native';

import { useDownloads } from './downloads';
import { friendly, toastError } from './errors';
import { isImported } from './imported';
import { authorBookmarkId } from './reactions';
import type { TitleMark } from './marks';
import { useRecs } from './recs';
import { getSource, isTextTitle } from './sources';
import { fetchTitleInfo, type TitleInfo } from './titleInfo';
import type { AuthorBookmark, Chapter, Series, Tier } from './types';
import { naturalCompare } from './util';

/** Only plain web links are opened; links can come from other readers, so app schemes (intent:, market:…) are refused. */
export function isWebLink(url: string | undefined): url is string {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function openSeries(series: Series) {
  if (series.source === 'external') {
    if (isWebLink(series.url)) Linking.openURL(series.url).catch(() => {});
    return;
  }
  router.push({ pathname: '/series', params: { ref: JSON.stringify(series) } });
}

export function openReader(series: Series, chapterId: string, page = 1) {
  const pathname = isTextTitle(series) ? '/novel' : '/reader';
  router.push({ pathname, params: { ref: JSON.stringify(series), ch: chapterId, page: String(page) } });
}

export function parseRef(raw: string | undefined): Series | null {
  try {
    const s = raw ? (JSON.parse(raw) as Series) : null;
    return s && s.key && s.source && s.id && s.title ? s : null;
  } catch {
    return null;
  }
}

const cache = new Map<string, Chapter[]>();

/**
 * Chapters of a title, oldest first. Fetched from its source; when offline, falls back to what has
 * been downloaded. An imported title has only what is on the phone.
 */
export function useChapters(series: Series | null) {
  const { getDownloaded } = useDownloads();
  const key = series?.key;
  const [online, setOnline] = useState<Chapter[] | null>(() => (key ? (cache.get(key) ?? null) : null));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const source = series ? getSource(series.source) : undefined;
    if (!series || !source) return;
    let alive = true;
    const hit = cache.get(series.key);
    if (hit && attempt === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOnline(hit);
      return;
    }
    setLoading(true);
    setError(null);
    source
      .chapters(series)
      .then((list) => {
        cache.set(series.key, list);
        if (alive) setOnline(list);
      })
      .catch((e) => {
        if (!alive) return;
        setError(friendly(e));
        toastError(e);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // `series` is identified by its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const saved = key ? getDownloaded(key)?.chapters : undefined;
  const imported = !!series && isImported(series);
  const chapters: Chapter[] =
    online ??
    // Imported chapters are kept in reading order ("Prologue" first), which their names don't always give.
    (imported ? (saved ?? []) : [...(saved ?? [])].sort((a, b) => naturalCompare(a.name, b.name)))
      .map(({ id, name, url }) => ({ id, name, url }));

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { chapters, loading, error, reload, offline: !online && !imported };
}

/** Bookmarks written in a recommendations file, in the shape the API uses. */
const fileMarks = (series: Series, list: AuthorBookmark[]): TitleMark[] =>
  list.map((b, i) => ({
    id: `file-${i}`,
    kind: 'author',
    chapterId: b.chapterId,
    chapterName: b.chapterName ?? null,
    chapterStart: null,
    chapterEnd: null,
    page: b.page ?? 1,
    note: b.note ?? null,
    vote: { type: 'author_bookmark', id: authorBookmarkId(series.source, series.id, b.chapterId, b.page) },
  }));

/**
 * The bookmarks everyone sees on a title: what the API answered, with the author's replaced by the file's when the
 * reader set their own recommendations link. Without an answer, the file's (an old saved list still has them).
 */
export function sharedMarks(series: Series, info: TitleInfo | null, file: AuthorBookmark[] | undefined, custom: boolean): TitleMark[] {
  if (!info) return fileMarks(series, file ?? []);
  return custom ? [...fileMarks(series, file ?? []), ...info.bookmarks.filter((b) => b.kind !== 'author')] : info.bookmarks;
}

export type TitlePick = { tier: Tier; note?: string };

/** The author's pick of a title and its shared bookmarks, loaded when it is opened. */
export function useTitleInfo(series: Series | null): { pick: TitlePick | undefined; marks: TitleMark[] } {
  const { find, custom } = useRecs();
  const [loaded, setLoaded] = useState<{ key: string; info: TitleInfo | null } | null>(null);
  const key = series?.key;
  useEffect(() => {
    if (!series) return;
    let alive = true;
    fetchTitleInfo(series).then((info) => alive && setLoaded({ key: series.key, info }));
    return () => {
      alive = false;
    };
    // `series` is identified by its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const info = loaded && loaded.key === key ? loaded.info : null;
  const rec = key ? find(key) : undefined;
  const marks = useMemo(() => (series ? sharedMarks(series, info, rec?.bookmarks, custom) : []), [series, info, rec, custom]);
  const own = info && !custom ? info.recommendation : undefined;
  // Undefined: not known yet (or the reader's own list), so the list decides. Null: not recommended (any more).
  const pick = own === undefined ? rec : own ? { tier: own.tier, note: own.note ?? undefined } : undefined;
  return { pick, marks };
}
