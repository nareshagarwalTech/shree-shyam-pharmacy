import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useI18n, type TKey } from '@/lib/i18n';
import type { OrderStatus } from '@/lib/supabase';

const STEPS: { key: TKey; icon: IconName }[] = [
  { key: 'order.step.placed', icon: 'receipt' },
  { key: 'order.step.priced', icon: 'pricetag' },
  { key: 'order.step.packed', icon: 'cube' },
  { key: 'order.step.done', icon: 'checkmark-done' },
];

const REACHED: Record<OrderStatus, number> = {
  placed: 0,
  quoted: 1,
  confirmed: 2,
  ready: 2,
  out_for_delivery: 2,
  completed: 3,
  cancelled: -1,
};

/** Each reached step pops in after the one before it. */
function StepDot({ icon, reached, current, index }: { icon: IconName; reached: boolean; current: boolean; index: number }) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const scale = useSharedValue(reduced ? 1 : 0.6);
  useEffect(() => {
    if (!reduced) scale.set(withDelay(index * 120, withSpring(1, { damping: 10, stiffness: 180 })));
  }, [index, reduced, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View
      style={[
        styles.dot,
        reached
          ? { backgroundColor: theme.primary, borderColor: theme.primary }
          : { backgroundColor: theme.backgroundElement, borderColor: theme.border },
        current && { borderColor: theme.text, borderWidth: 2 },
        style,
      ]}>
      <Icon name={icon} size={18} color={reached ? theme.onPrimary : theme.textSecondary} />
    </Animated.View>
  );
}

/** Placed → Priced → Packed → Done, with the reached part in lime. */
export function OrderSteps({ status }: { status: OrderStatus }) {
  const theme = useTheme();
  const { t } = useI18n();
  const reached = REACHED[status];
  if (reached < 0) return null;
  return (
    <View style={styles.row}>
      {STEPS.map((s, i) => (
        <View key={s.key} style={styles.step}>
          {i > 0 ? <View style={[styles.line, { backgroundColor: i <= reached ? theme.primary : theme.border }]} /> : null}
          <StepDot icon={s.icon} reached={i <= reached} current={i === reached} index={i} />
          <ThemedText
            type="small"
            numberOfLines={1}
            style={{ fontSize: 12, color: i <= reached ? theme.text : theme.textSecondary, textAlign: 'center' }}>
            {t(s.key)}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  dot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', top: 19, right: '50%', left: '-50%', marginHorizontal: 24, height: 2, borderRadius: 1 },
});
