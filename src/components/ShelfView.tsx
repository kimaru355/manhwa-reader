import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLibrary } from '../lib/library';
import {
  categoriesOf,
  countByCategory,
  filterByCategory,
  MAX_NAME,
  NAME_PROBLEM_TEXT,
  nameProblem,
  type ListCategory,
  type Shelf,
} from '../lib/listCategories';
import { useTheme, type Theme } from '../lib/theme';
import type { Series } from '../lib/types';
import { newChapterCount, updatesCategoryId } from '../lib/updates';
import { checkUpdates, readSetOf, useUpdatesState } from '../lib/updatesStore';
import { useSelection } from '../lib/useSelection';
import { Chip, ChipRow, chipBox } from './ChipRow';
import { EmptyState } from './EmptyState';
import { SelectBar, SelectButton } from './SelectBar';
import { SeriesGrid, StaticGrid } from './SeriesGrid';

/** Asking for a name: a new category (optionally for a title that should go straight into it) or a rename. */
type Naming = { mode: 'new'; forKey?: string } | { mode: 'rename'; category: ListCategory };

/**
 * Favorites or the wishlist, with the reader's own categories as filters above the grid. "All" shows
 * everything. Tap a category to filter, long-press it to rename, reorder or delete it, and long-press a title
 * to choose which categories it is in.
 */
