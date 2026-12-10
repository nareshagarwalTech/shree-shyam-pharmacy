import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://placeholder.supabase.co';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder-anon-key';

export const isSupabaseConfigured = Boolean(
  process.env.EXPO_PUBLIC_SUPABASE_URL && process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
);

export const supabase = createClient(url, anonKey, {
  auth: {
    storage: Platform.OS === 'web' && typeof window === 'undefined' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

// ---------------------------------------------------------------------------
// Types mirroring supabase/migrations/028_customer_app.sql
// ---------------------------------------------------------------------------

export type OrderStatus =
  | 'placed'
  | 'quoted'
  | 'confirmed'
  | 'ready'
  | 'out_for_delivery'
  | 'completed'
  | 'cancelled';

export type PaymentStatus = 'unpaid' | 'claimed' | 'paid' | 'refunded';
export type Fulfilment = 'pickup' | 'delivery';
export type PaymentMethod = 'upi' | 'cash';

export interface AppCustomer {
  id: string;
  phone: string;
  name: string | null;
  address: string | null;
  landmark: string | null;
  linked_customer_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppOrder {
  id: string;
  order_no: number;
  user_id: string;
  status: OrderStatus;
  fulfilment: Fulfilment;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  items_text: string | null;
  prescription_paths: string[];
  customer_note: string | null;
  delivery_address: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  quoted_amount: number | null;
  delivery_fee: number | null;
  staff_note: string | null;
  upi_ref: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppSettings {
  id: number;
  upi_id: string | null;
  upi_payee_name: string | null;
  delivery_fee: number | null;
  free_delivery_above: number | null;
  store_phone: string | null;
  store_hours: string | null;
  ordering_open: boolean;
}

export const PRESCRIPTION_BUCKET = 'prescriptions';
