import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import * as api from '../lib/api';
import { friendly } from '../lib/errors';
import { useTheme } from '../lib/theme';

const PATTERN = /^[A-Za-z0-9_.-]{3,20}$/;
const RULES = '3 to 20 letters, numbers, dots, dashes or underscores.';

/**
 * The name shown on your comments and chat messages. Without one, a made-up name ("Reader 1a2b3c") is shown,
 * so your email is never visible to others.
 */
export function UsernameCard() {
  const t = useTheme();
  // undefined = loading, null = none set.
  const [current, setCurrent] = useState<string | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .authed<{ username: string | null }>('/me')
      .then((me) => setCurrent(me.username ?? null))
      .catch(() => setFailed(true));
  }, []);

  const save = async (name: string | null) => {
    if (name !== null && !PATTERN.test(name)) return setError(`Use ${RULES}`);
    setBusy(true);
    setError(null);
    try {
      const res = await api.authed<{ username: string | null }>('/me/username', { method: 'PUT', body: { username: name } });
      setCurrent(res.username);
      setEditing(false);
    } catch (e) {
      setError(friendly(e));
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    setValue(current ?? '');
    setError(null);
    setEditing(true);
  };

  return (
    <View style={[styles.card, { backgroundColor: t.card }]}>
      <View style={styles.head}>
        <Ionicons name="at" size={22} color={t.accent} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: t.text }]}>Username</Text>
          <Text style={{ color: t.sub, fontSize: 12 }}>
            {failed
              ? "Couldn't load it right now."
              : current === undefined
                ? 'Loading…'
                : current
                  ? `Shown as ${current} on your comments and chat messages.`
                  : 'Not set: others see a made-up name. Your email is never shown.'}
          </Text>
        </View>
        {current === undefined && !failed ? (
          <ActivityIndicator color={t.accent} />
        ) : !editing && !failed ? (
          <Pressable hitSlop={10} onPress={start} accessibilityLabel={current ? 'Change username' : 'Set a username'}>
            <Text style={{ color: t.accent, fontWeight: '600' }}>{current ? 'Change' : 'Set'}</Text>
          </Pressable>
        ) : null}
      </View>

      {editing ? (
        <>
          <TextInput
            value={value}
            onChangeText={(v) => {
              setValue(v.replace(/\s/g, ''));
              setError(null);
            }}
            placeholder="e.g. night_reader"
            placeholderTextColor={t.sub}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            maxLength={20}
            returnKeyType="done"
            onSubmitEditing={() => save(value.trim())}
            style={[styles.input, { backgroundColor: t.bg, color: t.text }]}
          />
          <Text style={{ color: error ? t.danger : t.sub, fontSize: 12 }}>{error ?? RULES}</Text>
          <View style={styles.row}>
            {current ? (
              <Pressable
                disabled={busy}
                onPress={() =>
                  Alert.alert('Remove your username?', 'Others will see a made-up name again.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Remove', style: 'destructive', onPress: () => save(null) },
                  ])
                }
              >
                <Text style={{ color: t.danger }}>Remove</Text>
              </Pressable>
            ) : null}
            <View style={{ flex: 1 }} />
            <Pressable disabled={busy} onPress={() => setEditing(false)} hitSlop={8}>
              <Text style={{ color: t.sub, fontWeight: '600' }}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={busy || !value.trim() || value.trim() === current}
              onPress={() => save(value.trim())}
              style={[styles.save, { backgroundColor: t.accent, opacity: busy || !value.trim() || value.trim() === current ? 0.5 : 1 }]}
            >
              {busy ? <ActivityIndicator color="#fff" size="small" /> : <Text style={{ color: '#fff', fontWeight: '600' }}>Save</Text>}
            </Pressable>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: 12, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 15, fontWeight: '600' },
  input: { height: 46, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  save: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 18, minWidth: 70, alignItems: 'center' },
});
