import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { STATUS_LABEL } from '@/lib/format';
import type { OrderStatus } from '@/lib/supabase';

const TONE: Record<OrderStatus, { bg: string; fg: string }> = {
  placed: { bg: '#fef3c7', fg: '#92400e' },
  quoted: { bg: '#dbeafe', fg: '#1e40af' },
  confirmed: { bg: '#d1fae5', fg: '#065f46' },
  ready: { bg: '#d1fae5', fg: '#065f46' },
  out_for_delivery: { bg: '#e0e7ff', fg: '#3730a3' },
  completed: { bg: '#f1f5f9', fg: '#334155' },
  cancelled: { bg: '#fee2e2', fg: '#991b1b' },
};

export function StatusPill({ status }: { status: OrderStatus }) {
  const t = TONE[status];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <ThemedText type="smallBold" style={{ color: t.fg }}>
        {STATUS_LABEL[status]}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
});
