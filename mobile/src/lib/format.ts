import type { AppOrder, OrderStatus, PaymentStatus } from '@/lib/supabase';

export function formatRupees(value: number | null | undefined): string {
  if (value == null) return '—';
  const n = Number(value);
  const digits = Number.isInteger(n) ? 0 : 2;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function orderTotal(order: Pick<AppOrder, 'quoted_amount' | 'delivery_fee'>): number | null {
  if (order.quoted_amount == null) return null;
  return Number(order.quoted_amount) + Number(order.delivery_fee ?? 0);
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'Waiting for price',
  quoted: 'Price ready — please confirm',
  confirmed: 'Confirmed',
  ready: 'Ready for pickup',
  out_for_delivery: 'Out for delivery',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const PAYMENT_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'Not paid',
  claimed: 'Payment being verified',
  paid: 'Paid',
  refunded: 'Refunded',
};

/** Normalise user input to an E.164 Indian mobile number (+91XXXXXXXXXX). */
export function toIndianE164(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(local)) return null;
  return `+91${local}`;
}
