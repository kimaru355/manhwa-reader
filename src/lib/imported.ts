import type { ReadAs } from './importPlan';
import type { Category, Series } from './types';

/**
 * Titles made from files the reader already had. How one is read (as text or as pages) is part of its id, so it is
 * known wherever the title is kept: favorites, history, or a download folder found again after a reinstall.
 */
const PREFIX = 'imported:';
const TEXT_ID = 't-';
const PAGES_ID = 'p-';

export const isImported = (s: Pick<Series, 'source'>) => s.source === 'imported';
export const isImportedKey = (seriesKey: string) => seriesKey.startsWith(PREFIX);
export const importedAsText = (s: Pick<Series, 'source' | 'id'>) => isImported(s) && s.id.startsWith(TEXT_ID);

/** A new title. Every import gets its own id, so importing the same files twice gives two titles. */
export function importedSeries(title: string, category: Category, as: ReadAs): Series {
  const id = `${as === 'text' ? TEXT_ID : PAGES_ID}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return { key: `${PREFIX}${id}`, source: 'imported', id, title, category };
}
