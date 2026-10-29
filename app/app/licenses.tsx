import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LinkChip, openLink } from '../src/components/LinkChip';
import { LICENCE_SECTIONS, licenceText } from '../src/licenses/data';
import { useTheme } from '../src/theme/useTheme';
import type { LicenceEntry } from '../scripts/licenses';

const TOTAL = LICENCE_SECTIONS.reduce((n, s) => n + s.entries.length, 0);
const idOf = (e: LicenceEntry) => `${e.name}@${e.version}`;

/**
 * Open-source licences (Task 21b, S11), reached from About: the native Android
 * libraries first, then every npm package, each with its own licence text.
 */
export default function LicensesScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return LICENCE_SECTIONS.map((s) => ({
      key: s.key,
      title: t(`licenses.${s.key}`),
      data: q === '' ? s.entries : s.entries.filter((e) => e.name.toLowerCase().includes(q)),
    })).filter((s) => s.data.length > 0);
  }, [query, t]);

  const muted = { color: colors.muted };
  return (
    // The stack header handles the top inset, so no SafeAreaView here.
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Stack.Screen options={{ headerShown: true, title: t('licenses.title') }} />
      <SectionList
        sections={sections}
        keyExtractor={idOf}
        keyboardShouldPersistTaps="handled"
        // Clear of the navigation bar, which shows the screen under it since Task 16 F2.
        contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
        ListHeaderComponent={
          <View>
            <TextInput
              accessibilityLabel={t('licenses.search')}
              placeholder={t('licenses.search')}
              placeholderTextColor={colors.muted}
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              autoCapitalize="none"
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface2,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
            />
            <Text style={[styles.count, muted]}>{t('licenses.count', { n: TOTAL })}</Text>
          </View>
        }
        ListEmptyComponent={
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.text }]}>
            {t('licenses.noMatch', { query: query.trim() })}
          </Text>
        }
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
            {section.title}
          </Text>
        )}
        renderItem={({ item }) => {
          const id = idOf(item);
          const expanded = open === id;
          const text = expanded ? licenceText(item) : null;
          return (
            <View style={[styles.row, { borderColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('licenses.rowLabel', {
                  name: item.name,
                  version: item.version,
                  license: item.license,
                })}
                accessibilityState={{ expanded }}
                onPress={() => setOpen(expanded ? null : id)}
                style={styles.rowHead}
              >
                <Text style={[styles.name, { color: colors.text }]}>
                  {`${item.name} ${item.version}`}
                </Text>
                <Text style={[styles.license, muted]}>{item.license}</Text>
              </Pressable>
              {expanded ? (
                <View style={styles.detail}>
                  <Text selectable style={[styles.text, { color: colors.text }]}>
                    {text ?? t('licenses.noFile', { license: item.license })}
                  </Text>
                  {item.repository ? (
                    <View style={styles.chips}>
                      <LinkChip
                        label={t('licenses.source')}
                        onPress={() => {
                          setFailed(null);
                          openLink(item.repository as string, () => setFailed(id));
                        }}
                      />
                    </View>
                  ) : null}
                  {failed === id ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[styles.body, { color: colors.text }]}
                    >
                      {t('about.linkFailed')}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 16 },
  count: { fontSize: 14, marginTop: 8 },
  section: { fontSize: 17, fontWeight: '700', marginTop: 16, marginBottom: 4 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  rowHead: { minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  name: { fontSize: 15, fontWeight: '600' },
  license: { fontSize: 13, marginTop: 2 },
  detail: { paddingBottom: 12, gap: 8 },
  text: { fontSize: 12, lineHeight: 17, fontFamily: 'monospace' },
  chips: { flexDirection: 'row' },
  body: { fontSize: 15, lineHeight: 21, marginTop: 12 },
});
