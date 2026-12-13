import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { translate } from '@/lib/i18n';
import { supabase, type AddressLabel, type SavedAddress } from '@/lib/supabase';

/** Shree Shyam Pharmacy, Ameerpet: where the map starts before a location is known. */
export const STORE_PIN = { latitude: 17.4375, longitude: 78.4482 };

export const ADDRESS_ICON: Record<AddressLabel, 'home' | 'briefcase' | 'location'> = {
  home: 'home',
  work: 'briefcase',
  other: 'location',
};

export function addressLabelText(label: AddressLabel): string {
  return translate(`addr.label.${label}` as Parameters<typeof translate>[0]);
}

export interface DeliveryArea {
  store_lat: number;
  store_lng: number;
  radius_km: number;
}

/** Where the pharmacy delivers (migration 043); null until loaded or if unavailable. */
export function useDeliveryArea() {
  const [area, setArea] = useState<DeliveryArea | null>(null);
  useEffect(() => {
    supabase.rpc('app_delivery_area').then(({ data }) => data && setArea(data as DeliveryArea));
  }, []);
  return area;
}

export function kmBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** True when the pin is outside the delivery area (false if unknown). */
export function outsideArea(area: DeliveryArea | null, pin: { latitude: number; longitude: number } | null): boolean {
  if (!area || !pin) return false;
  return kmBetween({ latitude: area.store_lat, longitude: area.store_lng }, pin) > Number(area.radius_km);
}

/** One line, the same as the database's app_address_text. */
export function addressText(a: Pick<SavedAddress, 'house' | 'street' | 'area' | 'city' | 'pincode'>): string {
  return [a.house, a.street, a.area, [a.city, a.pincode].filter(Boolean).join(' ')]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
    .join(', ');
}

/** The customer's saved addresses, default first. Reloads when the screen gains focus. */
export function useAddresses() {
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('app_addresses')
      .select('id, label, house, street, area, landmark, city, pincode, lat, lng, is_default, updated_at')
      .order('is_default', { ascending: false })
      .order('updated_at', { ascending: false });
    setLoading(false);
    if (!error && data) setAddresses(data as SavedAddress[]);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { addresses, loading, reload: load };
}

export type AddressDraft = Omit<SavedAddress, 'id' | 'updated_at'> & { id?: string };

/** Insert or update. Throws a translated message. */
export async function saveAddress(draft: AddressDraft): Promise<SavedAddress> {
  const row = {
    label: draft.label,
    house: draft.house.trim(),
    street: draft.street?.trim() || null,
    area: draft.area?.trim() || null,
    landmark: draft.landmark?.trim() || null,
    city: draft.city.trim() || 'Hyderabad',
    pincode: draft.pincode?.trim() || null,
    lat: draft.lat,
    lng: draft.lng,
    is_default: draft.is_default,
  };
  const q = draft.id
    ? supabase.from('app_addresses').update(row).eq('id', draft.id).select().single()
    : supabase.from('app_addresses').insert(row).select().single();
  const { data, error } = await q;
  if (error) {
    if (/address:too_many/.test(error.message)) throw new Error(translate('addr.err.tooMany'));
    if (/address:outside_area/.test(error.message)) throw new Error(translate('addr.err.outside'));
    if (/pincode/.test(error.message)) throw new Error(translate('addr.err.pincode'));
    throw new Error(translate('addr.err.save'));
  }
  return data as SavedAddress;
}

export async function deleteAddress(id: string): Promise<void> {
  const { error } = await supabase.from('app_addresses').delete().eq('id', id);
  if (error) throw new Error(translate('addr.err.save'));
}

/** Puts the saved address (with its pin) on a just-placed delivery order. */
export async function attachAddressToOrder(orderId: string, addressId: string): Promise<void> {
  await supabase.rpc('app_set_order_address', { p_order_id: orderId, p_address_id: addressId });
}
