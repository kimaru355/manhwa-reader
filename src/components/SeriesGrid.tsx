import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { useDownloads } from '../lib/downloads';
import { openSeries } from '../lib/series';
import { useTheme } from '../lib/theme';
import type { Series } from '../lib/types';
import { Cover } from './Cover';

const COLUMNS = 3;

type Props = {
  data: Series[];
  onRefresh?: () => void;
  refreshing?: boolean;
  onEnd?: () => void;
  loadingMore?: boolean;
  header?: React.ReactElement;
  empty?: React.ReactElement;
  sub?: (s: Series) => string | undefined;
  onLongPress?: (key: string) => void;
  /** While set, taps pick titles instead of opening them. */
  selection?: { on: boolean; picked: ReadonlySet<string>; toggle: (key: string) => void };
  /** How many new chapters a title has (shown as a badge on the cover). */
  news?: (s: Series) => number | undefined;
};

/** Cover grid for any list of titles. Titles with saved chapters get a badge. */
export function SeriesGrid({ data, onRefresh, refreshing, onEnd, loadingMore, header, empty, sub, onLongPress, selection, news }: Props) {
  const t = useTheme();

  return (
    <FlatList
      data={data}
      keyExtractor={(s) => s.key}
      numColumns={COLUMNS}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      contentContainerStyle={styles.list}
      columnWrapperStyle={styles.row}
      onEndReached={onEnd}
      onEndReachedThreshold={0.6}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.accent} /> : undefined
      }
      extraData={selection?.picked}
      renderItem={({ item }) => (
        <SeriesCell item={item} line={sub?.(item)} onLongPress={onLongPress} selection={selection} news={news?.(item)} />
      )}
      ListFooterComponent={
        loadingMore ? <ActivityIndicator color={t.accent} style={{ margin: 20 }} /> : <View style={{ height: 24 }} />
      }
    />
  );
}

type CellProps = Pick<Props, 'onLongPress' | 'selection'> & { item: Series; line?: string; news?: number };

/** One title: cover (with its saved-chapters and new-chapters badges), name and an optional line below. */
export function SeriesCell({ item, line, onLongPress, selection, news }: CellProps) {
  const t = useTheme();
  const { getDownloaded } = useDownloads();
  const saved = getDownloaded(item.key)?.chapters.length ?? 0;
  const picking = !!selection?.on;
  const picked = picking && selection!.picked.has(item.key);
  return (
    <Pressable
      style={[styles.cell, picking && !picked && { opacity: 0.6 }]}
      onPress={() => (picking ? selection!.toggle(item.key) : openSeries(item))}
      onLongPress={onLongPress && !picking ? () => onLongPress(item.key) : undefined}
    >
      <View>
        <Cover series={item} style={styles.cover} />
        {picking ? (
          <View style={[styles.check, { backgroundColor: picked ? t.accent : 'rgba(0,0,0,0.45)', borderColor: '#fff' }]}>
            {picked ? <Ionicons name="checkmark" size={14} color="#fff" /> : null}
          </View>
        ) : news ? (
          <View style={[styles.news, { backgroundColor: t.danger }]}>
            <Text style={styles.badgeText}>{news > 99 ? '99+' : news} NEW</Text>
          </View>
        ) : null}
        {saved && !picking ? (
          <View style={[styles.badge, { backgroundColor: t.accent }]}>
            <Ionicons name="download" size={11} color="#fff" />
            <Text style={styles.badgeText}>{saved}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={2} style={[styles.title, { color: t.text }]}>
        {item.title}
      </Text>
      {line ? (
        <Text numberOfLines={1} style={[styles.sub, { color: t.sub }]}>
          {line}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** A small grid that is not a list of its own, for use inside another list's header. Rows of COLUMNS. */
export function StaticGrid({ data, sub, news, onLongPress }: Pick<Props, 'data' | 'sub' | 'news' | 'onLongPress'>) {
  const rows: Series[][] = [];
  for (let i = 0; i < data.length; i += COLUMNS) rows.push(data.slice(i, i + COLUMNS));
  return (
    <View>
      {rows.map((row) => (
        <View key={row[0].key} style={[styles.row, { flexDirection: 'row' }]}>
          {row.map((item) => (
            <SeriesCell key={item.key} item={item} line={sub?.(item)} news={news?.(item)} onLongPress={onLongPress} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: 12, paddingTop: 8 },
  row: { gap: 10, marginBottom: 14 },
  // Keeps a last row with fewer than COLUMNS items from stretching.
  cell: { flex: 1 / COLUMNS, maxWidth: `${100 / COLUMNS}%` },
  cover: { width: '100%', aspectRatio: 0.72 },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  check: {
    position: 'absolute',
    top: 6,
    left: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  news: { position: 'absolute', top: 6, left: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  title: { marginTop: 6, fontSize: 14, fontWeight: '500', lineHeight: 18 },
  sub: { marginTop: 2, fontSize: 12 },
});
