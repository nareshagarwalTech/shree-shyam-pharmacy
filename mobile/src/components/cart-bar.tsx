import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import Animated, { SlideInDown, useReducedMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Icon, PressScale } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { useT } from '@/lib/i18n';

/** Sticky "n items · Review order" bar shown on browsing screens. */
export function CartBar() {
  const theme = useTheme();
  const { lines } = useCart();
  const t = useT();
  const reduced = useReducedMotion();
  const count = lines.reduce((n, l) => n + l.qty, 0);
  if (count === 0) return null;
  return (
    <Animated.View entering={reduced ? undefined : SlideInDown.springify().damping(16)}>
    <PressScale
      scaleTo={0.97}
      accessibilityRole="button"
      onPress={() => router.navigate('/')}
      style={[styles.bar, { backgroundColor: theme.primary }]}>
      <ThemedText style={{ flex: 1, color: theme.onPrimary, fontFamily: Type.display, fontSize: 17 }}>
        {t('cart.bar', { items: t('items', { count }) })}
      </ThemedText>
      <View style={[styles.disc, { backgroundColor: theme.onPrimary }]}>
        <Icon name="arrow-forward" size={20} color={theme.primary} />
      </View>
    </PressScale>
    </Animated.View>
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
