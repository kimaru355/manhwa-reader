import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDownloads } from '../lib/downloads';
import { draftChapters, draftSkipped, dropDraft, importError, pickFolder, pickPdf, type ImportDraft } from '../lib/importer';
import type { ReadAs } from '../lib/importPlan';
import { useLibrary } from '../lib/library';
import { useTheme } from '../lib/theme';
import type { Category, Series } from '../lib/types';
import { Chip } from './ChipRow';
import { Segmented } from './Segmented';

const TYPES: { value: Category; label: string }[] = [
  { value: 'manga', label: 'Manga' },
  { value: 'manhwa', label: 'Manhwa' },
  { value: 'novel', label: 'Novel' },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

type Step = { at: 'choose' } | { at: 'reading'; done?: number; total?: number } | { at: 'review'; draft: ImportDraft };

/** Adds the reader's own files to Downloads: choose a folder or a PDF, check what was found, import. */
export function ImportSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { ensureFolder, keptIn, importTitle } = useDownloads();
  const { toggleFavorite, toggleWishlist } = useLibrary();
  const [step, setStep] = useState<Step>({ at: 'choose' });
  const [title, setTitle] = useState('');
  const [as, setAs] = useState<ReadAs>('pages');
  /** The type the reader chose; until then it follows how the title is read. */
  const [type, setType] = useState<Category | null>(null);
  /** Changes when the sheet is closed, so files still being looked through then are dropped. */
  const session = useRef(0);

  const reset = () => {
    session.current++;
    setStep({ at: 'choose' });
    setType(null);
    onClose();
  };
  const cancel = () => {
    reset();
    dropDraft();
  };

  const choose = async (from: ImportDraft['from']) => {
    const mine = session.current;
    const reading = (done?: number, total?: number) => {
      if (session.current === mine) setStep({ at: 'reading', done, total });
    };
    try {
      if (!(await ensureFolder())) return;
      const draft = from === 'pdf' ? await pickPdf(reading) : await pickFolder(keptIn(), reading);
      if (session.current !== mine) return void dropDraft();
      if (!draft) return;
      setTitle(draft.title);
      setAs(draft.as);
      setStep({ at: 'review', draft });
    } catch (e) {
      dropDraft();
      if (session.current !== mine) return;
      setStep({ at: 'choose' });
      Alert.alert('Couldn’t import', importError(e));
    }
  };

  const askWhere = (series: Series, chapters: number, left: number) =>
    Alert.alert(
      `“${series.title}” imported`,
      `${plural(chapters, 'chapter')} saved in Downloads.${
        left ? ` ${plural(left, 'original file')} couldn’t be deleted, so you may want to remove ${left === 1 ? 'it' : 'them'} yourself.` : ''
      } Add it to a list?`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Wishlist', onPress: () => toggleWishlist(series) },
        { text: 'Favorites', onPress: () => toggleFavorite(series) },
      ],
    );

  const start = (draft: ImportDraft, chapters: number) => {
    const choice = { title: title.trim(), as, category };
    // The Downloads page shows how far it is.
    reset();
    importTitle(draft, choice)
      .then(({ series, left }) => askWhere(series, chapters, left))
      .catch((e) => Alert.alert(`Couldn’t import “${choice.title}”`, `${importError(e)} Your files were not changed.`));
  };

  const category: Category = type ?? (as === 'text' ? 'novel' : 'manga');

  const review = (draft: ImportDraft) => {
    const chapters = draftChapters(draft, as);
    const skipped = draftSkipped(draft, as);
    const how = draft.from === 'folder' ? '' : draft.listed ? ' · from the PDF’s own list' : chapters.length > 1 ? ' · split every 100 pages' : '';
    const ok = !!title.trim() && chapters.length > 0;
    return (
      <>
        <Text style={[styles.title, { color: t.text }]}>Check before importing</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Title"
          placeholderTextColor={t.sub}
          accessibilityLabel="Title"
          maxLength={200}
          style={[styles.input, { backgroundColor: t.card, color: t.text, borderColor: t.border }]}
        />
        <View style={styles.types}>
          {TYPES.map((o) => (
            <Chip key={o.value} label={o.label} on={category === o.value} onPress={() => setType(o.value)} />
          ))}
        </View>
        {draft.canSwitch ? (
          <View style={styles.readAs}>
            <Segmented
              options={[
                { value: 'text', label: 'Read as text' },
                { value: 'pages', label: 'Read as pages' },
              ]}
              value={as}
              onChange={setAs}
            />
            <Text style={[styles.small, { color: t.sub }]}>
              {as === 'text' ? 'Text size and read aloud work, but pictures and the original layout are left out.' : 'Looks exactly like the original.'}
            </Text>
          </View>
        ) : null}
        <Text style={[styles.count, { color: t.text }]}>
          {plural(chapters.length, 'chapter')}
          {how}
        </Text>
        <FlatList
          data={chapters}
          keyExtractor={(_, i) => String(i)}
          style={[styles.list, { borderColor: t.border }]}
          renderItem={({ item }) => (
            <View style={[styles.row, { borderBottomColor: t.border }]}>
              <Text numberOfLines={1} style={[styles.flex, { color: t.text }]}>
                {item.name}
              </Text>
              {item.pages ? <Text style={[styles.small, { color: t.sub }]}>{plural(item.pages, 'page')}</Text> : null}
            </View>
          )}
        />
        {skipped.length ? (
          <Text numberOfLines={2} style={[styles.small, { color: t.sub }]}>
            Not imported: {skipped.slice(0, 5).join(', ')}
            {skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''}
          </Text>
        ) : null}
        <Text style={[styles.small, { color: t.sub }]}>
          {draft.originals
            ? 'The files are moved: once everything is copied to your downloads, the originals are deleted. Anything not imported stays.'
            : 'Your PDF stays where it is; the app keeps its own copy.'}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={!ok}
          onPress={() => start(draft, chapters.length)}
          style={[styles.confirm, { backgroundColor: t.accent, opacity: ok ? 1 : 0.45 }]}
        >
          <Ionicons name="enter-outline" size={18} color="#fff" />
          <Text style={styles.confirmText}>Import {plural(chapters.length, 'chapter')}</Text>
        </Pressable>
      </>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={cancel}>
      <Pressable style={styles.backdrop} onPress={cancel} accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior="padding">
        <View style={[styles.sheet, { backgroundColor: t.bg, paddingBottom: insets.bottom + 16 }]}>
          {step.at === 'choose' ? (
            <>
              <Text style={[styles.title, { color: t.text }]}>Import your own files</Text>
              <Option
                icon="folder-open-outline"
                label="Folder"
                detail="One title, with a subfolder of images, a PDF or a text file for each chapter. It is moved to your downloads."
                onPress={() => choose('folder')}
              />
              <Option
                icon="document-outline"
                label="PDF"
                detail="Split by its own chapters, or every 100 pages if it doesn’t list any."
                onPress={() => choose('pdf')}
              />
              <Text style={[styles.small, { color: t.sub }]}>
                Android doesn’t let apps open the main Download folder, so put a title in a folder of its own first.
              </Text>
            </>
          ) : step.at === 'reading' ? (
            <View style={styles.reading}>
              <ActivityIndicator color={t.accent} size="large" />
              <Text style={{ color: t.text }}>
                {step.total ? `Looking through the PDFs… ${(step.done ?? 0) + 1}/${step.total}` : 'Looking for chapters…'}
              </Text>
            </View>
          ) : (
            review(step.draft)
          )}
          <Pressable accessibilityRole="button" onPress={cancel} style={styles.cancel}>
            <Text style={{ color: t.sub }}>Cancel</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Option({ icon, label, detail, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; detail: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.option, { backgroundColor: t.card }]}>
      <Ionicons name={icon} size={26} color={t.accent} />
      <View style={styles.flex}>
        <Text style={[styles.optionTitle, { color: t.text }]}>{label}</Text>
        <Text style={[styles.small, { color: t.sub }]}>{detail}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, gap: 12 },
  title: { fontSize: 17, fontWeight: '700' },
  small: { fontSize: 13, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 12 },
  optionTitle: { fontSize: 15, fontWeight: '600', marginBottom: 2 },
  reading: { alignItems: 'center', gap: 14, paddingVertical: 36 },
  input: { height: 46, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 16 },
  types: { flexDirection: 'row', gap: 8 },
  // The switcher brings its own side margins, for use at the top of a page.
  readAs: { gap: 6, marginTop: -10 },
  count: { fontSize: 14, fontWeight: '600' },
  list: { maxHeight: 200, borderWidth: 1, borderRadius: 12, flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  confirm: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, paddingVertical: 13 },
  confirmText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  cancel: { alignItems: 'center', paddingVertical: 4 },
});
