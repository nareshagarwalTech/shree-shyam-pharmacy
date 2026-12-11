import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { StatusPill } from '@/components/status-pill';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Heading, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { formatDateTime, formatRupees, orderTotal } from '@/lib/format';
import { useMyOrders } from '@/lib/orders';

export default function OrdersScreen() {
  const { orders, loading, error, reload } = useMyOrders();

  return (
    <Screen onRefresh={reload} refreshing={loading && orders.length > 0}>
      <Heading kicker="History" title="Orders" />
      <ErrorText>{error}</ErrorText>

      {!loading && orders.length === 0 ? (
        <Card>
          <ThemedText>No orders yet.</ThemedText>
          <Button title="Place your first order" onPress={() => router.navigate('/')} />
        </Card>
      ) : null}

      {orders.map((o) => {
        const total = orderTotal(o);
        const preview =
          (o.items?.length ? o.items.map((it) => it.name).join(', ') : '') ||
          o.items_text?.split('\n')[0] ||
          `${o.prescription_paths.length} prescription photo${o.prescription_paths.length === 1 ? '' : 's'}`;
        return (
          <Pressable
            key={o.id}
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
          </Pressable>
        );
      })}
    </Screen>
  );
}
