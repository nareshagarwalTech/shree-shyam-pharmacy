import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { StatusPill } from '@/components/status-pill';
import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, ErrorText, Field, MainAction, Screen } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime, formatRupees, orderTotal, PAYMENT_LABEL } from '@/lib/format';
import { useOrder } from '@/lib/orders';
import { signedPrescriptionUrls } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import { supabase, type AppOrder } from '@/lib/supabase';
import { openUpiApp } from '@/lib/upi';
import { openWhatsApp } from '@/lib/whatsapp';

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const settings = useAppSettings();
  const { order, setOrder, loading, reload } = useOrder(id);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const paths = order?.prescription_paths.join('|');
  useEffect(() => {
    if (!order) return;
    signedPrescriptionUrls(order.prescription_paths).then(setPhotoUrls);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths]);

  if (loading && !order) {
    return (
      <Screen tabs={false}>
        <ActivityIndicator />
      </Screen>
    );
  }
  if (!order) {
    return (
      <Screen tabs={false}>
        <ThemedText>Order not found.</ThemedText>
      </Screen>
    );
  }

  const total = orderTotal(order);
  const canCancel = (order.status === 'placed' || order.status === 'quoted') && order.payment_status === 'unpaid';
  const awaitingUpi =
    order.payment_method === 'upi' &&
    order.payment_status === 'unpaid' &&
    total != null &&
    !['cancelled', 'completed'].includes(order.status);
  const upiId = settings?.upi_id ?? null;

  async function run(label: string, fn: string, args: Record<string, unknown>) {
    setBusy(label);
    setError(null);
    const { data, error: err } = await supabase.rpc(fn, args).single();
    setBusy(null);
    if (err) setError(err.message);
    else setOrder(data as AppOrder);
  }

  async function payNow() {
    if (!upiId || total == null || !order) return;
    setNotice(null);
    const opened = await openUpiApp({
      upiId,
      payeeName: settings?.upi_payee_name ?? BRAND.pharmacyName,
      amount: total,
      orderNo: order.order_no,
    });
    if (!opened) {
      setNotice(`No UPI app found. Pay ${formatRupees(total)} to ${upiId} from any UPI app, then enter the reference below.`);
    }
  }

  return (
    <Screen onRefresh={reload} refreshing={loading} tabs={false}>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <ThemedText type="label" themeColor="primary">
            {total != null && order.status === 'quoted' ? 'Price ready' : `Order #${order.order_no}`}
          </ThemedText>
          <StatusPill status={order.status} />
        </View>
        <ThemedText type="hero" style={{ fontSize: total != null ? 52 : 36, lineHeight: total != null ? 56 : 40 }}>
          {total != null ? formatRupees(total) : 'Being checked'}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {Number(order.delivery_fee ?? 0) > 0 ? `incl. ${formatRupees(order.delivery_fee)} delivery · ` : ''}
          Placed {formatDateTime(order.created_at)} · {order.fulfilment === 'delivery' ? 'Home delivery' : 'Store pickup'}
        </ThemedText>
      </View>

      {order.status === 'placed' ? (
        <Card tone="hint">
          <ThemedText type="smallBold" themeColor="primaryText">
            The pharmacist is checking your order.
          </ThemedText>
          <ThemedText type="small" themeColor="primaryText">
            You&apos;ll see the price here once it&apos;s ready. Pull down to refresh.
          </ThemedText>
        </Card>
      ) : null}

      {total != null ? (
        <Card>
          <ThemedText type="subtitle">Price</ThemedText>
          <Row label="Medicines" value={formatRupees(order.quoted_amount)} />
          {Number(order.delivery_fee ?? 0) > 0 ? <Row label="Delivery" value={formatRupees(order.delivery_fee)} /> : null}
          <Row label="Total" value={formatRupees(total)} bold />
          <Row label="Payment" value={`${order.payment_method === 'upi' ? 'UPI' : 'Cash'} · ${PAYMENT_LABEL[order.payment_status]}`} />
        </Card>
      ) : null}

      {order.staff_note ? (
        <Card tone="hint">
          <ThemedText type="small" themeColor="primaryText">
            {order.staff_note}
          </ThemedText>
        </Card>
      ) : null}

      {awaitingUpi ? (
        <Card>
          <ThemedText type="subtitle">Pay by UPI</ThemedText>
          {upiId ? (
            <>
              <MainAction title={`Pay ${formatRupees(total)}`} onPress={payNow} />
              <View style={styles.upiRow}>
                <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
                  UPI ID: {upiId}
                </ThemedText>
                <Button
                  title="Copy"
                  variant="secondary"
                  style={{ minHeight: 36 }}
                  onPress={() => Clipboard.setStringAsync(upiId).then(() => setNotice('UPI ID copied.'))}
                />
              </View>
              {notice ? <ThemedText type="small">{notice}</ThemedText> : null}
              <Field
                label="UPI reference number (UTR)"
                hint="After paying, copy the 12-digit reference from your UPI app so we can match your payment."
                keyboardType="number-pad"
                value={utr}
                onChangeText={setUtr}
                maxLength={22}
              />
              <Button
                title="I've paid"
                variant="secondary"
                disabled={utr.trim().length < 6}
                loading={busy === 'claim'}
                onPress={() => run('claim', 'app_claim_payment', { p_order_id: order.id, p_upi_ref: utr })}
              />
            </>
          ) : (
            <ThemedText type="small">UPI payments are being set up. Please pay at the store or ask us on WhatsApp.</ThemedText>
          )}
        </Card>
      ) : null}

      {order.status === 'quoted' && order.payment_method === 'cash' ? (
        <MainAction
          title={`Confirm ${formatRupees(total)}`}
          loading={busy === 'accept'}
          onPress={() => run('accept', 'app_accept_quote', { p_order_id: order.id })}
        />
      ) : null}

      <Card>
        <ThemedText type="subtitle">What you sent</ThemedText>
        {order.items?.map((it, i) => (
          <View key={`${it.medicine_id ?? it.name}-${i}`} style={styles.row}>
            <ThemedText>
              {it.name} <ThemedText themeColor="textSecondary">× {it.qty}</ThemedText>
            </ThemedText>
            {it.rx_required ? <Badge label="Rx" tone="rx" /> : null}
          </View>
        ))}
        {order.items_text ? <ThemedText>{order.items_text}</ThemedText> : null}
        {photoUrls.length > 0 ? (
          <View style={styles.photoRow}>
            {photoUrls.map((u) => (
              <Image key={u} source={{ uri: u }} style={[styles.photo, { borderColor: theme.border }]} contentFit="cover" />
            ))}
          </View>
        ) : null}
        {order.customer_note ? (
          <ThemedText type="small" themeColor="textSecondary">
            Note: {order.customer_note}
          </ThemedText>
        ) : null}
        {order.delivery_address ? (
          <ThemedText type="small" themeColor="textSecondary">
            Deliver to: {order.delivery_address}
          </ThemedText>
        ) : null}
        {order.cancel_reason ? (
          <ThemedText type="small" themeColor="danger">
            {order.cancel_reason}
          </ThemedText>
        ) : null}
      </Card>

      <ErrorText>{error}</ErrorText>

      <Button
        title="Ask about this order on WhatsApp"
        variant="secondary"
        onPress={() =>
          openWhatsApp(settings?.store_phone ?? BRAND.pharmacyPhone, `Hello, I have a question about my order #${order.order_no}.`)
        }
      />
      {canCancel ? (
        <Button
          title="Cancel order"
          variant="danger"
          loading={busy === 'cancel'}
          onPress={() => run('cancel', 'app_cancel_order', { p_order_id: order.id })}
        />
      ) : null}
    </Screen>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <ThemedText type={bold ? 'smallBold' : 'small'} themeColor={bold ? 'text' : 'textSecondary'}>
        {label}
      </ThemedText>
      <ThemedText type={bold ? 'smallBold' : 'small'}>{value}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  upiRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  photo: { width: 96, height: 128, borderRadius: Radius.sm, borderWidth: 1 },
});
