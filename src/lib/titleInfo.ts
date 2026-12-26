import AsyncStorage from '@react-native-async-storage/async-storage';

import * as api from './api';
import type { TitleMark } from './marks';
import type { Category, Series, Tier } from './types';

/** What the website's database knows about a title: the author's pick and every bookmark readers see. */
export type TitleInfo = {
  recommendation: { tier: Tier; category: Category; note: string | null } | null;
  bookmarks: TitleMark[];
};

const FRESH_MS = 5 * 60_000;
/** Titles kept on the phone so their bookmarks also show offline (AsyncStorage is small, so only the latest). */
const KEEP = 60;
const INDEX = 'titleInfoIndex1';
const storageKey = (key: string) => `titleInfo1:${key}`;

const memory = new Map<string, { at: number; info: TitleInfo }>();
const loading = new Map<string, Promise<TitleInfo | null>>();

/** Writes one after the other, so two titles opened together don't overwrite each other's place in the index. */
let saving: Promise<void> = Promise.resolve();
function save(key: string, info: TitleInfo) {
  saving = saving
    .then(async () => {
      const raw = await AsyncStorage.getItem(INDEX);
      const list = raw ? (JSON.parse(raw) as string[]) : [];
      const next = [key, ...list.filter((k) => k !== key)];
      await AsyncStorage.setItem(storageKey(key), JSON.stringify(info));
      await AsyncStorage.setItem(INDEX, JSON.stringify(next.slice(0, KEEP)));
      const old = next.slice(KEEP);
      if (old.length) await AsyncStorage.multiRemove(old.map(storageKey));
    })
    .catch(() => {});
}

async function saved(key: string): Promise<TitleInfo | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(key));
    return raw ? (JSON.parse(raw) as TitleInfo) : null;
  } catch {
    return null;
  }
}

/** A title's pick and bookmarks. Offline it gives the copy saved last time, or null if there is none. */
export function fetchTitleInfo(series: Series): Promise<TitleInfo | null> {
  if (series.source === 'external' || series.source === 'imported') return Promise.resolve(null);
  const { key } = series;
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.info);
  const running = loading.get(key);
  if (running) return running;
  const p = (async () => {
    try {
      const res = await api.publicGet<TitleInfo>(
        `/titles?source=${encodeURIComponent(series.source)}&seriesId=${encodeURIComponent(series.id)}`,
      );
      const info: TitleInfo = { recommendation: res.recommendation, bookmarks: res.bookmarks };
      memory.set(key, { at: Date.now(), info });
      save(key, info);
      return info;
    } catch {
      return hit?.info ?? (await saved(key));
    }
  })().finally(() => loading.delete(key));
  loading.set(key, p);
  return p;
}
