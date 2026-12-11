import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { STATUS_LABEL } from '@/lib/format';
import type { OrderStatus } from '@/lib/supabase';

const TONE: Record<OrderStatus, { bg: string; fg: string }> = {
  placed: { bg: '#2A1C17', fg: '#FF8A65' },
  quoted: { bg: '#C6F432', fg: '#0F1012' },
  confirmed: { bg: '#232517', fg: '#C6F432' },
  ready: { bg: '#232517', fg: '#C6F432' },
  out_for_delivery: { bg: '#C6F432', fg: '#0F1012' },
  completed: { bg: '#232529', fg: '#A3A6AD' },
  cancelled: { bg: '#3A1A1A', fg: '#FF9C9C' },
};

export function StatusPill({ status }: { status: OrderStatus }) {
  const t = TONE[status];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <ThemedText type="smallBold" style={{ color: t.fg, fontSize: 12 }}>
        {STATUS_LABEL[status]}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
});
