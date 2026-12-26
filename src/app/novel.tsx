import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { markRead } from '../lib/updatesStore';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '../components/EmptyState';
import { readDownloadedText, useDownloads } from '../lib/downloads';
import { friendly, FriendlyError, toastError } from '../lib/errors';
import { useLibrary } from '../lib/library';
import { ChapterListSheet } from '../components/ChapterListSheet';
import { Comments } from '../components/Comments';
import { ReadAloudBar } from '../components/ReadAloudBar';
import { parseRef, useChapters } from '../lib/series';
import { getSource, isTextTitle } from '../lib/sources';
import { useTheme } from '../lib/theme';
import { useReadAloud } from '../lib/useReadAloud';

const SIZE_KEY = 'novelFontSize1';
const MIN = 14;
const MAX = 30;
/** Paragraphs drawn at once, and added each time until the chapter is complete: a long one still opens right away. */
const FIRST_DRAWN = 50;
const DRAW_STEP = 100;

/** Reads a novel chapter as text, with previous/next chapter, a text size setting and read aloud. */
export default function Novel() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ ref?: string; ch?: string }>();
  const series = parseRef(params.ref);
  const { chapters, error: listError, offline: listPending, reload } = useChapters(series);
  const { saveProgress } = useLibrary();
  const { getChapter } = useDownloads();
  const [chapterId, setChapterId] = useState(params.ch ?? '');
  const [paras, setParas] = useState<string[] | null>(null);
  const [drawn, setDrawn] = useState(FIRST_DRAWN);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [size, setSize] = useState(18);
  const scroll = useRef<React.ComponentRef<typeof KeyboardAwareScrollView>>(null);
  const [aloudOpen, setAloudOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  // Where each paragraph sits in the scroll content, and the view, for following along.
  const paraBox = useRef<{ y: number; h: number }[]>([]);
  const scrollY = useRef(0);
  const viewH = useRef(0);

  const index = chapters.findIndex((c) => c.id === chapterId);
  const chapter = index >= 0 ? chapters[index] : undefined;
  // The chapter list failed to load, or loaded without this chapter: say so instead of loading forever.
  const missing = !chapter && (!!listError || !listPending);

  const nextChapter = index >= 0 ? chapters[index + 1] : undefined;
  const aloud = useReadAloud({
    paras,
    chapterName: chapter?.name ?? '',
    seriesTitle: series?.title ?? '',
    // Carry on into the next chapter when this one has been read to the end.
    onChapterEnd: useCallback(() => {
      if (!nextChapter) return false;
      setChapterId(nextChapter.id);
      return true;
    }, [nextChapter]),
  });

  // Keep the part being read in view: scroll when it drifts out of the upper part of the screen.
  const following = aloud.status === 'playing' || aloud.status === 'paused';
  useEffect(() => {
    if (!following || aloud.para === undefined) return;
    const box = paraBox.current[aloud.para];
    if (!box || !viewH.current) return;
    const y = box.y + box.h * aloud.at;
    const top = scrollY.current;
    if (y < top + viewH.current * 0.08 || y > top + viewH.current * 0.6) {
      scroll.current?.scrollTo({ y: Math.max(0, y - viewH.current * 0.2), animated: true });
    }
  }, [following, aloud.para, aloud.at]);

  /** The first paragraph showing at the top of the screen, to start listening from there. */
  const firstVisible = () => {
    const i = paraBox.current.findIndex((b) => b && b.y + b.h > scrollY.current + 4);
    return i < 0 ? 0 : i;
  };

  const openAloud = () => {
    if (aloudOpen) {
      aloud.stop();
      setAloudOpen(false);
      return;
    }
    setAloudOpen(true);
    if (aloud.canRead) aloud.play(firstVisible());
  };

  useEffect(() => {
    AsyncStorage.getItem(SIZE_KEY)
      .then((v) => {
        const n = Number(v);
        if (n >= MIN && n <= MAX) setSize(n);
      })
      .catch(() => {});
  }, []);

  // The rest of a long chapter is added a part at a time, so the screen keeps responding meanwhile.
  const complete = !!paras && drawn >= paras.length;
  useEffect(() => {
    if (!paras || complete) return;
    const timer = setTimeout(() => setDrawn((n) => n + DRAW_STEP), 30);
    return () => clearTimeout(timer);
  }, [paras, drawn, complete]);

  const setBox = useCallback((i: number, y: number, h: number) => {
    paraBox.current[i] = { y, h };
  }, []);
  const playFrom = useRef(aloud.play);
  useEffect(() => {
    playFrom.current = aloud.play;
  });
  const playPara = useCallback((i: number) => playFrom.current(i), []);

  const resize = (delta: number) =>
    setSize((s) => {
      const n = Math.min(MAX, Math.max(MIN, s + delta));
      AsyncStorage.setItem(SIZE_KEY, String(n)).catch(() => {});
      return n;
    });

  useEffect(() => {
    const source = series ? getSource(series.source) : undefined;
    if (!series || !isTextTitle(series) || !chapter) return;
    const text = source?.text;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParas(null);
    setError(null);
    // A downloaded chapter is read from the phone; if its copy can't be read, it is fetched online.
    const saved = getChapter(series.key, chapter.id);
    const online = (e?: unknown) =>
      text ? text(series, chapter) : Promise.reject(e ?? new FriendlyError("This chapter's file is no longer on this phone."));
    (saved ? readDownloadedText(series.key, saved).catch(online) : online())
      .then((p) => {
        if (!alive) return;
        paraBox.current = [];
        setDrawn(FIRST_DRAWN);
        setParas(p);
        scroll.current?.scrollTo({ y: 0, animated: false });
        saveProgress({ series, chapterId: chapter.id, chapterName: chapter.name, page: 1, total: 1 });
        markRead(series.key, chapter.id);
      })
      .catch((e) => {
        if (!alive) return;
        setError(friendly(e));
        toastError(e);
      });
    return () => {
      alive = false;
    };
    // The chapter is identified by its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series?.key, chapter?.id, attempt]);

  if (!series) return <EmptyState icon="alert-circle-outline" title="Couldn't open this novel" />;

  // Pages of a PDF without usable text (pictures, scans) can still be looked at.
  const inPdf = !!chapter && !!getChapter(series.key, chapter.id)?.pdf;
  const openPages = () => chapter && router.replace({ pathname: '/reader', params: { ref: JSON.stringify(series), ch: chapter.id } });

  const go = (delta: number) => {
    const next = chapters[index + delta];
    if (next) setChapterId(next.id);
  };

  const nav = (
    <View style={styles.nav}>
      <Pressable disabled={index <= 0} onPress={() => go(-1)} style={[styles.navBtn, { borderColor: t.border, opacity: index > 0 ? 1 : 0.4 }]}>
        <Ionicons name="chevron-back" size={18} color={t.text} />
        <Text style={{ color: t.text }}>Previous</Text>
      </Pressable>
      <Pressable
        disabled={index < 0 || index >= chapters.length - 1}
        onPress={() => go(1)}
        style={[styles.navBtn, { borderColor: t.accent, backgroundColor: t.accent, opacity: index >= 0 && index < chapters.length - 1 ? 1 : 0.4 }]}
      >
        <Text style={{ color: '#fff', fontWeight: '600' }}>Next</Text>
        <Ionicons name="chevron-forward" size={18} color="#fff" />
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: t.bg, paddingTop: insets.top }]}>
      <View style={[styles.bar, { borderBottomColor: t.border }]}>
        <Pressable hitSlop={10} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={t.text} />
        </Pressable>
        <Text numberOfLines={1} style={[styles.barTitle, { color: t.text }]}>
          {chapter?.name ?? series.title}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Chapters" hitSlop={10} onPress={() => setListOpen(true)} disabled={!chapters.length}>
          <Ionicons name="list" size={24} color={t.sub} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Read aloud" hitSlop={10} onPress={openAloud}>
          <Ionicons name={aloudOpen ? 'headset' : 'headset-outline'} size={23} color={aloudOpen ? t.accent : t.sub} />
        </Pressable>
        <Pressable hitSlop={10} onPress={() => resize(-2)}>
          <Ionicons name="remove-circle-outline" size={24} color={t.sub} />
        </Pressable>
        <Pressable hitSlop={10} onPress={() => resize(2)}>
          <Ionicons name="add-circle-outline" size={24} color={t.sub} />
        </Pressable>
      </View>

      {error && inPdf ? (
        <EmptyState icon="document-text-outline" title="Couldn't show this chapter as text" message={error} action="Open as pages" onAction={openPages} />
      ) : error ? (
        <EmptyState icon="cloud-offline-outline" title="Couldn't load this chapter" message={error} action="Try again" onAction={() => setAttempt((n) => n + 1)} />
      ) : missing ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Couldn't load this chapter"
          message={listError ?? "This chapter isn't available any more."}
          action="Try again"
          onAction={reload}
        />
      ) : !paras ? (
        <View style={styles.center}>
          <ActivityIndicator color={t.accent} size="large" />
        </View>
      ) : (
        <KeyboardAwareScrollView
          ref={scroll}
          bottomOffset={16}
          contentContainerStyle={[styles.body, { paddingBottom: chapters.length || aloudOpen ? 24 : insets.bottom + 24 }]}
          scrollEventThrottle={100}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          onLayout={(e) => {
            viewH.current = e.nativeEvent.layout.height;
          }}
        >
          {paras.slice(0, drawn).map((p, i) => {
            const reading = aloudOpen && aloud.para === i;
            return (
              <Para
                key={i}
                index={i}
                text={p}
                size={size}
                color={t.text}
                highlight={reading ? t.card : undefined}
                accent={t.accent}
                start={reading ? aloud.range?.start : undefined}
                end={reading ? aloud.range?.end : undefined}
                onBox={setBox}
                // While read aloud is open, tapping a paragraph reads from there.
                onPlay={aloudOpen ? playPara : undefined}
              />
            );
          })}
          {complete ? nav : <ActivityIndicator color={t.accent} />}
          {complete && chapter && getSource(series.source) ? (
            <Comments source={series.source} seriesId={series.id} chapterId={chapter.id} title="Chapter comments" />
          ) : null}
        </KeyboardAwareScrollView>
      )}

      {!aloudOpen && chapters.length ? (
        <View style={[styles.chapterBar, { borderTopColor: t.border, backgroundColor: t.bg, paddingBottom: insets.bottom + 6 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous chapter"
            disabled={index <= 0}
            onPress={() => go(-1)}
            style={[styles.barBtn, { opacity: index > 0 ? 1 : 0.35 }]}
          >
            <Ionicons name="chevron-back" size={20} color={t.text} />
            <Text style={{ color: t.text }}>Previous</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Chapters" onPress={() => setListOpen(true)} style={styles.barMid}>
            <Ionicons name="list" size={18} color={t.sub} />
            <Text style={{ color: t.sub, fontSize: 13 }}>{index >= 0 ? `${index + 1} / ${chapters.length}` : 'Chapters'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next chapter"
            disabled={index < 0 || index >= chapters.length - 1}
            onPress={() => go(1)}
            style={[styles.barBtn, { opacity: index >= 0 && index < chapters.length - 1 ? 1 : 0.35 }]}
          >
            <Text style={{ color: t.accent, fontWeight: '600' }}>Next</Text>
            <Ionicons name="chevron-forward" size={20} color={t.accent} />
          </Pressable>
        </View>
      ) : null}

      <ChapterListSheet
        visible={listOpen}
        onClose={() => setListOpen(false)}
        chapters={chapters}
        currentId={chapter?.id}
        isDownloaded={(id) => !!(series && getChapter(series.key, id))}
        onPick={(c) => setChapterId(c.id)}
      />

      {aloudOpen ? (
        <ReadAloudBar
          status={aloud.status}
          para={aloud.para}
          total={paras?.length ?? 0}
          canRead={aloud.canRead}
          onPlay={() => aloud.play()}
          onPause={aloud.pause}
          onStop={aloud.stop}
          onSkip={aloud.skip}
          onClose={() => {
            aloud.stop();
            setAloudOpen(false);
          }}
          speed={aloud.speed}
          onSpeed={aloud.setSpeed}
          voices={aloud.voices}
          voice={aloud.voice}
          onVoice={aloud.setVoice}
          bottomInset={insets.bottom}
        />
      ) : null}
    </View>
  );
}

type ParaProps = {
  index: number;
  text: string;
  size: number;
  color: string;
  accent: string;
  /** Background while this paragraph is read aloud; `start` to `end` is the sentence being read. */
  highlight?: string;
  start?: number;
  end?: number;
  onBox: (index: number, y: number, h: number) => void;
  onPlay?: (index: number) => void;
};

/** One paragraph. Only drawn again when something about it changes, not for every sentence read aloud. */
const Para = memo(function Para({ index, text, size, color, accent, highlight, start, end, onBox, onPlay }: ParaProps) {
  return (
    <Text
      selectable
      onLayout={(e) => onBox(index, e.nativeEvent.layout.y, e.nativeEvent.layout.height)}
      onPress={onPlay ? () => onPlay(index) : undefined}
      style={[styles.para, { color, fontSize: size, lineHeight: size * 1.6, marginBottom: size * 0.9 }, highlight ? { backgroundColor: highlight } : undefined]}
    >
      {start !== undefined && end !== undefined ? (
        <>
          {text.slice(0, start)}
          {/* The sentence being read. */}
          <Text style={{ backgroundColor: `${accent}40`, color }}>{text.slice(start, end)}</Text>
          {text.slice(end)}
        </>
      ) : (
        text
      )}
    </Text>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  barTitle: { flex: 1, fontSize: 16, fontWeight: '600' },
  body: { padding: 18 },
  // Same padding with or without the read-aloud highlight, so text doesn't shift.
  para: { marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 6 },
  nav: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  chapterBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingTop: 6 },
  barBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 10, paddingVertical: 8 },
  barMid: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
});
