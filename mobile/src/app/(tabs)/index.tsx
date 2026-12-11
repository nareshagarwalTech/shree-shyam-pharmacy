import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Badge,
  Button,
  Card,
  Chip,
  ErrorText,
  Field,
  IconButton,
  MainAction,
  Meter,
  Screen,
  Segmented,
  Stepper,
  Tile,
} from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';
import { formatRupees, orderTotal } from '@/lib/format';
import { fetchMedicine, medicinePrice } from '@/lib/medicines';
import { useMyOrders } from '@/lib/orders';
import { daysLeft, needsRefill, useReminders } from '@/lib/reminders';
import { formatDate, useHealthRecords } from '@/lib/records';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import { supabase, type AppOrder, type Fulfilment, type OrderStatus, type PaymentMethod, type Reminder } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

const MAX_PHOTOS = 4;

const LIVE_TITLE: Partial<Record<OrderStatus, string>> = {
  placed: 'Pharmacist checking',
  quoted: 'Price ready',
  confirmed: 'Being packed',
  ready: 'Ready for pickup',
  out_for_delivery: 'Out for delivery',
};
const LIVE_STEP: Partial<Record<OrderStatus, number>> = { placed: 1, quoted: 2, confirmed: 2, ready: 3, out_for_delivery: 3 };

