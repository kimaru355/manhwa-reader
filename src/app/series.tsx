import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChapterRangeSheet, type RangeMode } from '../components/ChapterRangeSheet';
import { Cover } from '../components/Cover';
import { Comments } from '../components/Comments';
import { RecommendSheet } from '../components/RecommendSheet';
import { Votes } from '../components/Votes';
import { authorRecId } from '../lib/reactions';
import { EmptyState } from '../components/EmptyState';
import { useAccount } from '../lib/account';
import { useDownloads } from '../lib/downloads';
import { isImported } from '../lib/imported';
import { useLibrary } from '../lib/library';
import { markedChapters, placeMarks, rangeLabel, type Placed, type TitleMark } from '../lib/marks';
import { TIER_LABEL } from '../lib/recs';
import { openReader, parseRef, useChapters, useTitleInfo } from '../lib/series';
import { getSource, isTextTitle } from '../lib/sources';
import { useTheme } from '../lib/theme';
import type { Bookmark, Chapter } from '../lib/types';
import { newChapterCount } from '../lib/updates';
import { markAllRead, noteChapters, readSetOf, useUpdatesState } from '../lib/updatesStore';
import { useFollow } from '../lib/useFollow';

/** Chapters drawn in the chapter window at first, and added each time its end comes near. */
const WINDOW_STEP = 60;

