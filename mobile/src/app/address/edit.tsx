import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Switch, View } from 'react-native';

import { AddressMap, type Pin } from '@/components/address-map';
import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, ErrorText, Field, MainAction, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ADDRESS_ICON, STORE_PIN, addressLabelText, deleteAddress, outsideArea, saveAddress, useAddresses, useDeliveryArea } from '@/lib/addresses';
import { useT } from '@/lib/i18n';
import type { AddressLabel, SavedAddress } from '@/lib/supabase';

type Filled = { street: boolean; area: boolean; pincode: boolean };

/**
 * Add or edit a delivery address: map pin (current location, then drag),
 * house/flat, street, area, landmark, pincode and a Home/Work/Other label.
 * ?id=<uuid> edits; ?pick=1 returns to checkout after saving.
 */
export default function AddressEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { addresses, loading } = useAddresses();
  if (loading) return <Screen tabs={false}>{null}</Screen>;
  const editing = id ? addresses.find((a) => a.id === id) : undefined;
  return <AddressForm key={editing?.id ?? 'new'} editing={editing} first={addresses.length === 0} />;
}

function AddressForm({ editing, first }: { editing?: SavedAddress; first: boolean }) {
  const t = useT();
  const theme = useTheme();
  const deliveryArea = useDeliveryArea();
  const startPin = editing?.lat != null && editing.lng != null ? { latitude: editing.lat, longitude: editing.lng } : null;

  const [label, setLabel] = useState<AddressLabel>(editing?.label ?? 'home');
  const [house, setHouse] = useState(editing?.house ?? '');
  const [street, setStreet] = useState(editing?.street ?? '');
  const [area, setArea] = useState(editing?.area ?? '');
  const [landmark, setLandmark] = useState(editing?.landmark ?? '');
  const [city, setCity] = useState(editing?.city ?? 'Hyderabad');
  const [pincode, setPincode] = useState(editing?.pincode ?? '');
  const [isDefault, setIsDefault] = useState(editing ? editing.is_default : first);
  const [pin, setPin] = useState<Pin | null>(startPin);
  const [jumpTo, setJumpTo] = useState<Pin>(startPin ?? STORE_PIN);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const outside = outsideArea(deliveryArea, pin);
  // Fields the customer typed in themselves: the map never overwrites those.
  const typed = useRef<Filled>({ street: !!editing?.street, area: !!editing?.area, pincode: !!editing?.pincode });

  // A new address starts at the customer's current location.
  useEffect(() => {
    if (!editing) locate();
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function fillFromPin(p: Pin) {
    if (Platform.OS === 'web') return;
    try {
      const [g] = await Location.reverseGeocodeAsync(p);
      if (!g) return;
      const streetLine = [g.streetNumber, g.street].filter(Boolean).join(' ') || g.name || '';
      if (!typed.current.street && streetLine) setStreet(streetLine);
      if (!typed.current.area && (g.district || g.subregion)) setArea(g.district || g.subregion || '');
      if (!typed.current.pincode && g.postalCode) setPincode(g.postalCode);
      if (g.city) setCity(g.city);
    } catch {
      // The phone's geocoder can be busy or offline; the fields stay as typed.
    }
  }

  async function locate() {
    setError(null);
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setNotice(t('addr.noPermission'));
        return;
      }
      const pos = (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({}));
      const p = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      setJumpTo(p);
      setPin(p);
      fillFromPin(p);
      setNotice(t('addr.dragHint'));
    } catch {
      setNotice(t('addr.noLocation'));
    } finally {
      setLocating(false);
    }
  }

  function onMove(p: Pin) {
    setPin(p);
    fillFromPin(p);
  }

  async function save() {
    setError(null);
    if (!house.trim()) return setError(t('addr.err.house'));
    if (outside) return setError(t('addr.err.outside'));
    if (pincode.trim() && !/^[1-9][0-9]{5}$/.test(pincode.trim())) return setError(t('addr.err.pincode'));
    setBusy(true);
    try {
      await saveAddress({
        id: editing?.id,
        label,
        house,
        street,
        area,
        landmark,
        city,
        pincode,
        lat: pin?.latitude ?? null,
        lng: pin?.longitude ?? null,
        is_default: isDefault,
      });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('addr.err.save'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!editing) return;
    setBusy(true);
    try {
      await deleteAddress(editing.id);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('addr.err.save'));
      setBusy(false);
    }
  }

  return (
    <Screen tabs={false}>
      <Card>
        <AddressMap jumpTo={jumpTo} onMove={onMove} />
        <Button
          title={locating ? t('addr.locating') : t('addr.useLocation')}
          icon="locate"
          variant="secondary"
          onPress={locate}
          disabled={locating}
        />
        {outside ? (
          <ErrorText>{t('addr.err.outside')}</ErrorText>
        ) : (
          <ThemedText type="small" themeColor={notice ? 'primary' : 'textSecondary'}>
            {notice ?? t('addr.dragHint')}
          </ThemedText>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', gap: Spacing.two, flexWrap: 'wrap' }}>
          {(['home', 'work', 'other'] as const).map((l) => (
            <Chip key={l} label={addressLabelText(l)} icon={`${ADDRESS_ICON[l]}-outline`} selected={label === l} onPress={() => setLabel(l)} />
          ))}
        </View>
        <Field label={t('addr.house')} placeholder={t('addr.housePh')} value={house} onChangeText={setHouse} />
        <Field
          label={t('addr.street')}
          placeholder={t('optional')}
          value={street}
          onChangeText={(v) => {
            typed.current.street = true;
            setStreet(v);
          }}
        />
        <Field
          label={t('addr.area')}
          placeholder={t('addr.areaPh')}
          value={area}
          onChangeText={(v) => {
            typed.current.area = true;
            setArea(v);
          }}
        />
        <Field label={t('addr.landmark')} placeholder={t('addr.landmarkPh')} value={landmark} onChangeText={setLandmark} />
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Field
              label={t('addr.pincode')}
              placeholder="500016"
              keyboardType="number-pad"
              maxLength={6}
              value={pincode}
              onChangeText={(v) => {
                typed.current.pincode = true;
                setPincode(v.replace(/\D/g, ''));
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('addr.city')} value={city} onChangeText={setCity} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
          <ThemedText style={{ flex: 1 }}>{t('addr.makeDefault')}</ThemedText>
          <Switch
            value={isDefault}
            onValueChange={setIsDefault}
            trackColor={{ true: theme.primary, false: theme.border }}
            thumbColor="#FFFFFF"
          />
        </View>
      </Card>

      <ErrorText>{error}</ErrorText>
      <MainAction title={t('addr.save')} onPress={save} loading={busy} />
      {editing ? <Button title={t('addr.delete')} icon="trash-outline" variant="secondary" onPress={remove} /> : null}
    </Screen>
  );
}
