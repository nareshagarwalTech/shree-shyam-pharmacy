import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen, Segmented } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { useAppSettings } from '@/lib/settings';
import { supabase, type AppOrder, type Fulfilment, type PaymentMethod } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

const MAX_PHOTOS = 4;

export default function NewOrderScreen() {
  const theme = useTheme();
  const { session, profile } = useAuth();
  const settings = useAppSettings();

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
    if (photos.length === 0 && items.trim().length === 0) {
      setError('Add a prescription photo or type the medicines you need.');
      return;
    }
    if (fulfilment === 'delivery' && address.trim().length < 8) {
      setError('Please enter a delivery address.');
      return;
    }
    setBusy(true);
    try {
      const paths = await uploadPrescriptions(session.user.id, photos);
      const { data, error: err } = await supabase
        .rpc('app_place_order', {
          p_items_text: items,
          p_prescription_paths: paths,
          p_fulfilment: fulfilment,
          p_payment_method: payment,
          p_delivery_address: fulfilment === 'delivery' ? address : null,
          p_customer_note: note,
        })
        .single();
      if (err) throw new Error(err.message);
      const order = data as AppOrder;
      setPhotos([]);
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
    <Screen>
      <View>
        <ThemedText type="small" themeColor="textSecondary">
          Namaste{profile?.name ? `, ${profile.name.split(' ')[0]}` : ''} 🙏
        </ThemedText>
        <ThemedText type="title">Order medicines</ThemedText>
        <ThemedText themeColor="textSecondary">
          Send your parchi. The pharmacist checks it and sends you the price before you pay.
        </ThemedText>
      </View>

      {closed ? (
        <Card style={{ borderColor: theme.warning }}>
          <ThemedText type="smallBold">Online ordering is paused right now.</ThemedText>
          <Button
            title="Message us on WhatsApp"
            variant="secondary"
            onPress={() => openWhatsApp(settings?.store_phone ?? BRAND.pharmacyPhone, 'Hello, I want to order medicines.')}
          />
        </Card>
      ) : null}

      <Card>
        <ThemedText type="subtitle">1. Prescription</ThemedText>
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
            <Button title="Take photo" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
            <Button title="From gallery" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1 }} />
          </View>
        ) : null}
        <Field
          label="Or type medicines"
          placeholder={'e.g.\nDolo 650 – 1 strip\nPan 40 – 2 strips'}
          value={items}
          onChangeText={setItems}
          multiline
        />
      </Card>

      <Card>
        <ThemedText type="subtitle">2. Pickup or delivery</ThemedText>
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
        <ThemedText type="subtitle">3. Payment</ThemedText>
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
      <Button title="Send order" onPress={placeOrder} loading={busy} disabled={!!closed} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.two },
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
  removeText: { color: '#fff', fontWeight: 700, lineHeight: 20 },
});
