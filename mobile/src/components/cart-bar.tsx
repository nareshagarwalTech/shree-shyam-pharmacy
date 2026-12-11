import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';

/** Sticky "n items · Review order" bar shown on browsing screens. */
export function CartBar() {
  const theme = useTheme();
  const { lines } = useCart();
  const count = lines.reduce((n, l) => n + l.qty, 0);
  if (count === 0) return null;
  return (
    <View style={[styles.bar, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <ThemedText type="smallBold" style={{ flex: 1 }}>
        {count} item{count === 1 ? '' : 's'} in your order
      </ThemedText>
      <Button title="Review order" onPress={() => router.navigate('/')} style={{ minHeight: 42 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: 16,
    padding: Spacing.two,
    paddingLeft: Spacing.three,
  },
});
