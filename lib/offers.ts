import type { AppOffer } from '@/lib/supabase';

type DiscountRule = Pick<AppOffer, 'discount_type' | 'discount_value' | 'max_discount' | 'min_order'>;

/**
 * Most a coupon allows on an amount. Mirrors app_coupon_discount() in
 * migration 030 (the database has the final say; this is for previews).
 */
export function couponDiscount(offer: DiscountRule, amount: number, capPercent = 20): number {
  if (!Number.isFinite(amount) || amount <= 0 || amount < Number(offer.min_order)) return 0;
  const raw = offer.discount_type === 'percent'
    ? (amount * Number(offer.discount_value)) / 100
    : Number(offer.discount_value);
  const capped = Math.min(
    raw,
    offer.max_discount != null ? Number(offer.max_discount) : Infinity,
    (amount * capPercent) / 100,
    amount,
  );
  return Math.round(capped * 100) / 100;
}

/** "10% off (up to 50)" / "50 off" — rupee sign left to the caller's icon. */
export function describeDiscount(offer: DiscountRule): string {
  const value = Number(offer.discount_value);
  const base = offer.discount_type === 'percent' ? `${value}% off` : `Flat ${value} off`;
  const cap = offer.discount_type === 'percent' && offer.max_discount != null ? ` (up to ${Number(offer.max_discount)})` : '';
  const min = Number(offer.min_order) > 0 ? ` · min order ${Number(offer.min_order)}` : '';
  return `${base}${cap}${min}`;
}

export const COUPON_CODE_RE = /^[A-Z0-9]{3,20}$/;
