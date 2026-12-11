import { useState } from 'react';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';

import { CartBar } from '@/components/cart-bar';
import { MedicineRow } from '@/components/medicine-row';
import { ThemedText } from '@/components/themed-text';
import { Card, Chip, ErrorText, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { useMedicineSearch } from '@/lib/medicines';

const SUGGESTIONS = ['Paracetamol', 'Pantoprazole', 'Cetirizine', 'Metformin', 'Thyroxine', 'Vitamin'];

export default function MedicinesScreen() {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const { results, loading, error } = useMedicineSearch(query);
  const { lines, add } = useCart();
  const inCart = new Set(lines.map((l) => l.key));

  return (
    <Screen>
      <ThemedText type="title">Find medicines</ThemedText>
      <View style={[styles.search, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
        <ThemedText themeColor="textSecondary" aria-hidden>
          ⌕
        </ThemedText>
        <TextInput
          accessibilityLabel="Search medicines"
          placeholder="Search by brand or salt, e.g. Dolo or paracetamol"
          placeholderTextColor={theme.textSecondary}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={[styles.input, { color: theme.text }]}
        />
        {loading ? <ActivityIndicator size="small" /> : null}
      </View>

      {query.trim().length < 2 ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="small" themeColor="textSecondary">
            Popular searches
          </ThemedText>
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} onPress={() => setQuery(s)} />
            ))}
          </View>
          <Card>
            <ThemedText type="smallBold">Can&apos;t find it?</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Type it on the Order tab or attach your prescription. The pharmacist will source it for you.
            </ThemedText>
          </Card>
        </View>
      ) : null}

      <ErrorText>{error}</ErrorText>
      {!loading && query.trim().length >= 2 && results.length === 0 && !error ? (
        <Card>
          <ThemedText>No matches for “{query.trim()}”.</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Try the salt name, or add it as a typed item on the Order tab.
          </ThemedText>
        </Card>
      ) : null}

      {results.map((m) => (
        <MedicineRow key={m.id} medicine={m} inCart={inCart.has(m.id)} onAdd={() => add(m)} />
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
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    minHeight: 50,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
