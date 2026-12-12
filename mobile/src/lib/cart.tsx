import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import type { HealthRecord, Medicine } from '@/lib/supabase';

export interface CartLine {
  key: string;
  medicine: Medicine | null;
  name: string;
  qty: number;
}

interface CartState {
  lines: CartLine[];
  /** Saved prescriptions from the locker to attach to the next order. */
  records: HealthRecord[];
  add: (medicine: Medicine | null, name?: string, qty?: number) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  toggleRecord: (record: HealthRecord) => void;
  clear: () => void;
  needsPrescription: boolean;
  /** Coupon code to send with the next order (checked again when placing). */
  coupon: string | null;
  setCoupon: (code: string | null) => void;
}

const CartContext = createContext<CartState | null>(null);

/** In-memory cart shared by the directory, reminders and the order screen. */
export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [coupon, setCoupon] = useState<string | null>(null);

  const add = useCallback((medicine: Medicine | null, name?: string, qty = 1) => {
    const key = medicine?.id ?? `name:${(name ?? '').trim().toLowerCase()}`;
    setLines((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found) return prev.map((l) => (l.key === key ? { ...l, qty: Math.min(99, l.qty + qty) } : l));
      return [...prev, { key, medicine, name: medicine?.brand_name ?? (name ?? '').trim(), qty }];
    });
  }, []);

  const value = useMemo<CartState>(
    () => ({
      lines,
      records,
      add,
      setQty: (key, qty) =>
        setLines((prev) =>
          qty <= 0 ? prev.filter((l) => l.key !== key) : prev.map((l) => (l.key === key ? { ...l, qty: Math.min(99, qty) } : l)),
        ),
      remove: (key) => setLines((prev) => prev.filter((l) => l.key !== key)),
      toggleRecord: (record) =>
        setRecords((prev) => (prev.some((r) => r.id === record.id) ? prev.filter((r) => r.id !== record.id) : [...prev, record])),
      clear: () => {
        setLines([]);
        setRecords([]);
        setCoupon(null);
      },
      needsPrescription: lines.some((l) => l.medicine?.rx_required),
      coupon,
      setCoupon: (code) => setCoupon(code ? code.trim().toUpperCase() : null),
    }),
    [lines, records, add, coupon],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
