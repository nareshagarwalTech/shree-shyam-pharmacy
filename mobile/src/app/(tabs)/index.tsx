import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AddressPicker } from '@/components/address-picker';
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
  PressScale,
  Meter,
  Screen,
  Segmented,
  Stepper,
  Tile,
  Appear,
  Icon,
  SectionTitle,
} from '@/components/ui';
import { CouponBox } from '@/components/coupon-box';
import { LiveOrderCard } from '@/components/live-order-card';
import { OfferCard } from '@/components/offer-card';
import { addressText, attachAddressToOrder, useAddresses } from '@/lib/addresses';
import { useT } from '@/lib/i18n';
import { BRAND } from '@/config/brand';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useCart } from '@/lib/cart';
import { formatRupees } from '@/lib/format';
import { fetchMedicine, medicinePrice } from '@/lib/medicines';
import { couponErrorFromMessage, couponProblemText, useOffers } from '@/lib/offers';
import { formatPoints, usePoints } from '@/lib/points';
import { useMyOrders } from '@/lib/orders';
import { daysLeft, needsRefill, useReminders } from '@/lib/reminders';
import { formatDate, useHealthRecords } from '@/lib/records';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import { useUnreadReplies } from '@/lib/chat';
import { supabase, type AppOrder, type Fulfilment, type PaymentMethod, type Reminder } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

const MAX_PHOTOS = 4;

