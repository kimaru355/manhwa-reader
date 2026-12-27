import { FriendlyError } from '../errors';
import type { Series } from '../types';
import { getText } from './http';
import { READNOVELFULL, rnfChapter, rnfChapters, rnfHasNext, rnfNovelId, rnfNovels, rnfPath, type Listed } from './novelParse';
import type { Source } from './types';

const toSeries = (n: Listed): Series => ({
  key: `readnovelfull:${n.id}`,
  source: 'readnovelfull',
  id: n.id,
  title: n.title,
  cover: n.cover,
  category: 'novel',
});

/** ReadNovelFull: a large library of translated web novels, much like NovelBin's, on its own servers. */
export const readnovelfull: Source = {
  id: 'readnovelfull',
  name: 'ReadNovelFull',
  imageHeaders: {},
  kind: 'text',

  async browse({ page, query }) {
    const q = query?.trim();
    const url = q
      ? `${READNOVELFULL}/novel-list/search?keyword=${encodeURIComponent(q)}&page=${page + 1}`
      : `${READNOVELFULL}/novel-list/most-popular-novel?page=${page + 1}`;
    const html = await getText(url);
    return { items: rnfNovels(html).map(toSeries), hasMore: rnfHasNext(html) };
  },

  async chapters(series) {
    const novelId = rnfNovelId(await getText(`${READNOVELFULL}/${encodeURIComponent(series.id)}.html`));
    if (!novelId) throw new FriendlyError('Chapter list not found.');
    return rnfChapters(await getText(`${READNOVELFULL}/ajax/chapter-archive?novelId=${novelId}`));
  },

  async pages() {
    return [];
  },

  async text(_series, chapter) {
    const paras = rnfChapter(await getText(`${READNOVELFULL}/${rnfPath(chapter.id)}.html`));
    if (!paras.length) throw new FriendlyError('Chapter text not found.');
    return paras;
  },
};
