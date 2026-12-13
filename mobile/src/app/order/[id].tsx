import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { StatusPill } from '@/components/status-pill';
import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, ErrorText, Field, Icon, MainAction, Screen, SectionTitle } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime, formatRupees, orderTotal, paymentLabel } from '@/lib/format';
import { OrderSteps } from '@/components/order-steps';
import { useOrder } from '@/lib/orders';
import { signedPrescriptionUrls } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import { supabase, type AppOrder, type EstimateItem } from '@/lib/supabase';
import { openUpiApp } from '@/lib/upi';
import { openWhatsApp } from '@/lib/whatsapp';
import { useT } from '@/lib/i18n';

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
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
        <ThemedText>{t('order.notFound')}</ThemedText>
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
      setNotice(t('order.noUpiApp', { amount: formatRupees(total), id: upiId }));
    }
  }

  return (
    <Screen onRefresh={reload} refreshing={loading} tabs={false}>
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <ThemedText type="label" themeColor="primary">
            {total != null && order.status === 'quoted' ? t('live.quoted') : t('order.no', { no: order.order_no })}
          </ThemedText>
          <StatusPill status={order.status} />
        </View>
        <ThemedText type="hero" style={{ fontSize: total != null ? 52 : 36, lineHeight: total != null ? 56 : 40 }}>
          {total != null ? formatRupees(total) : t('order.beingChecked')}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {Number(order.delivery_fee ?? 0) > 0 ? t('order.inclDelivery', { amount: formatRupees(order.delivery_fee) }) : ''}
          {t('order.placedAt', { when: formatDateTime(order.created_at) })} ·{' '}
          {t(order.fulfilment === 'delivery' ? 'home.homeDelivery' : 'home.pickupAtStore')}
        </ThemedText>
      </View>

      <OrderSteps status={order.status} />

      {order.status === 'placed' ? (
        <Card tone="hint">
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon name="eye" size={18} color={theme.primary} />
            <ThemedText type="smallBold" themeColor="primaryText" style={{ flex: 1 }}>
              {t('order.checking')}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="primaryText">
            {t('order.checkingHint')}
          </ThemedText>
        </Card>
      ) : null}

      {order.coupon_code && total == null && order.status !== 'cancelled' ? (
        <Card tone="hint" style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Icon name="pricetag" size={18} color={theme.primary} />
          <ThemedText type="small" themeColor="primaryText" style={{ flex: 1 }}>
            {t('order.couponPending', { code: order.coupon_code })}
          </ThemedText>
        </Card>
      ) : null}

      {total != null ? (
        <Card>
          <SectionTitle icon="receipt" title={t('order.price')} />
          {order.estimate_items?.length ? <EstimateLines items={order.estimate_items} /> : null}
          <Row label={t('home.medicines')} value={formatRupees(order.quoted_amount)} />
          {order.coupon_code && Number(order.discount_amount ?? 0) > 0 ? (
            <Row label={t('order.discount', { code: order.coupon_code })} value={`− ${formatRupees(order.discount_amount)}`} accent />
          ) : null}
          {Number(order.delivery_fee ?? 0) > 0 ? <Row label={t('home.delivery')} value={formatRupees(order.delivery_fee)} /> : null}
          <Row label={t('order.total')} value={formatRupees(total)} bold />
          <Row
            label={t('home.payment')}
            value={`${order.payment_method === 'upi' ? 'UPI' : t('order.cash')} · ${paymentLabel(order.payment_status)}`}
          />
        </Card>
      ) : null}

      {order.staff_note ? (
        <Card tone="hint" style={{ flexDirection: 'row', gap: 10 }}>
          <Icon name="chatbubble-ellipses" size={18} color={theme.primary} />
          <ThemedText type="small" themeColor="primaryText" style={{ flex: 1 }}>
            {order.staff_note}
          </ThemedText>
        </Card>
      ) : null}

      {awaitingUpi ? (
        <Card>
          <SectionTitle icon="phone-portrait" title={t('order.payByUpi')} />
          {upiId ? (
            <>
              <MainAction title={t('order.pay', { amount: formatRupees(total) })} onPress={payNow} />
              <View style={styles.upiRow}>
                <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
                  {t('order.upiId', { id: upiId })}
                </ThemedText>
                <Button
                  title={t('order.copy')}
                  icon="copy-outline"
                  variant="secondary"
                  style={{ minHeight: 36 }}
                  onPress={() => Clipboard.setStringAsync(upiId).then(() => setNotice(t('order.copied')))}
                />
              </View>
              {notice ? <ThemedText type="small">{notice}</ThemedText> : null}
              <Field
                label={t('order.utr')}
                hint={t('order.utrHint')}
                keyboardType="number-pad"
                value={utr}
                onChangeText={setUtr}
                maxLength={22}
              />
              <Button
                title={t('order.paid')}
                icon="checkmark-circle-outline"
                variant="secondary"
                disabled={utr.trim().length < 6}
                loading={busy === 'claim'}
                onPress={() => run('claim', 'app_claim_payment', { p_order_id: order.id, p_upi_ref: utr })}
              />
            </>
          ) : (
            <ThemedText type="small">{t('order.upiSoon')}</ThemedText>
          )}
        </Card>
      ) : null}

      {order.status === 'quoted' && order.payment_method === 'cash' ? (
        <MainAction
          title={t('order.confirm', { amount: formatRupees(total) })}
          loading={busy === 'accept'}
          onPress={() => run('accept', 'app_accept_quote', { p_order_id: order.id })}
        />
      ) : null}

      <Card>
        <SectionTitle icon="paper-plane" title={t('order.sent')} />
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
            {t('order.note', { note: order.customer_note })}
          </ThemedText>
        ) : null}
        {order.delivery_address ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('order.deliverTo', { address: order.delivery_address })}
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
        title={t('chat.askOrder')}
        icon="chatbubbles-outline"
        onPress={() => router.push({ pathname: '/chat', params: { order: order.id, orderNo: String(order.order_no) } })}
      />
      <Button
        title={t('order.askWa')}
        icon="logo-whatsapp"
        variant="secondary"
        onPress={() =>
          openWhatsApp(settings?.store_phone ?? BRAND.pharmacyPhone, t('order.waText', { no: order.order_no }))
        }
      />
      {canCancel ? (
        <Button
          title={t('order.cancel')}
          icon="close-circle-outline"
          variant="danger"
          loading={busy === 'cancel'}
          onPress={() => run('cancel', 'app_cancel_order', { p_order_id: order.id })}
        />
      ) : null}
    </Screen>
  );
}

