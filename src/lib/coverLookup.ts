import AsyncStorage from '@react-native-async-storage/async-storage';

import { coverInPage, coverPages } from './covers';
import { getText } from './sources/http';
import type { Series } from './types';

const KEY = 'coverLookup1';
const MAX_KEPT = 1000;
/** Kept low: these are whole web pages, asked for while scrolling a list of titles. */
const AT_ONCE = 2;

type Titled = Pick<Series, 'source' | 'id' | 'cover'>;

/** Covers found so far by novel id (the sites and NovelBin use the same ids). Kept between starts. */
const found = new Map<string, string>();
/** Lookups going on or finished since the app started, so a title without a cover is looked up once. */
const asked = new Map<string, Promise<string | undefined>>();

const loaded = AsyncStorage.getItem(KEY)
  .then((raw) => {
    const saved = raw ? (JSON.parse(raw) as unknown) : null;
    if (!saved || typeof saved !== 'object') return;
    for (const [id, url] of Object.entries(saved)) if (typeof url === 'string') found.set(id, url);
  })
  .catch(() => {});

function keep(id: string, url: string) {
  found.set(id, url);
  if (found.size > MAX_KEPT) found.delete(found.keys().next().value!);
  AsyncStorage.setItem(KEY, JSON.stringify(Object.fromEntries(found))).catch(() => {});
}

let running = 0;
const waiting: (() => void)[] = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else running++;
  try {
    return await work();
  } finally {
    // The place goes straight to the next in line, if there is one.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

/** A cover found earlier for a title whose own is gone. */
export const knownCover = (s: Titled) => (coverPages(s).length ? found.get(s.id) : undefined);

/** Looks for the cover of a title whose own is gone. Never throws. */
export function findCover(s: Titled): Promise<string | undefined> {
  const pages = coverPages(s);
  if (!pages.length) return Promise.resolve(undefined);
  const before = asked.get(s.id);
  if (before) return before;
  const lookup = inTurn(async () => {
    await loaded;
    const known = found.get(s.id);
    if (known) return known;
    for (const page of pages) {
      const url = await getText(page).then(coverInPage, () => undefined);
      if (!url) continue;
      keep(s.id, url);
      return url;
    }
    return undefined;
  });
  asked.set(s.id, lookup);
  return lookup;
}
