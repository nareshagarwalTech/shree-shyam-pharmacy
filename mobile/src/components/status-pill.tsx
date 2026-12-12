import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Icon, type IconName } from '@/components/ui';
import { statusLabel } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { OrderStatus } from '@/lib/supabase';

const TONE: Record<OrderStatus, { bg: string; fg: string; icon: IconName }> = {
  placed: { bg: '#2A1C17', fg: '#FF8A65', icon: 'hourglass-outline' },
  quoted: { bg: '#C6F432', fg: '#0F1012', icon: 'pricetag' },
  confirmed: { bg: '#232517', fg: '#C6F432', icon: 'cube-outline' },
  ready: { bg: '#232517', fg: '#C6F432', icon: 'storefront-outline' },
  out_for_delivery: { bg: '#C6F432', fg: '#0F1012', icon: 'bicycle' },
  completed: { bg: '#232529', fg: '#A3A6AD', icon: 'checkmark-done' },
  cancelled: { bg: '#3A1A1A', fg: '#FF9C9C', icon: 'close-circle-outline' },
};

export function StatusPill({ status }: { status: OrderStatus }) {
  useI18n(); // re-render when the language changes
  const t = TONE[status];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <Icon name={t.icon} size={13} color={t.fg} />
      <ThemedText type="smallBold" style={{ color: t.fg, fontSize: 12 }}>
        {statusLabel(status)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
});
