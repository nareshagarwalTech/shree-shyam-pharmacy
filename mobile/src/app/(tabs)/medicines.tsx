import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, TextInput, View } from 'react-native';

import { CartBar } from '@/components/cart-bar';
import { MedicineRow } from '@/components/medicine-row';
import { ThemedText } from '@/components/themed-text';
import { Appear, Chip, EmptyState, ErrorText, Heading, Icon, Screen } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { useMedicineSearch } from '@/lib/medicines';
import { useT } from '@/lib/i18n';

const SUGGESTIONS = ['Paracetamol', 'Pantoprazole', 'Cetirizine', 'Metformin', 'Thyroxine', 'Vitamin'];

export default function MedicinesScreen() {
  const theme = useTheme();
  const t = useT();
  const [query, setQuery] = useState('');
  const { results, loading, error } = useMedicineSearch(query);
  const { lines, add } = useCart();
  const inCart = new Set(lines.map((l) => l.key));

  return (
    <Screen>
      <Heading kicker={t('search.kicker')} title={t('search.title')} />
      <View style={[styles.search, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
        <Icon name="search" color={theme.textSecondary} />
        <TextInput
          accessibilityLabel={t('home.searchA11y')}
          placeholder={t('search.placeholder')}
          placeholderTextColor="#6B6E75"
          selectionColor={theme.primary}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={[styles.input, { color: theme.text }]}
        />
        {loading ? <ActivityIndicator size="small" color={theme.primary} /> : null}
      </View>

      {query.trim().length < 2 ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="small" themeColor="textSecondary">
            {t('search.popular')}
          </ThemedText>
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} icon="trending-up" onPress={() => setQuery(s)} />
            ))}
          </View>
          <EmptyState icon="help-buoy" title={t('search.cantFind')} body={t('search.cantFindHint')} />
        </View>
      ) : null}

      <ErrorText>{error}</ErrorText>
      {!loading && query.trim().length >= 2 && results.length === 0 && !error ? (
        <EmptyState icon="search-outline" title={t('search.noMatches', { q: query.trim() })} body={t('search.noMatchesHint')} />
      ) : null}

      {results.map((m, i) => (
        <Appear key={m.id} index={i}>
          <MedicineRow medicine={m} inCart={inCart.has(m.id)} onAdd={() => add(m)} />
        </Appear>
      ))}

      <CartBar />
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 18,
    minHeight: 56,
  },
  // No browser focus ring inside the pill on web; the pill itself is the field.
  input: { flex: 1, fontSize: 16, paddingVertical: 14, fontFamily: Type.body, ...(Platform.OS === 'web' ? { outlineWidth: 0 } : null) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
