import { coverFor } from '../covers';
import { importedAsText } from '../imported';
import type { Category, Series, SourceId } from '../types';
import { hentai20 } from './hentai20';
import { mangadex } from './mangadex';
import { mangakatana } from './mangakatana';
import { mangapill } from './mangapill';
import { mangaread } from './mangaread';
import { novelbin } from './novelbin';
import { novelfire } from './novelfire';
import { readnovelfull } from './readnovelfull';
import { standardebooks } from './standardebooks';
import type { Source } from './types';
import { webtoons } from './webtoons';

const ALL: Record<Exclude<SourceId, 'external' | 'imported'>, Source> = { mangadex, mangapill, mangaread, mangakatana, webtoons, hentai20, novelbin, readnovelfull, novelfire, standardebooks };

export const getSource = (id: SourceId): Source | undefined => (id === 'external' || id === 'imported' ? undefined : ALL[id]);

/** Whether a title is read as text, in the novel reader. */
export const isTextTitle = (s: Pick<Series, 'source' | 'id'>) => importedAsText(s) || getSource(s.source)?.kind === 'text';

/** Used until the recommendations file says otherwise. */
export const DEFAULT_SOURCES: Record<Category, SourceId[]> = {
  // MangaDex is no longer offered in Discover; it stays above so titles already in a library still open.
  manga: ['mangapill', 'mangaread', 'mangakatana'],
  manhwa: ['webtoons'],
  interesting: ['hentai20'],
  // Translated web and light novels, then classic English and Western novels. Novel Fire's site stopped answering, so
  // it is no longer offered; like MangaDex it stays above for titles already in a library.
  novel: ['novelbin', 'readnovelfull', 'standardebooks'],
};

export const imageHeaders = (s: Pick<Series, 'source'>): Record<string, string> =>
  getSource(s.source)?.imageHeaders ?? {};

export type { Source };

/** Where to load a title's cover from (some sources' own image hosts are gone; see covers.ts). */
export const coverOf = (s: Pick<Series, 'source' | 'id' | 'cover'>) => coverFor(s);
