import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Icon, PressScale, type IconName } from '@/components/ui';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees, orderTotal } from '@/lib/format';
import { useI18n, type TKey } from '@/lib/i18n';
import type { AppOrder, OrderStatus } from '@/lib/supabase';

const STEP: Partial<Record<OrderStatus, number>> = { placed: 1, quoted: 2, confirmed: 2, ready: 3, out_for_delivery: 3 };
const ICON: Partial<Record<OrderStatus, IconName>> = {
  placed: 'hourglass',
  quoted: 'pricetag',
  confirmed: 'cube',
  ready: 'storefront',
  out_for_delivery: 'bicycle',
};

/** One segment of the progress bar; filled segments sweep in one after another. */
function Segment({ filled, index }: { filled: boolean; index: number }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const fill = useSharedValue(reduced && filled ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      fill.set(filled ? 1 : 0);
      return;
    }
    fill.set(withDelay(150 + index * 160, withTiming(filled ? 1 : 0, { duration: 420, easing: Easing.out(Easing.cubic) })));
  }, [filled, index, fill, reduced]);
  const style = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }));
  return (
    <View style={[styles.segment, { backgroundColor: 'rgba(15,16,18,0.2)' }]}>
      <Animated.View style={[styles.segment, { backgroundColor: theme.onPrimary }, style]} />
    </View>
  );
}

/** Small dark dot that keeps pulsing while the order is live. */
function LiveDot() {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    pulse.set(withRepeat(withSequence(withTiming(0.25, { duration: 700 }), withTiming(1, { duration: 700 })), -1));
  }, [pulse, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return <Animated.View style={[styles.dot, { backgroundColor: theme.onPrimary }, style]} />;
}

/** The lime card at the top of Home for an order that is still in progress. */
export function LiveOrderCard({ order }: { order: AppOrder }) {
  const theme = useTheme();
  const { t } = useI18n();
  const total = orderTotal(order);
  const count = order.items?.length ?? 0;
  const step = STEP[order.status] ?? 1;
  const summary = [
    total != null
      ? t(order.payment_status === 'paid' ? 'home.paid' : 'home.total', { amount: formatRupees(total) })
      : t('home.waitingPrice'),
    count ? t('medicineCount', { count }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const titleKey: TKey = ICON[order.status] ? (`live.${order.status}` as TKey) : 'live.inProgress';

  return (
    <PressScale
      accessibilityRole="button"
      scaleTo={0.98}
      onPress={() => router.push({ pathname: '/order/[id]', params: { id: order.id } })}
      style={[styles.card, { backgroundColor: theme.primary }]}>
      <View style={styles.row}>
        <View style={styles.row}>
          <LiveDot />
          <ThemedText type="smallBold" style={{ color: theme.onPrimary }}>
            {t('home.live', { no: order.order_no })}
          </ThemedText>
        </View>
        <View style={styles.row}>
          <Icon name={order.fulfilment === 'delivery' ? 'bicycle-outline' : 'storefront-outline'} size={16} color={theme.onPrimary} />
          <ThemedText type="smallBold" style={{ color: theme.onPrimary }}>
            {t(order.fulfilment === 'delivery' ? 'home.delivery' : 'home.pickup')}
          </ThemedText>
        </View>
      </View>
      <View style={[styles.row, { alignItems: 'flex-end', gap: 12 }]}>
        <ThemedText type="hero" style={{ color: theme.onPrimary, fontSize: 34, lineHeight: 38, flex: 1 }}>
          {t(titleKey)}
        </ThemedText>
        <View style={[styles.badge, { backgroundColor: theme.onPrimary }]}>
          <Icon name={ICON[order.status] ?? 'time'} size={24} color={theme.primary} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {[1, 2, 3, 4].map((n) => (
          <Segment key={n} index={n} filled={n <= step} />
        ))}
      </View>
      <ThemedText type="small" style={{ color: theme.onPrimary }}>
        {summary}
      </ThemedText>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.xl, padding: 20, gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  segment: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badge: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