export default function SeriesDetail() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ ref: string }>();
  const series = useMemo(() => parseRef(params.ref), [params.ref]);
  const { getProgress, isFavorite, toggleFavorite, isWishlisted, toggleWishlist, getBookmarks } = useLibrary();
  const dl = useDownloads();
  const { chapters, loading, error, reload, offline } = useChapters(series);
  const [newestFirst, setNewestFirst] = useState(false);
  const [recommendOpen, setRecommendOpen] = useState(false);
  const [rangeMode, setRangeMode] = useState<RangeMode | null>(null);
  /** How many chapters the window draws, for the title and order it was counted for (anything else starts over). */
  const [drawn, setDrawn] = useState({ key: '', count: WINDOW_STEP });
  const account = useAccount();
  const { pick: rec, marks: shared } = useTitleInfo(series);
  const placed = useMemo(() => placeMarks(chapters, shared), [chapters, shared]);
  const sharedChapters = useMemo(() => markedChapters(chapters, shared), [chapters, shared]);
  const follow = useFollow();
  const updates = useUpdatesState();
  const followed = series ? follow.isFollowed(series.key) : false;

  // A followed title's chapter list is saved whenever it loads, so the Updates list stays current.
  const lastId = chapters[chapters.length - 1]?.id;
  useEffect(() => {
    if (series && followed && !offline && chapters.length) {
      noteChapters(series.key, chapters.map((c) => c.id), chapters[chapters.length - 1]?.name);
    }
    // Runs when the list (its newest chapter) or the follow changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series?.key, followed, offline, lastId, chapters.length]);

  if (!series) {
    return (
      <View style={[styles.flex, { backgroundColor: t.bg, paddingTop: insets.top }]}>
        <EmptyState icon="alert-circle-outline" title="Title not found" />
      </View>
    );
  }

  const progress = getProgress(series.key);
  const resumeIdx = progress ? chapters.findIndex((c) => c.id === progress.chapterId) : -1;
  const fav = isFavorite(series.key);
  const wished = isWishlisted(series.key);
  const marksByChapter = new Map<string, Bookmark[]>();
  for (const b of getBookmarks(series.key)) marksByChapter.set(b.chapterId, [...(marksByChapter.get(b.chapterId) ?? []), b]);
  const sharedByChapter = new Map<string, Placed<TitleMark>[]>();
  for (const b of placed) sharedByChapter.set(b.chapterId, [...(sharedByChapter.get(b.chapterId) ?? []), b]);

  const indexed = chapters.map((c, i) => ({ c, i }));
  const rows = newestFirst ? [...indexed].reverse() : indexed;
  const savedCount = dl.getDownloaded(series.key)?.chapters.length ?? 0;
  const pending = chapters.filter((c) => !dl.getChapter(series.key, c.id) && !dl.getJob(series.key, c.id));
  const waiting = dl.queue.filter((j) => j.series.key === series.key);
  const running = dl.started.includes(series.key);
  const textOnly = isTextTitle(series);
  // Made from the reader's own files: there is nothing to download, follow or share.
  const imported = isImported(series);
  const sourceName = imported ? 'Imported' : (getSource(series.source)?.name ?? series.source);

  const readSet = readSetOf(updates, series.key);
  const track = updates.tracks[series.key];
  const fresh = followed ? newChapterCount(chapters.map((c) => c.id), readSet, track, progress?.chapterId) : 0;
  const firstNew = fresh ? chapters.length - fresh : -1;

  const markCaughtUp = () =>
    Alert.alert('Mark all chapters read?', 'Use this when you have read them somewhere else. Titles you follow then show as caught up.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Mark read', onPress: () => markAllRead(series.key, chapters.map((c) => c.id)) },
    ]);

  const renderChapter = ({ item: { c, i } }: { item: (typeof rows)[number] }) => {
    const current = resumeIdx === i;
    const read = readSet.has(c.id) || (resumeIdx >= 0 && i < resumeIdx);
    const isNew = firstNew >= 0 && i >= firstNew;
    const marks = marksByChapter.get(c.id) ?? [];
    const here = sharedByChapter.get(c.id) ?? [];
    const notes = [...here.map((b) => [rangeLabel(b), b.note].filter(Boolean).join(': ')), ...marks.map((b) => b.note)]
      .filter(Boolean)
      .join(' · ');
    const saved = dl.getChapter(series.key, c.id);
    const job = dl.getJob(series.key, c.id);
    return (
      <Pressable
        style={[styles.chapter, { borderBottomColor: t.border }]}
        onPress={() => openReader(series, c.id, current ? progress!.page : 1)}
        onLongPress={saved ? () => confirmDeleteChapter(c.id, c.name) : undefined}
      >
        <View style={styles.chapterText}>
          <Text numberOfLines={1} style={[styles.chapterName, { color: read && !current ? t.sub : t.text }]}>
            {c.name}
            {isNew ? <Text style={{ color: t.accent, fontSize: 11, fontWeight: '700' }}>{'  NEW'}</Text> : null}
          </Text>
          {notes ? (
            <Text numberOfLines={1} style={[styles.chapterNote, { color: t.accent }]}>
              {notes}
            </Text>
          ) : null}
        </View>
        {here.some((b) => b.kind === 'author') ? <Ionicons name="sparkles" size={16} color={t.accent} /> : null}
        {here.some((b) => b.kind === 'guide') ? <Ionicons name="list-circle-outline" size={17} color={t.accent} /> : null}
        {here.some((b) => b.kind === 'community') ? <Ionicons name="people" size={16} color={t.accent} /> : null}
        {marks.length ? <Ionicons name="bookmark" size={16} color={t.accent} /> : null}
        {current ? (
          textOnly ? (
            <Ionicons name="bookmark" size={16} color={t.accent} />
          ) : (
            <Text style={{ color: t.accent, fontSize: 12 }}>
              p.{progress!.page}/{progress!.total || '?'}
            </Text>
          )
        ) : read ? (
          <Ionicons name="checkmark-circle" size={18} color={t.sub} />
        ) : null}
        {saved ? (
          <Ionicons name="checkmark-done-circle" size={22} color={t.accent} />
        ) : job ? (
          <Pressable
            hitSlop={10}
            onPress={() => (job.state === 'error' ? dl.retry(series.key, c.id) : dl.cancel(series.key, c.id))}
            style={styles.jobBtn}
          >
            {job.state === 'error' ? (
              <Ionicons name="refresh-circle" size={22} color={t.danger} />
            ) : job.state === 'active' ? (
              <>
                <ActivityIndicator size="small" color={t.accent} />
                <Text style={{ color: t.sub, fontSize: 11 }}>{job.total ? `${job.done}/${job.total}` : '…'}</Text>
              </>
            ) : (
              <Ionicons name="time-outline" size={22} color={t.sub} />
            )}
          </Pressable>
        ) : (
          <Pressable hitSlop={10} onPress={() => addToDownloads([c])}>
            <Ionicons name="download-outline" size={22} color={t.sub} />
          </Pressable>
        )}
      </Pressable>
    );
  };

  const startReading = () => {
    if (!chapters.length) return;
    if (progress && resumeIdx >= 0) openReader(series, progress.chapterId, progress.page);
    else openReader(series, chapters[0].id);
  };

  const addToDownloads = async (list: typeof chapters) => {
    // The first download asks where downloads are kept.
    if (!(await dl.ensureFolder())) return;
    const n = dl.enqueue(series, list);
    if (n && Platform.OS === 'android') {
      ToastAndroid.show(`${n} chapter${n === 1 ? '' : 's'} added to Downloads`, ToastAndroid.SHORT);
    }
  };

  const downloadAll = () => {
    if (!pending.length) return;
    Alert.alert(`Download all ${pending.length} chapter${pending.length === 1 ? '' : 's'}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes', onPress: () => addToDownloads(pending) },
    ]);
  };

  /** Chapters of a range that a download or a delete would change. */
  const rangeCount = (list: Chapter[]) =>
    rangeMode === 'delete'
      ? list.filter((c) => dl.getChapter(series.key, c.id) || dl.getJob(series.key, c.id)).length
      : list.filter((c) => !dl.getChapter(series.key, c.id) && !dl.getJob(series.key, c.id)).length;

  const confirmRange = (mode: RangeMode, list: Chapter[]) => {
    if (mode === 'download') {
      addToDownloads(list);
      return;
    }
    const saved = list.filter((c) => dl.getChapter(series.key, c.id)).map((c) => c.id);
    const queued = list.filter((c) => dl.getJob(series.key, c.id)).map((c) => c.id);
    const what = [
      saved.length ? `${saved.length} downloaded chapter${saved.length === 1 ? '' : 's'}` : '',
      queued.length ? `${queued.length} waiting to download` : '',
    ]
      .filter(Boolean)
      .join(' and ');
    Alert.alert(`Delete ${what}?`, `“${list[0].name}” to “${list[list.length - 1].name}”. This can’t be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          if (queued.length) dl.cancelChapters(series.key, queued);
          if (saved.length) dl.removeChapters(series.key, saved);
        },
      },
    ]);
  };

  const openRecommend = () => {
    if (account.user) setRecommendOpen(true);
    else {
      Alert.alert('Sign in to recommend', 'Recommending shares a title with others. An account is only needed for this, not for reading.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Sign in', onPress: () => router.push('/account') },
      ]);
    }
  };

  /** What deleting some chapters means. An imported title can't be downloaded again. */
  const deleteDetail = (ids: string[]) => {
    if (!imported) return 'Removes the downloaded copy from this phone.';
    const all = dl.getDownloaded(series.key)?.chapters ?? [];
    const shared = all.some((c) => c.pdf?.shared) && all.some((c) => !ids.includes(c.id));
    return `You can only get it back by importing it again.${shared ? ' The space is freed when the whole title is deleted.' : ''}`;
  };

  const confirmDeleteChapter = (id: string, name: string) =>
    Alert.alert(`Delete "${name}"?`, deleteDetail([id]), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => dl.removeChapter(series.key, id) },
    ]);

  const header = (
    <View>
      <View style={styles.hero}>
        <Cover series={series} style={styles.cover} />
        <View style={styles.heroInfo}>
          <Text style={[styles.title, { color: t.text }]}>{series.title}</Text>
          <Text style={{ color: t.sub }}>
            {sourceName}
            {chapters.length ? ` · ${chapters.length} chapters` : ''}
            {placed.length ? ` · ${placed.length} bookmark${placed.length === 1 ? '' : 's'}` : ''}
          </Text>
          {rec ? (
            <View style={[styles.tier, { backgroundColor: t.card }]}>
              <Ionicons name="sparkles" size={12} color={t.accent} />
              <Text style={{ color: t.accent, fontSize: 12, fontWeight: '600' }}>{TIER_LABEL[rec.tier]}</Text>
            </View>
          ) : null}
          {rec ? <Votes type="author_rec" id={authorRecId(series.source, series.id)} /> : null}
          {progress && resumeIdx >= 0 ? (
            <Text numberOfLines={1} style={{ color: t.sub }}>
              Read to {chapters[resumeIdx].name}
            </Text>
          ) : null}
        </View>
      </View>

      {rec?.note ? (
        <View style={[styles.note, { backgroundColor: t.card }]}>
          <Text style={{ color: t.sub, fontSize: 12, fontWeight: '700', marginBottom: 4 }}>AUTHOR’S NOTE</Text>
          <Text style={{ color: t.text, lineHeight: 20 }}>{rec.note}</Text>
        </View>
      ) : null}

      <Pressable
        disabled={!chapters.length}
        style={[styles.cta, { backgroundColor: t.accent, opacity: chapters.length ? 1 : 0.5 }]}
        onPress={startReading}
      >
        <Ionicons name="book" size={18} color="#fff" />
        <Text style={styles.ctaText} numberOfLines={1}>
          {progress && resumeIdx >= 0 ? `Continue · ${chapters[resumeIdx].name}` : 'Start reading'}
        </Text>
      </Pressable>

      {chapters.length ? (
        <View style={styles.actionRows}>
          {!imported ? (
            <View style={styles.actions}>
              <Pressable
                disabled={!pending.length}
                onPress={downloadAll}
                style={[styles.action, { borderColor: t.border, opacity: pending.length ? 1 : 0.5 }]}
              >
                <Ionicons name="download-outline" size={18} color={t.text} />
                <Text style={{ color: t.text }}>{pending.length ? 'Download all' : 'All downloaded'}</Text>
              </Pressable>
              <Pressable
                disabled={!pending.length}
                onPress={() => setRangeMode('download')}
                style={[styles.action, { borderColor: t.border, opacity: pending.length ? 1 : 0.5 }]}
              >
                <Ionicons name="list-outline" size={18} color={t.text} />
                <Text style={{ color: t.text }}>Download range</Text>
              </Pressable>
            </View>
          ) : null}
          {waiting.length ? (
            <View style={styles.actions}>
              <Pressable
                onPress={() => (running ? dl.stop(series.key) : dl.start(series.key))}
                style={[styles.action, { borderColor: t.accent }]}
              >
                <Ionicons name={running ? 'pause' : 'play'} size={18} color={t.accent} />
                <Text style={{ color: t.accent }}>
                  {running ? 'Pause downloads' : 'Start downloads'} ({waiting.length})
                </Text>
              </Pressable>
            </View>
          ) : null}
          {savedCount || waiting.length ? (
            <View style={styles.actions}>
              <Pressable onPress={() => setRangeMode('delete')} style={[styles.action, { borderColor: t.border }]}>
                <Ionicons name="cut-outline" size={18} color={t.danger} />
                <Text style={{ color: t.danger }}>Delete range</Text>
              </Pressable>
              <Pressable
                disabled={!savedCount}
                onPress={() =>
                  Alert.alert(
                    imported ? 'Delete this title?' : 'Delete all downloads?',
                    `Removes ${savedCount} saved chapter${savedCount === 1 ? '' : 's'} from this phone.${imported ? ' You can only get them back by importing them again.' : ''}`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => dl.removeSeries(series.key) },
                    ],
                  )
                }
                style={[styles.action, { borderColor: t.border, opacity: savedCount ? 1 : 0.5 }]}
              >
                <Ionicons name="trash-outline" size={18} color={t.danger} />
                <Text style={{ color: t.danger }}>Delete all</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {account.enabled && !imported ? (
        <Pressable onPress={openRecommend} style={[styles.action, { borderColor: t.border, marginHorizontal: 16, marginTop: 10 }]}>
          <Ionicons name="sparkles-outline" size={18} color={t.text} />
          <Text style={{ color: t.text }}>Recommend title/bookmarks</Text>
        </Pressable>
      ) : null}

      {offline && chapters.length ? (
        <Text style={[styles.offline, { color: t.sub }]}>Offline — showing downloaded chapters only.</Text>
      ) : null}

      <View style={styles.listHead}>
        <Text style={[styles.listTitle, { color: t.text }]}>Chapters</Text>
        {chapters.length && chapters.some((c) => !readSet.has(c.id)) ? (
          <Pressable style={styles.sort} onPress={markCaughtUp} hitSlop={6}>
            <Ionicons name="checkmark-done" size={16} color={t.sub} />
            <Text style={{ color: t.sub }}>Mark all read</Text>
          </Pressable>
        ) : null}
        <Pressable style={styles.sort} onPress={() => setNewestFirst((v) => !v)}>
          <Ionicons name={newestFirst ? 'arrow-down' : 'arrow-up'} size={16} color={t.sub} />
          <Text style={{ color: t.sub }}>{newestFirst ? 'Newest first' : 'Oldest first'}</Text>
        </Pressable>
      </View>
    </View>
  );

  // The chapters sit in their own scrolling window so a title with hundreds of chapters doesn't push the
  // comments far down. It is as tall as the chapters need, up to about eight rows.
  // A list inside the screen's list would not scroll on its own (React Native draws a nested list of the same
  // direction as a plain view), so the window is a ScrollView that draws the chapters a batch at a time.
  const windowKey = `${series.key}|${newestFirst}`;
  const count = drawn.key === windowKey ? drawn.count : WINDOW_STEP;
  const onWindowScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    if (count < rows.length && contentOffset.y + layoutMeasurement.height > contentSize.height - 400) {
      setDrawn({ key: windowKey, count: count + WINDOW_STEP });
    }
  };
  const chapterWindow = rows.length ? (
    <View style={[styles.window, { borderColor: t.border, height: Math.min(rows.length * 56 + 8, 460) }]}>
      <ScrollView nestedScrollEnabled onScroll={onWindowScroll} scrollEventThrottle={64} keyboardShouldPersistTaps="handled">
        {rows.slice(0, count).map((row) => (
          <Fragment key={row.c.id}>{renderChapter({ item: row })}</Fragment>
        ))}
        {count < rows.length ? <ActivityIndicator color={t.accent} style={{ marginVertical: 12 }} /> : null}
      </ScrollView>
    </View>
  ) : (
    loading ? (
      <ActivityIndicator color={t.accent} style={{ margin: 32 }} />
    ) : error ? (
      <EmptyState
        icon="cloud-offline-outline"
        title="Couldn't load chapters"
        message={error}
        action="Try again"
        onAction={reload}
      />
    ) : (
      <EmptyState
        icon="document-outline"
        title="No chapters available"
        message={imported ? "This title's files aren't on this phone. Import them again from Downloads." : undefined}
      />
    )
  );

  return (
    <View style={[styles.flex, { backgroundColor: t.bg }]}>
      <View style={[styles.bar, { paddingTop: insets.top + 4 }]}>
        <Pressable hitSlop={12} onPress={() => router.back()}>
          <Ionicons name="chevron-back" size={26} color={t.text} />
        </Pressable>
        <Text numberOfLines={1} style={[styles.barTitle, { color: t.text }]}>
          {series.title}
        </Text>
        {!imported ? (
          <Pressable
            hitSlop={10}
            onPress={() => (followed ? follow.unfollow(series) : follow.follow(series, offline ? [] : chapters))}
            accessibilityLabel={followed ? 'Stop following new chapters' : 'Follow new chapters'}
            accessibilityState={{ checked: followed }}
          >
            <Ionicons name={followed ? 'notifications' : 'notifications-outline'} size={25} color={followed ? t.accent : t.text} />
          </Pressable>
        ) : null}
        <Pressable hitSlop={10} onPress={() => toggleWishlist(series)}>
          <Ionicons name={wished ? 'star' : 'star-outline'} size={26} color={wished ? t.accent : t.text} />
        </Pressable>
        <Pressable hitSlop={10} onPress={() => toggleFavorite(series)}>
          <Ionicons name={fav ? 'heart' : 'heart-outline'} size={26} color={fav ? t.accent : t.text} />
        </Pressable>
      </View>

      <FlatList
        data={[] as never[]}
        // Keeps the comment box above the keyboard while typing.
        renderScrollComponent={(props) => <KeyboardAwareScrollView {...props} bottomOffset={16} />}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        ListHeaderComponent={
          <View>
            {header}
            {chapterWindow}
          </View>
        }
        renderItem={() => null}
        ListFooterComponent={
          getSource(series.source) ? <Comments source={series.source} seriesId={series.id} /> : undefined
        }
      />
      <RecommendSheet series={series} visible={recommendOpen} onClose={() => setRecommendOpen(false)} />
      <ChapterRangeSheet
        mode={rangeMode}
        onClose={() => setRangeMode(null)}
        chapters={chapters}
        current={resumeIdx}
        count={rangeCount}
        onConfirm={confirmRange}
        bookmarked={new Set([...marksByChapter.keys(), ...sharedChapters])}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingBottom: 8 },
  barTitle: { flex: 1, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  hero: { flexDirection: 'row', gap: 16, padding: 16 },
  cover: { width: 110, height: 152 },
  heroInfo: { flex: 1, gap: 6, justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '700' },
  tier: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  note: { marginHorizontal: 16, marginBottom: 12, padding: 12, borderRadius: 12 },
  cta: {
    flexDirection: 'row',
    gap: 8,
    marginHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  actionRows: { gap: 10, marginTop: 10 },
  actions: { flexDirection: 'row', gap: 10, marginHorizontal: 16 },
  action: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  offline: { marginHorizontal: 16, marginTop: 10, fontSize: 12 },
  listHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, paddingBottom: 8 },
  listTitle: { fontSize: 17, fontWeight: '700' },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chapter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingVertical: 8,
    marginHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chapterText: { flex: 1 },
  chapterName: { fontSize: 15 },
  chapterNote: { fontSize: 12, marginTop: 2 },
  jobBtn: { alignItems: 'center', minWidth: 30 },
  window: { marginHorizontal: 8, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
});