function liveSummary(o: AppOrder): string {
  const total = orderTotal(o);
  const count = o.items?.length ?? 0;
  return [
    total != null ? `${o.payment_status === 'paid' ? 'Paid' : 'Total'} ${formatRupees(total)}` : 'Waiting for the price',
    count ? `${count} medicine${count === 1 ? '' : 's'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

export default function NewOrderScreen() {
  const theme = useTheme();
  const { session, profile } = useAuth();
  const settings = useAppSettings();
  const cart = useCart();
  const { records: savedRx } = useHealthRecords('prescription');
  const { orders, reload: reloadOrders } = useMyOrders();
  const { reminders } = useReminders();
  const live = orders.find((o) => o.status !== 'completed' && o.status !== 'cancelled');
  const lowStock = reminders
    .filter((r) => r.active && daysLeft(r) != null && (needsRefill(r) || (daysLeft(r) ?? 99) <= 14))
    .slice(0, 3);

  async function refill(r: Reminder) {
    const med = r.medicine_id ? await fetchMedicine(r.medicine_id) : null;
    cart.add(med, r.medicine_name);
  }

  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [items, setItems] = useState('');
  const [fulfilment, setFulfilment] = useState<Fulfilment>('pickup');
  const [payment, setPayment] = useState<PaymentMethod>('upi');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addPhoto(source: 'camera' | 'library') {
    setError(null);
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError(`Please allow ${source === 'camera' ? 'camera' : 'photo'} access in Settings to attach a prescription.`);
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
    const result =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({
            ...opts,
            allowsMultipleSelection: true,
            selectionLimit: MAX_PHOTOS - photos.length,
          });
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType }));
    setPhotos((prev) => [...prev, ...picked].slice(0, MAX_PHOTOS));
  }

  async function placeOrder() {
    if (!session) return;
    setError(null);
    const hasPrescription = photos.length > 0 || cart.records.length > 0;
    if (!hasPrescription && items.trim().length === 0 && cart.lines.length === 0) {
      setError('Add medicines, a prescription photo, or type what you need.');
      return;
    }
    if (cart.needsPrescription && !hasPrescription) {
      const names = cart.lines.filter((l) => l.medicine?.rx_required).map((l) => l.name).join(', ');
      setError(`A prescription is needed for ${names}. Take a photo or pick a saved one.`);
      return;
    }
    if (fulfilment === 'delivery' && address.trim().length < 8) {
      setError('Please enter a delivery address.');
      return;
    }
    setBusy(true);
    try {
      const uploaded = await uploadPrescriptions(session.user.id, photos);
      const paths = [...uploaded, ...cart.records.flatMap((r) => r.file_paths)];
      const { data, error: err } = await supabase
        .rpc('app_place_order', {
          p_items_text: items,
          p_prescription_paths: paths,
          p_fulfilment: fulfilment,
          p_payment_method: payment,
          p_delivery_address: fulfilment === 'delivery' ? address : null,
          p_customer_note: note,
          p_items: cart.lines.map((l) => ({ medicine_id: l.medicine?.id ?? null, name: l.name, qty: l.qty })),
        })
        .single();
      if (err) throw new Error(err.message);
      const order = data as AppOrder;
      setPhotos([]);
      cart.clear();
      setItems('');
      setNote('');
      router.push({ pathname: '/order/[id]', params: { id: order.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const closed = settings && !settings.ordering_open;

  return (
    <Screen onRefresh={reloadOrders} refreshing={false}>
      <View style={styles.header}>
        <ThemedText style={styles.wordmark}>
          {BRAND.displayName.toLowerCase()}
          <ThemedText style={[styles.wordmark, { color: theme.primary }]}>.</ThemedText>
        </ThemedText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <IconButton icon="search" label="Search medicines" onPress={() => router.navigate('/medicines')} />
          <IconButton label="Account" onPress={() => router.push('/account')}>
            <ThemedText type="smallBold">{(profile?.name ?? '?').trim().slice(0, 1).toUpperCase()}</ThemedText>
          </IconButton>
        </View>
      </View>

      {live ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/order/[id]', params: { id: live.id } })}>
          <Card tone="accent" style={{ borderRadius: Radius.xl, padding: 20, gap: 14 }}>
            <View style={styles.spread}>
              <ThemedText type="smallBold" style={{ color: theme.onPrimary }}>
                Order #{live.order_no} · live
              </ThemedText>
              <ThemedText type="smallBold" style={{ color: theme.onPrimary }}>
                {live.fulfilment === 'delivery' ? 'Delivery' : 'Pickup'}
              </ThemedText>
            </View>
            <ThemedText type="hero" style={{ color: theme.onPrimary, fontSize: 34, lineHeight: 36 }}>
              {LIVE_TITLE[live.status] ?? 'In progress'}
            </ThemedText>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[1, 2, 3, 4].map((n) => (
                <View
                  key={n}
                  style={[styles.step, { backgroundColor: n <= (LIVE_STEP[live.status] ?? 1) ? theme.onPrimary : 'rgba(15,16,18,0.2)' }]}
                />
              ))}
            </View>
            <ThemedText type="small" style={{ color: theme.onPrimary }}>
              {liveSummary(live)}
            </ThemedText>
          </Card>
        </Pressable>
      ) : (
        <View style={{ gap: 4 }}>
          <ThemedText type="small" themeColor="textSecondary">
            Namaste{profile?.name ? `, ${profile.name.split(' ')[0]}` : ''}
          </ThemedText>
          <ThemedText type="title">What do you need today?</ThemedText>
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Tile light icon="camera-outline" title="Scan Rx" onPress={() => addPhoto('camera')} />
        <Tile icon="search-outline" title="Find medicine" onPress={() => router.navigate('/medicines')} />
      </View>

      {lowStock.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          <View style={styles.spread}>
            <ThemedText type="subtitle">Running low</ThemedText>
            <Pressable accessibilityRole="link" onPress={() => router.navigate('/reminders')}>
              <ThemedText type="linkPrimary">All refills</ThemedText>
            </Pressable>
          </View>
          <Card style={{ paddingVertical: 4, gap: 0 }}>
            {lowStock.map((r, i) => {
              const left = daysLeft(r) ?? 0;
              const low = left <= r.refill_alert_days;
              return (
                <View
                  key={r.id}
                  style={[styles.lowRow, i < lowStock.length - 1 && { borderBottomWidth: 1, borderColor: theme.border }]}>
                  <View style={{ flex: 1 }}>
                    <ThemedText type="smallBold" style={{ fontSize: 15 }}>
                      {r.medicine_name}
                    </ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 12 }}>
                      {left} day{left === 1 ? '' : 's'} left
                    </ThemedText>
                  </View>
                  <Meter fraction={left / 30} low={low} />
                  <Button
                    title="Refill"
                    variant={low ? 'primary' : 'secondary'}
                    onPress={() => refill(r)}
                    style={{ minHeight: 36, paddingHorizontal: 14 }}
                  />
                </View>
              );
            })}
          </Card>
        </View>
      ) : null}

      <ThemedText type="subtitle" style={{ marginTop: Spacing.two }}>
        Your order
      </ThemedText>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <ThemedText type="subtitle">Medicines</ThemedText>
          <Button title="Add" icon="add" variant="ghost" onPress={() => router.navigate('/medicines')} style={{ minHeight: 36, paddingHorizontal: 8 }} />
        </View>
        {cart.lines.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Search by brand or salt, or just send a prescription below.
          </ThemedText>
        ) : (
          cart.lines.map((l) => {
            const price = l.medicine ? medicinePrice(l.medicine) : null;
            return (
              <View key={l.key} style={styles.line}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' }}>
                    <ThemedText type="smallBold">{l.name}</ThemedText>
                    {l.medicine?.rx_required ? <Badge label="Rx" tone="rx" /> : null}
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {[l.medicine?.pack_size, price != null ? `${formatRupees(price)} each` : null].filter(Boolean).join(' · ')}
                  </ThemedText>
                </View>
                <Stepper value={l.qty} onChange={(q) => cart.setQty(l.key, q)} />
              </View>
            );
          })
        )}
        {cart.lines.length > 0 && cart.lines.some((l) => l.medicine) ? (
          <ThemedText type="small" themeColor="textSecondary">
            Estimated{' '}
            {formatRupees(cart.lines.reduce((sum, l) => sum + (l.medicine ? (medicinePrice(l.medicine) ?? 0) * l.qty : 0), 0))}
            . The pharmacist confirms the final price.
          </ThemedText>
        ) : null}
      </Card>

      {closed ? (
        <Card tone="warn">
          <ThemedText type="smallBold">Online ordering is paused right now.</ThemedText>
          <Button
            title="Message us on WhatsApp"
            variant="secondary"
            onPress={() => openWhatsApp(settings?.store_phone ?? BRAND.pharmacyPhone, 'Hello, I want to order medicines.')}
          />
        </Card>
      ) : null}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' }}>
          <ThemedText type="subtitle">Prescription</ThemedText>
          {cart.needsPrescription ? <Badge label="Needed for Rx items" tone="rx" /> : null}
        </View>
        {savedRx.length > 0 ? (
          <View style={{ gap: Spacing.one }}>
            <ThemedText type="small" themeColor="textSecondary">
              Use a saved prescription
            </ThemedText>
            <View style={styles.photoRow}>
              {savedRx.slice(0, 6).map((r) => (
                <Chip
                  key={r.id}
                  label={`${r.title}${r.record_date ? ` · ${formatDate(r.record_date)}` : ''}`}
                  selected={cart.records.some((x) => x.id === r.id)}
                  onPress={() => cart.toggleRecord(r)}
                />
              ))}
            </View>
          </View>
        ) : null}
        <View style={styles.photoRow}>
          {photos.map((p, i) => (
            <View key={p.uri} style={styles.thumbWrap}>
              <Image source={{ uri: p.uri }} style={[styles.thumb, { borderColor: theme.border }]} contentFit="cover" />
              <Pressable
                accessibilityLabel={`Remove photo ${i + 1}`}
                onPress={() => setPhotos((prev) => prev.filter((x) => x.uri !== p.uri))}
                style={[styles.remove, { backgroundColor: theme.danger }]}>
                <ThemedText style={styles.removeText}>×</ThemedText>
              </Pressable>
            </View>
          ))}
        </View>
        {photos.length < MAX_PHOTOS ? (
          <View style={styles.row}>
            <Button title="Camera" icon="camera-outline" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
            <Button title="Gallery" icon="images-outline" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1 }} />
          </View>
        ) : null}
        <Field
          label="Anything else? Type it"
          placeholder={'e.g.\nDolo 650 – 1 strip\nPan 40 – 2 strips'}
          value={items}
          onChangeText={setItems}
          multiline
        />
      </Card>

      <Card>
        <ThemedText type="subtitle">Pickup or delivery</ThemedText>
        <Segmented
          options={[
            { value: 'pickup', label: 'Pickup at store' },
            { value: 'delivery', label: 'Home delivery' },
          ]}
          value={fulfilment}
          onChange={setFulfilment}
        />
        {fulfilment === 'delivery' ? (
          <Field label="Delivery address" value={address} onChangeText={setAddress} multiline placeholder="Flat, building, street, area" />
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {BRAND.pharmacyAddress}
            {settings?.store_hours ? `\nOpen ${settings.store_hours}` : ''}
          </ThemedText>
        )}
      </Card>

      <Card>
        <ThemedText type="subtitle">Payment</ThemedText>
        <Segmented
          options={[
            { value: 'upi', label: 'UPI' },
            { value: 'cash', label: fulfilment === 'delivery' ? 'Cash on delivery' : 'Pay at store' },
          ]}
          value={payment}
          onChange={setPayment}
        />
        <ThemedText type="small" themeColor="textSecondary">
          {payment === 'upi'
            ? 'You pay by GPay, PhonePe, Paytm or any UPI app after the pharmacist confirms the price.'
            : 'Pay in cash when you collect or receive your medicines.'}
        </ThemedText>
        <Field label="Note for pharmacist (optional)" value={note} onChangeText={setNote} placeholder="Brand preference, quantity, timing…" />
      </Card>

      <ErrorText>{error}</ErrorText>
      <MainAction title="Send order" onPress={placeOrder} loading={busy} disabled={!!closed} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 4 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { fontFamily: Type.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.5 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { flex: 1, height: 8, borderRadius: 4 },
  lowRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  thumbWrap: { position: 'relative' },
  thumb: { width: 76, height: 96, borderRadius: Radius.sm, borderWidth: 1 },
  remove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeText: { color: '#0F1012', fontFamily: Type.bodyBold, lineHeight: 20 },
});