export function ShelfView({ shelf, items, empty }: { shelf: Shelf; items: Series[]; empty: React.ReactElement }) {
  const t = useTheme();
  const lib = useLibrary();
  const cats = lib.categories[shelf].list;
  const [selected, setSelected] = useState<string | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [menuFor, setMenuFor] = useState<ListCategory | null>(null);
  const [assignKey, setAssignKey] = useState<string | null>(null);
  const sel = useSelection();

  // A deleted category can't stay selected.
  const active = selected && cats.some((c) => c.id === selected) ? selected : null;
  const shown = useMemo(() => filterByCategory(items, lib.categories, shelf, active), [items, lib.categories, shelf, active]);
  const counts = useMemo(() => countByCategory(items, lib.categories, shelf), [items, lib.categories, shelf]);
  const assignTitle = assignKey ? items.find((s) => s.key === assignKey) : undefined;

  // The "Updates" category: titles followed for new chapters.
  const updId = updatesCategoryId(lib.categories, shelf);
  const followed = useMemo(() => (updId ? filterByCategory(items, lib.categories, shelf, updId) : []), [items, lib.categories, shelf, updId]);
  const updates = useUpdatesState();
  const newOf = (s: Series) => {
    const tr = updates.tracks[s.key];
    return newChapterCount(tr?.ids, readSetOf(updates, s.key), tr, lib.getProgress(s.key)?.chapterId);
  };
  const withNews = followed.filter((s) => newOf(s) > 0);
  // New (unread) chapters across every followed title: the number the Updates chip shows.
  const totalNew = followed.reduce((n, s) => n + newOf(s), 0);
  const followedKeys = followed.map((s) => s.key).join('|');

  // Visiting the list checks the followed titles that haven't been checked for a while.
  useFocusEffect(
    useCallback(() => {
      if (followed.length) checkUpdates(followed);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [followedKeys]),
  );

  if (items.length === 0) return empty;

  const chip = (key: string, label: string, on: boolean, onPress: () => void, onLongPress?: () => void) => (
    <Chip key={key} label={label} on={on} onPress={onPress} onLongPress={onLongPress} />
  );

  const saveName = (name: string) => {
    if (!naming) return;
    if (naming.mode === 'rename') lib.renameCategory(shelf, naming.category.id, name);
    else {
      const id = lib.addCategory(shelf, name);
      if (id && naming.forKey) lib.setInCategory(shelf, naming.forKey, id, true);
    }
    setNaming(null);
  };

  const confirmDelete = (c: ListCategory) =>
    Alert.alert(`Delete “${c.name}”?`, 'The titles in it stay in your list; only the category is removed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => lib.deleteCategory(shelf, c.id) },
    ]);

  const activeName = cats.find((c) => c.id === active)?.name;

  const updateLine = (s: Series, n: number) => {
    const tr = updates.tracks[s.key];
    if (tr?.error && !tr.ids?.length) return "Couldn't check";
    if (n) return `${n} new${tr?.latestName ? ` · ${tr.latestName}` : ''}`;
    return tr?.latestName ? `Up to date · ${tr.latestName}` : tr?.checkedAt ? 'Up to date' : 'Not checked yet';
  };

  const removeMany = (keys: string[]) => {
    const byKey = new Map(items.map((s) => [s.key, s]));
    for (const k of keys) {
      const s = byKey.get(k);
      if (s) (shelf === 'favorites' ? lib.toggleFavorite : lib.toggleWishlist)(s);
    }
  };

  return (
    <View style={styles.flex}>
      {sel.on ? (
        <SelectBar
          sel={sel}
          keys={shown.map((s) => s.key)}
          noun={shelf === 'favorites' ? 'favorites' : 'your wishlist'}
          detail="They are removed from this list. Downloaded chapters are kept."
          onDelete={removeMany}
        />
      ) : null}
      <ChipRow contentStyle={styles.chips}>
        {chip('all', `All (${items.length})`, !active, () => setSelected(null))}
        {cats.map((c) =>
          chip(
            c.id,
            c.id === updId ? `${c.name} (${totalNew})` : `${c.name} (${counts[c.id] ?? 0})`,
            active === c.id,
            () => setSelected(c.id),
            () => setMenuFor(c),
          ),
        )}
        <Pressable
          onPress={() => setNaming({ mode: 'new' })}
          style={[styles.add, { borderColor: t.border }]}
          accessibilityLabel="New category"
        >
          <Ionicons name="add" size={15} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 13, fontWeight: '600' }}>{cats.length ? 'New' : 'New category'}</Text>
        </Pressable>
      </ChipRow>
      <View style={styles.hintRow}>
        <Text style={[styles.hint, { color: t.sub }]}>
          {cats.length
            ? 'Long-press a title to choose its categories, or a category to edit it.'
            : 'Make categories to sort this list, then long-press a title to add it to one.'}
        </Text>
        {!sel.on && shown.length ? <SelectButton onPress={() => sel.start()} /> : null}
      </View>

      <SeriesGrid
        data={shown}
        selection={sel}
        news={updId ? (s) => (followed.includes(s) ? newOf(s) : 0) : undefined}
        sub={active && active === updId ? (s) => updateLine(s, newOf(s)) : undefined}
        header={
          active && active === updId && !sel.on && shown.length ? (
            <UpdatesHeader
              t={t}
              titles={followed}
              withNews={withNews}
              totalNew={totalNew}
              lastChecked={Math.min(...followed.map((s) => updates.tracks[s.key]?.checkedAt ?? 0))}
              checking={updates.checking}
              onCheck={() => checkUpdates(followed, true)}
              newOf={newOf}
              line={(s) => updateLine(s, newOf(s))}
              onLongPress={setAssignKey}
            />
          ) : undefined
        }
        onLongPress={setAssignKey}
        empty={
          <EmptyState
            icon="pricetags-outline"
            title={`Nothing in “${activeName ?? ''}” yet`}
            message="Go to All and long-press a title to add it to this category."
          />
        }
      />

      <NamePrompt
        visible={!!naming}
        title={naming?.mode === 'rename' ? 'Rename category' : 'New category'}
        initial={naming?.mode === 'rename' ? naming.category.name : ''}
        problem={(name) => {
          const p = nameProblem(lib.categories, shelf, name, naming?.mode === 'rename' ? naming.category.id : undefined);
          return p ? NAME_PROBLEM_TEXT[p] : null;
        }}
        onSave={saveName}
        onClose={() => setNaming(null)}
      />

      <Sheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.name ?? ''} t={t}>
        {menuFor ? (
          <>
            <SheetRow t={t} icon="create-outline" label="Rename" onPress={() => {
              setMenuFor(null);
              setNaming({ mode: 'rename', category: menuFor });
            }} />
            <SheetRow
              t={t}
              icon="arrow-back"
              label="Move left"
              disabled={cats[0]?.id === menuFor.id}
              onPress={() => lib.moveCategory(shelf, menuFor.id, -1)}
            />
            <SheetRow
              t={t}
              icon="arrow-forward"
              label="Move right"
              disabled={cats[cats.length - 1]?.id === menuFor.id}
              onPress={() => lib.moveCategory(shelf, menuFor.id, 1)}
            />
            <SheetRow t={t} icon="trash-outline" label="Delete" danger onPress={() => {
              setMenuFor(null);
              confirmDelete(menuFor);
            }} />
          </>
        ) : null}
      </Sheet>

      <Sheet
        visible={!!assignTitle}
        onClose={() => setAssignKey(null)}
        title={assignTitle ? `Categories for “${assignTitle.title}”` : ''}
        t={t}
      >
        {assignTitle ? (
          <>
            {cats.length === 0 ? (
              <Text style={[styles.sheetNote, { color: t.sub }]}>No categories yet. Make one to sort this title into it.</Text>
            ) : null}
            {cats.map((c) => {
              const on = categoriesOf(lib.categories, shelf, assignTitle.key).includes(c.id);
              return (
                <SheetRow
                  key={c.id}
                  t={t}
                  icon={on ? 'checkbox' : 'square-outline'}
                  iconColor={on ? t.accent : t.sub}
                  label={c.name}
                  onPress={() => lib.setInCategory(shelf, assignTitle.key, c.id, !on)}
                />
              );
            })}
            <SheetRow
              t={t}
              icon="add"
              iconColor={t.accent}
              label="New category…"
              onPress={() => {
                const key = assignTitle.key;
                setAssignKey(null);
                setNaming({ mode: 'new', forKey: key });
              }}
            />
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

/** Top of the Updates category: the Check button, then the titles with new chapters, then the heading for all. */
function UpdatesHeader({
  t,
  titles,
  withNews,
  totalNew,
  lastChecked,
  checking,
  onCheck,
  newOf,
  line,
  onLongPress,
}: {
  t: Theme;
  titles: Series[];
  withNews: Series[];
  totalNew: number;
  lastChecked: number;
  checking: { done: number; total: number } | null;
  onCheck: () => void;
  newOf: (s: Series) => number;
  line: (s: Series) => string;
  onLongPress: (key: string) => void;
}) {
  return (
    <View style={styles.updates}>
      <Pressable
        onPress={onCheck}
        disabled={!!checking}
        style={[styles.check, { backgroundColor: t.accent, opacity: checking ? 0.7 : 1 }]}
        accessibilityLabel="Check for new chapters"
      >
        {checking ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="refresh" size={18} color="#fff" />}
        <Text style={{ color: '#fff', fontWeight: '600', fontSize: 15 }}>
          {checking ? `Checking ${checking.done} of ${checking.total}…` : 'Check updates'}
        </Text>
      </Pressable>
      <Text style={[styles.checked, { color: t.sub }]}>
        {titles.length} followed title{titles.length === 1 ? '' : 's'}
        {lastChecked ? ` · checked ${ago(lastChecked)}` : ''}. Opening a chapter marks it read.
      </Text>

      {/* Always shown, so "nothing new" is as clear as "something new". */}
      <Text style={[styles.section, { color: t.text }]}>New chapters ({totalNew})</Text>
      {withNews.length ? (
        <StaticGrid data={withNews} news={newOf} sub={line} onLongPress={onLongPress} />
      ) : (
        <View style={[styles.caught, { backgroundColor: t.card }]}>
          <Ionicons name="checkmark-circle" size={18} color={t.accent} />
          <Text style={{ color: t.text, fontSize: 14 }}>You are all caught up</Text>
        </View>
      )}
      <Text style={[styles.section, { color: t.text }]}>All ({titles.length})</Text>
    </View>
  );
}

function Sheet({
  visible,
  onClose,
  title,
  t,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  t: Theme;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: t.bg, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.sheetHead}>
          <Text numberOfLines={2} style={[styles.sheetTitle, { color: t.text }]}>
            {title}
          </Text>
          <Pressable hitSlop={10} onPress={onClose} accessibilityLabel="Done">
            <Text style={{ color: t.accent, fontWeight: '600', fontSize: 15 }}>Done</Text>
          </Pressable>
        </View>
        <ScrollView>{children}</ScrollView>
      </View>
    </Modal>
  );
}

function SheetRow({
  t,
  icon,
  iconColor,
  label,
  onPress,
  disabled,
  danger,
}: {
  t: Theme;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor?: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const color = danger ? t.danger : t.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.row, disabled && { opacity: 0.35 }]}>
      <Ionicons name={icon} size={22} color={iconColor ?? (danger ? t.danger : t.sub)} />
      <Text numberOfLines={1} style={[styles.rowText, { color }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A small dialog with one text field (Android has no built-in prompt). */
function NamePrompt({
  visible,
  title,
  initial,
  problem,
  onSave,
  onClose,
}: {
  visible: boolean;
  title: string;
  initial: string;
  problem: (name: string) => string | null;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const [name, setName] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [shownFor, setShownFor] = useState<string | null>(null);

  // Start from `initial` each time the dialog opens.
  const openKey = visible ? `${title}|${initial}` : null;
  if (openKey !== shownFor) {
    setShownFor(openKey);
    setName(initial);
    setError(null);
  }

  const submit = () => {
    const p = problem(name);
    if (p) setError(p);
    else onSave(name);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.center}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.dialog, { backgroundColor: t.bg }]}>
          <Text style={[styles.dialogTitle, { color: t.text }]}>{title}</Text>
          <TextInput
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(null);
            }}
            placeholder="e.g. Romance, Finished, Read next"
            placeholderTextColor={t.sub}
            autoFocus
            maxLength={MAX_NAME}
            returnKeyType="done"
            onSubmitEditing={submit}
            style={[styles.input, { color: t.text, backgroundColor: t.card }]}
          />
          {error ? <Text style={{ color: t.danger, fontSize: 13 }}>{error}</Text> : null}
          <View style={styles.dialogButtons}>
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={{ color: t.sub, fontSize: 15, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable onPress={submit} style={[styles.save, { backgroundColor: t.accent }]}>
              <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Save</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { paddingTop: 10 },
  add: { ...chipBox, flexDirection: 'row', gap: 4, paddingHorizontal: 14, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, backgroundColor: 'transparent' },
  updates: { gap: 8, marginBottom: 10 },
  check: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, paddingVertical: 12 },
  checked: { fontSize: 12, textAlign: 'center' },
  section: { fontSize: 16, fontWeight: '700', marginTop: 8 },
  caught: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, padding: 10 },
  hintRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 14, gap: 8 },
  hint: { flex: 1, fontSize: 12, paddingHorizontal: 14, paddingTop: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { maxHeight: '70%', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 6 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  sheetTitle: { flex: 1, fontSize: 16, fontWeight: '700' },
  sheetNote: { paddingHorizontal: 18, paddingBottom: 8, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingVertical: 13 },
  rowText: { flex: 1, fontSize: 15 },
  center: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  dialog: { borderRadius: 16, padding: 18, gap: 12 },
  dialogTitle: { fontSize: 16, fontWeight: '700' },
  input: { height: 46, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 20, marginTop: 4 },
  save: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20 },
});