function EstimateLines({ items }: { items: EstimateItem[] }) {
  const t = useT();
  const theme = useTheme();
  const missing = items.filter((it) => !it.available).length;
  return (
    <View style={[styles.lines, { borderColor: theme.border }]}>
      {items.map((it, i) => {
        const off = !it.available;
        return (
          <View key={`${it.name}-${i}`} style={styles.line}>
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText
                type="smallBold"
                themeColor={off ? 'textSecondary' : 'text'}
                style={off ? styles.struck : undefined}>
                {it.name}
                {it.pack_size ? ` · ${it.pack_size}` : ''}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {off ? t('est.unavailable') : t('est.qtyPrice', { qty: it.qty, price: formatRupees(it.unit_price) })}
              </ThemedText>
              {it.substitute_for ? (
                <ThemedText type="small" themeColor="primary">
                  {t('est.insteadOf', { name: it.substitute_for })}
                </ThemedText>
              ) : null}
              {it.note ? (
                <ThemedText type="small" themeColor="textSecondary">
                  {it.note}
                </ThemedText>
              ) : null}
            </View>
            <ThemedText type="small" themeColor={off ? 'textSecondary' : undefined} style={off ? styles.struck : undefined}>
              {formatRupees(it.qty * it.unit_price)}
            </ThemedText>
          </View>
        );
      })}
      {missing > 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t(missing === 1 ? 'est.missing_one' : 'est.missing_other', { count: missing })}
        </ThemedText>
      ) : null}
    </View>
  );
}

function Row({ label, value, bold, accent }: { label: string; value: string; bold?: boolean; accent?: boolean }) {
  return (
    <View style={styles.row}>
      <ThemedText type={bold ? 'smallBold' : 'small'} themeColor={accent ? 'primary' : bold ? 'text' : 'textSecondary'}>
        {label}
      </ThemedText>
      <ThemedText type={bold || accent ? 'smallBold' : 'small'} themeColor={accent ? 'primary' : undefined}>
        {value}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  lines: { gap: Spacing.two, paddingBottom: Spacing.two, marginBottom: Spacing.one, borderBottomWidth: 1 },
  line: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  struck: { textDecorationLine: 'line-through' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  upiRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  photo: { width: 96, height: 128, borderRadius: Radius.sm, borderWidth: 1 },
});
