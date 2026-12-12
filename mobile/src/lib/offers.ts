import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { formatRupees } from '@/lib/format';
import { currentLocale, translate } from '@/lib/i18n';
import type { StringKey } from '@/lib/strings';
import { supabase, type CouponCheck, type CouponProblem, type Offer } from '@/lib/supabase';

/** Live offers for the signed-in customer (app_list_offers, migration 030). Refetches on focus. */
export function useOffers() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc('app_list_offers');
    setOffers((data as Offer[] | null) ?? []);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { offers, loading, reload: load };
}

export interface CartItemForCheck {
  medicine_id: string | null;
  name: string;
  qty: number;
}

export async function checkCoupon(code: string, items: CartItemForCheck[]): Promise<CouponCheck> {
  const { data, error } = await supabase.rpc('app_check_coupon', { p_code: code, p_items: items });
  if (error) throw new Error(error.message);
  return data as CouponCheck;
}

/** Translated reason a code can't be used. */
export function couponProblemText(reason: CouponProblem, minOrder?: number | null): string {
  return translate(`coupon.err.${reason}` as StringKey, { amount: formatRupees(minOrder ?? 0) });
}

/** app_place_order raises "coupon:<reason>" when a code fails at the last moment. */
export function couponErrorFromMessage(message: string): CouponProblem | null {
  const m = /coupon:([a-z_]+)/.exec(message);
  return m ? (m[1] as CouponProblem) : null;
}

/** "10% off · up to ₹50 · on orders of ₹300+" in the current language. */
export function offerSummary(o: Pick<Offer, 'discount_type' | 'discount_value' | 'max_discount' | 'min_order'>): string {
  const parts = [
    o.discount_type === 'percent'
      ? translate('offers.pctOff', { value: String(Number(o.discount_value)) })
      : translate('offers.flatOff', { amount: formatRupees(o.discount_value) }),
  ];
  if (o.discount_type === 'percent' && o.max_discount != null) {
    parts.push(translate('offers.upTo', { amount: formatRupees(o.max_discount) }));
  }
  if (Number(o.min_order) > 0) parts.push(translate('offers.minOrder', { amount: formatRupees(o.min_order) }));
  return parts.join(' · ');
}

export function offerValidTill(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });
  return translate('offers.validTill', { date });
}