export default function NewOrderScreen() {
  const theme = useTheme();
  const unreadReplies = useUnreadReplies();
  const t = useT();
  const { session, profile } = useAuth();
  const settings = useAppSettings();
  const cart = useCart();
  const { records: savedRx } = useHealthRecords('prescription');
  const { orders, reload: reloadOrders } = useMyOrders();
  const { reminders } = useReminders();
  const { offers: allOffers, reload: reloadOffers } = useOffers();
  const offers = allOffers.filter((o) => o.points_cost == null);
  const { points } = usePoints();
  const cartItems = cart.lines.map((l) => ({ medicine_id: l.medicine?.id ?? null, name: l.name, qty: l.qty }));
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
  const { addresses } = useAddresses();
  const [addressId, setAddressId] = useState<string | null>(null);
  // The one picked, else the default (the newest saved one lands first).
  const chosenAddress = addresses.find((a) => a.id === addressId) ?? addresses[0] ?? null;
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
      setError(t(source === 'camera' ? 'home.errCamera' : 'home.errPhotos'));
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
      setError(t('home.errEmpty'));
      return;
    }
    if (cart.needsPrescription && !hasPrescription) {
      const names = cart.lines.filter((l) => l.medicine?.rx_required).map((l) => l.name).join(', ');
      setError(t('home.errRx', { names }));
      return;
    }
    if (fulfilment === 'delivery' && !chosenAddress && address.trim().length < 8) {
      setError(t('home.errAddress'));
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
          p_delivery_address:
            fulfilment !== 'delivery' ? null : chosenAddress ? addressText(chosenAddress) : address,
          p_customer_note: note,
          p_items: cartItems,
          p_coupon_code: cart.coupon,
        })
        .single();
      if (err) {
        const reason = couponErrorFromMessage(err.message);
        if (reason) {
          if (reason !== 'min_order') cart.setCoupon(null);
          throw new Error(couponProblemText(reason));
        }
        if (/address:outside_area/.test(err.message)) throw new Error(t('addr.err.outside'));
        throw new Error(err.message);
      }
      const order = data as AppOrder;
      if (fulfilment === 'delivery' && chosenAddress) await attachAddressToOrder(order.id, chosenAddress.id);
      setPhotos([]);
      cart.clear();
      setItems('');
      setNote('');
      router.push({ pathname: '/order/[id]', params: { id: order.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWrong'));
    } finally {
      setBusy(false);
    }
  }

  const closed = settings && !settings.ordering_open;

  return (
    <Screen
      onRefresh={() => {
        reloadOrders();
        reloadOffers();
      }}
      refreshing={false}>
      <View style={styles.header}>
        <ThemedText style={styles.wordmark}>
          {BRAND.displayName.toLowerCase()}
          <ThemedText style={[styles.wordmark, { color: theme.primary }]}>.</ThemedText>
        </ThemedText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <IconButton icon="search" label={t('home.searchA11y')} onPress={() => router.navigate('/medicines')} />
          <IconButton label={t('chat.open')} onPress={() => router.push('/chat')}>
            <Icon name="chatbubbles-outline" />
            {unreadReplies > 0 ? <View style={[styles.dot, { backgroundColor: theme.primary, borderColor: theme.background }]} /> : null}
          </IconButton>
          <IconButton label={t('hdr.account')} onPress={() => router.push('/account')}>
            <ThemedText type="smallBold">{(profile?.name ?? '?').trim().slice(0, 1).toUpperCase()}</ThemedText>
          </IconButton>
        </View>
      </View>

      {live ? (
        <Appear>
          <LiveOrderCard order={live} />
        </Appear>
      ) : (
        <View style={{ gap: 4 }}>
          <ThemedText type="small" themeColor="textSecondary">
            {profile?.name ? t('home.greetName', { name: profile.name.split(' ')[0] }) : t('home.greet')}
          </ThemedText>
          <ThemedText type="title">{t('home.question')}</ThemedText>
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Appear index={1} style={{ flex: 1 }}>
          <Tile light icon="scan" title={t('home.scanRx')} onPress={() => addPhoto('camera')} />
        </Appear>
        <Appear index={2} style={{ flex: 1 }}>
          <Tile icon="search" title={t('home.findMedicine')} onPress={() => router.navigate('/medicines')} />
        </Appear>
      </View>

      {points?.enabled ? (
        <PressScale accessibilityRole="button" accessibilityLabel={t('pts.open')} onPress={() => router.push('/points')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
            <Icon name="sparkles" size={20} color={theme.primary} />
            <View style={{ flex: 1 }}>
              <ThemedText type="subtitle">{t('pts.balanceLine', { n: formatPoints(points.balance) })}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {points.codes.length > 0 ? t('pts.codesReady', { count: points.codes.length }) : t('pts.seeRewards')}
              </ThemedText>
            </View>
            <Icon name="chevron-forward" size={18} color={theme.textSecondary} />
          </Card>
        </PressScale>
      ) : null}

      {points?.enabled ? (
        <PressScale accessibilityRole="button" accessibilityLabel={t('ref.open')} onPress={() => router.push('/refer')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderColor: theme.primaryBorder }}>
            <Icon name="gift" size={20} color={theme.primary} />
            <View style={{ flex: 1 }}>
              <ThemedText type="subtitle">{t('ref.homeTitle')}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">{t('ref.homeBody')}</ThemedText>
            </View>
            <Icon name="chevron-forward" size={18} color={theme.textSecondary} />
          </Card>
        </PressScale>
      ) : null}

      {offers.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          <View style={styles.spread}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="pricetags" size={20} color={theme.primary} />
              <ThemedText type="subtitle">{t('offers.title')}</ThemedText>
            </View>
            <Pressable accessibilityRole="link" onPress={() => router.push('/offers')}>
              <ThemedText type="linkPrimary">{t('offers.seeAll')}</ThemedText>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 12, paddingRight: Spacing.three }}
            style={{ marginRight: -Spacing.four }}>
            {offers.slice(0, 6).map((o, i) => (
              <Appear key={o.id} index={i}>
                <OfferCard offer={o} compact />
              </Appear>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {lowStock.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          <View style={styles.spread}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="alert-circle" size={20} color={theme.warning} />
              <ThemedText type="subtitle">{t('home.runningLow')}</ThemedText>
            </View>
            <Pressable accessibilityRole="link" onPress={() => router.navigate('/reminders')}>
              <ThemedText type="linkPrimary">{t('home.allRefills')}</ThemedText>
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
                      {t('home.daysLeft', { count: left })}
                    </ThemedText>
                  </View>
                  <Meter fraction={left / 30} low={low} />
                  <Button
                    title={t('home.refill')}
                    icon="refresh"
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

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: Spacing.two }}>
        <Icon name="bag-handle" size={22} color={theme.primary} />
        <ThemedText type="subtitle">{t('home.yourOrder')}</ThemedText>
      </View>

      <Card>
        <SectionTitle
          icon="medkit"
          title={t('home.medicines')}
          right={
            <Button
              title={t('add')}
              icon="add"
              variant="ghost"
              onPress={() => router.navigate('/medicines')}
              style={{ minHeight: 36, paddingHorizontal: 8 }}
            />
          }
        />
        {cart.lines.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('home.cartEmpty')}
          </ThemedText>
        ) : (
          cart.lines.map((l) => {
            const price = l.medicine ? medicinePrice(l.medicine) : null;
            return (
              <Appear key={l.key} style={styles.line}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' }}>
                    <ThemedText type="smallBold">{l.name}</ThemedText>
                    {l.medicine?.rx_required ? <Badge label="Rx" tone="rx" /> : null}
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {[l.medicine?.pack_size, price != null ? t('home.each', { price: formatRupees(price) }) : null].filter(Boolean).join(' · ')}
                  </ThemedText>
                </View>
                <Stepper value={l.qty} onChange={(q) => cart.setQty(l.key, q)} />
              </Appear>
            );
          })
        )}
        {cart.lines.length > 0 && cart.lines.some((l) => l.medicine) ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('home.estimate', {
              amount: formatRupees(cart.lines.reduce((sum, l) => sum + (l.medicine ? (medicinePrice(l.medicine) ?? 0) * l.qty : 0), 0)),
            })}
          </ThemedText>
        ) : null}
      </Card>

      {closed ? (
        <Card tone="warn">
          <ThemedText type="smallBold">{t('home.paused')}</ThemedText>
          <Button
            title={t('home.messageWa')}
            icon="logo-whatsapp"
            variant="secondary"
            onPress={() => openWhatsApp(settings?.store_phone ?? BRAND.pharmacyPhone, t('home.waText'))}
          />
        </Card>
      ) : null}

      <Card>
        <SectionTitle icon="document-text" title={t('home.prescription')} />
        {cart.needsPrescription ? <Badge label={t('home.neededForRx')} tone="rx" /> : null}
        {savedRx.length > 0 ? (
          <View style={{ gap: Spacing.one }}>
            <ThemedText type="small" themeColor="textSecondary">
              {t('home.useSaved')}
            </ThemedText>
            <View style={styles.photoRow}>
              {savedRx.slice(0, 6).map((r) => (
                <Chip
                  key={r.id}
                  label={`${r.title}${r.record_date ? ` · ${formatDate(r.record_date)}` : ''}`}
                  icon="document-attach-outline"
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
                accessibilityLabel={t('removePhoto', { n: i + 1 })}
                onPress={() => setPhotos((prev) => prev.filter((x) => x.uri !== p.uri))}
                style={[styles.remove, { backgroundColor: theme.danger }]}>
                <ThemedText style={styles.removeText}>×</ThemedText>
              </Pressable>
            </View>
          ))}
        </View>
        {photos.length < MAX_PHOTOS ? (
          <View style={styles.row}>
            <Button title={t('camera')} icon="camera-outline" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
            <Button title={t('gallery')} icon="images-outline" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1 }} />
          </View>
        ) : null}
        <Field
          label={t('home.typeIt')}
          placeholder={t('home.typePh')}
          value={items}
          onChangeText={setItems}
          multiline
        />
      </Card>

      <Card>
        <SectionTitle icon="navigate" title={t('home.pickupOrDelivery')} />
        <Segmented
          options={[
            { value: 'pickup', label: t('home.pickupAtStore'), icon: 'storefront-outline' },
            { value: 'delivery', label: t('home.homeDelivery'), icon: 'bicycle-outline' },
          ]}
          value={fulfilment}
          onChange={setFulfilment}
        />
        {fulfilment === 'delivery' ? (
          <>
            {addresses.length === 0 ? (
              <Field
                label={t('profile.address')}
                value={address}
                onChangeText={setAddress}
                multiline
                placeholder={t('profile.addressPh')}
              />
            ) : null}
            <AddressPicker addresses={addresses} value={chosenAddress?.id ?? null} onChange={setAddressId} />
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            {BRAND.pharmacyAddress}
            {settings?.store_hours ? `\n${t('home.open', { hours: settings.store_hours })}` : ''}
          </ThemedText>
        )}
      </Card>

      <CouponBox items={cartItems} />

      <Card>
        <SectionTitle icon="wallet" title={t('home.payment')} />
        <Segmented
          options={[
            { value: 'upi', label: 'UPI', icon: 'phone-portrait-outline' },
            { value: 'cash', label: t(fulfilment === 'delivery' ? 'home.cod' : 'home.payAtStore'), icon: 'cash-outline' },
          ]}
          value={payment}
          onChange={setPayment}
        />
        <ThemedText type="small" themeColor="textSecondary">
          {payment === 'upi'
            ? t('home.upiHint')
            : t('home.cashHint')}
        </ThemedText>
        <Field label={t('home.noteLabel')} value={note} onChangeText={setNote} placeholder={t('home.notePh')} />
      </Card>

      <ErrorText>{error}</ErrorText>
      <MainAction title={t('home.send')} onPress={placeOrder} loading={busy} disabled={!!closed} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  dot: { position: 'absolute', top: 8, right: 8, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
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
