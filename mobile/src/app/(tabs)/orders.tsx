import { router } from 'expo-router';
import { View } from 'react-native';

import { StatusPill } from '@/components/status-pill';
import { ThemedText } from '@/components/themed-text';
import { Appear, Button, Card, EmptyState, ErrorText, Heading, PressScale, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { formatDateTime, formatRupees, orderTotal } from '@/lib/format';
import { useMyOrders } from '@/lib/orders';
import { useT } from '@/lib/i18n';

export default function OrdersScreen() {
  const t = useT();
  const { orders, loading, error, reload } = useMyOrders();

  return (
    <Screen onRefresh={reload} refreshing={loading && orders.length > 0}>
      <Heading kicker={t('orders.kicker')} title={t('tab.orders')} />
      <ErrorText>{error}</ErrorText>

      {!loading && orders.length === 0 ? (
        <EmptyState
          icon="receipt"
          title={t('orders.none')}
          action={<Button title={t('orders.first')} icon="add" onPress={() => router.navigate('/')} />}
        />
      ) : null}

      {orders.map((o, i) => {
        const total = orderTotal(o);
        const preview =
          (o.items?.length ? o.items.map((it) => it.name).join(', ') : '') ||
          o.items_text?.split('\n')[0] ||
          t('orders.rxPhotos', { count: o.prescription_paths.length });
        return (
          <Appear key={o.id} index={i}>
          <PressScale
            scaleTo={0.98}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/order/[id]', params: { id: o.id } })}>
            <Card>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two }}>
                <ThemedText type="subtitle" style={{ fontSize: 18 }}>
                  #{o.order_no}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {formatDateTime(o.created_at)}
                </ThemedText>
              </View>
              <StatusPill status={o.status} />
              <ThemedText numberOfLines={1} themeColor="textSecondary">
                {preview}
              </ThemedText>
              {total != null ? (
                <ThemedText type="subtitle" themeColor="primary">
                  {formatRupees(total)}
                </ThemedText>
              ) : null}
            </Card>
          </PressScale>
          </Appear>
        );
      })}
    </Screen>
  );
}
