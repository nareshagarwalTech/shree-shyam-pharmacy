import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Icon } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';

/** Sticky "n items · Review order" bar shown on browsing screens. */
export function CartBar() {
  const theme = useTheme();
  const { lines } = useCart();
  const count = lines.reduce((n, l) => n + l.qty, 0);
  if (count === 0) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.navigate('/')}
      style={[styles.bar, { backgroundColor: theme.primary }]}>
      <ThemedText style={{ flex: 1, color: theme.onPrimary, fontFamily: Type.display, fontSize: 17 }}>
        {count} item{count === 1 ? '' : 's'} · Review order
      </ThemedText>
      <View style={[styles.disc, { backgroundColor: theme.onPrimary }]}>
        <Icon name="arrow-forward" size={20} color={theme.primary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    height: 60,
    borderRadius: 30,
    paddingLeft: 22,
    paddingRight: 6,
  },
  disc: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
