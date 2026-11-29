import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { getSource } from './sources';
import type { Series } from './types';
import { eachLimit, STALE_MS, trimIds, type Track } from './updates';
import { friendly } from './errors';

// Kept on this phone only: which chapters were opened, and what the last update check found for each followed
// title. Loaded once at start; written a moment after each change.

const READ_KEY = 'readChapters1';
const TRACK_KEY = 'updateTracks1';
const MAX_READ_PER_TITLE = 5000;

type State = {
  ready: boolean;
  read: Record<string, string[]>;
  tracks: Record<string, Track>;
  /** While a check runs: how far along it is. */
  checking: { done: number; total: number } | null;
};

let state: State = { ready: false, read: {}, tracks: {}, checking: null };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const timers: Record<string, ReturnType<typeof setTimeout>> = {};
const persist = (key: string, value: unknown) => {
  clearTimeout(timers[key]);
  timers[key] = setTimeout(() => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {}), 500);
};

const loading = (async () => {
  try {
    const [r, t] = await Promise.all([AsyncStorage.getItem(READ_KEY), AsyncStorage.getItem(TRACK_KEY)]);
    const read = r ? JSON.parse(r) : {};
    const tracks = t ? JSON.parse(t) : {};
    set({
      ready: true,
      read: read && typeof read === 'object' ? read : {},
      tracks: tracks && typeof tracks === 'object' ? tracks : {},
    });
  } catch {
    set({ ready: true });
  }
})();

/** Records that a chapter was opened. */
export async function markRead(seriesKey: string, chapterId: string) {
  await loading;
  const had = state.read[seriesKey] ?? [];
  if (had.includes(chapterId)) return;
  const next = [...had, chapterId].slice(-MAX_READ_PER_TITLE);
  set({ read: { ...state.read, [seriesKey]: next } });
  persist(READ_KEY, state.read);
}

/** Marks every given chapter as read (e.g. "mark caught up"). */
export async function markAllRead(seriesKey: string, chapterIds: string[]) {
  await loading;
  const next = [...new Set([...(state.read[seriesKey] ?? []), ...chapterIds])].slice(-MAX_READ_PER_TITLE);
  set({ read: { ...state.read, [seriesKey]: next } });
  persist(READ_KEY, state.read);
}

/** Takes chapters off the read list again. */
export async function markUnread(seriesKey: string, chapterIds: string[]) {
  await loading;
  const drop = new Set(chapterIds);
  set({ read: { ...state.read, [seriesKey]: (state.read[seriesKey] ?? []).filter((id) => !drop.has(id)) } });
  persist(READ_KEY, state.read);
}

const setTrack = (key: string, t: Track | null) => {
  const tracks = { ...state.tracks };
  if (t) tracks[key] = t;
  else delete tracks[key];
  set({ tracks });
  persist(TRACK_KEY, tracks);
};

/** Starts following a title: what's newest now is the starting point, so only later chapters count as new. */
export async function startTracking(seriesKey: string, chapterIds: string[], latestName?: string) {
  await loading;
  const cur = state.tracks[seriesKey];
  if (!chapterIds.length) {
    if (!cur) setTrack(seriesKey, {});
    return;
  }
  setTrack(seriesKey, {
    ...cur,
    baseline: cur?.baseline ?? chapterIds[chapterIds.length - 1],
    ids: trimIds(chapterIds),
    latestName,
    checkedAt: Date.now(),
    error: undefined,
  });
}

export const stopTracking = (seriesKey: string) => setTrack(seriesKey, null);

/** Saves a freshly loaded chapter list of a followed title (the title page loads it anyway). */
export function noteChapters(seriesKey: string, chapterIds: string[], latestName?: string) {
  const cur = state.tracks[seriesKey];
  if (!cur || !chapterIds.length) return;
  setTrack(seriesKey, {
    ...cur,
    baseline: cur.baseline ?? chapterIds[chapterIds.length - 1],
    ids: trimIds(chapterIds),
    latestName,
    checkedAt: Date.now(),
    error: undefined,
  });
}

/**
 * Fetches the chapter lists of followed titles, three at a time. Without `force`, titles checked in the last
 * STALE_MS are skipped. Failures are kept per title (shown in the list) and don't stop the rest.
 */
export async function checkUpdates(titles: Series[], force = false) {
  await loading;
  if (state.checking) return;
  const due = titles.filter((s) => force || !state.tracks[s.key]?.checkedAt || Date.now() - state.tracks[s.key]!.checkedAt! > STALE_MS);
  if (!due.length) return;
  let done = 0;
  set({ checking: { done, total: due.length } });
  await eachLimit(due, 3, async (s) => {
    const source = getSource(s.source);
    try {
      if (!source) throw new Error('This source is not available in the app.');
      const list = await source.chapters(s);
      const cur = state.tracks[s.key] ?? {};
      const ids = list.map((c) => c.id);
      setTrack(s.key, {
        ...cur,
        baseline: cur.baseline ?? ids[ids.length - 1],
        ids: trimIds(ids),
        latestName: list[list.length - 1]?.name,
        checkedAt: Date.now(),
        error: undefined,
      });
    } catch (e) {
      setTrack(s.key, { ...(state.tracks[s.key] ?? {}), checkedAt: Date.now(), error: friendly(e) });
    }
    set({ checking: { done: ++done, total: due.length } });
  });
  set({ checking: null });
}

export const useUpdatesState = () => useSyncExternalStore(subscribe, () => state);

const NONE: ReadonlySet<string> = new Set();
const readSets = new Map<string[], ReadonlySet<string>>();
/** The chapters of a title that were opened, as a set (the same set object until it changes). */
export function readSetOf(s: State, seriesKey: string): ReadonlySet<string> {
  const list = s.read[seriesKey];
  if (!list) return NONE;
  let hit = readSets.get(list);
  if (!hit) {
    hit = new Set(list);
    readSets.set(list, hit);
    if (readSets.size > 200) readSets.delete(readSets.keys().next().value!);
  }
  return hit;
}
