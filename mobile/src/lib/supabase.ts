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
  /** Migration 031: offer pushes are opt-in; order updates default on. */
  notify_offers: boolean;
  notify_orders: boolean;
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
  items: OrderItem[];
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
  /** Migration 030: coupon used and the discount line set when priced. */
  coupon_code: string | null;
  discount_amount: number | null;
  /** Migration 036: the pharmacist's itemised estimate. */
  estimate_items?: EstimateItem[] | null;
  quoted_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateItem {
  name: string;
  qty: number;
  unit_price: number;
  available: boolean;
  medicine_id?: string | null;
  pack_size?: string | null;
  substitute_for?: string | null;
  note?: string | null;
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

// Migration 029 ---------------------------------------------------------------

export interface Medicine {
  id: string;
  brand_name: string;
  composition: string;
  form: string | null;
  pack_size: string | null;
  manufacturer: string | null;
  mrp: number | null;
  selling_price: number | null;
  in_stock: boolean;
  rx_required: boolean;
  drug_schedule: string | null;
}

export interface OrderItem {
  medicine_id: string | null;
  name: string;
  composition?: string | null;
  pack_size?: string | null;
  qty: number;
  rx_required?: boolean;
  unit_price?: number | null;
}

export type RecordKind =
  | 'prescription'
  | 'lab_report'
  | 'scan'
  | 'discharge'
  | 'bill'
  | 'vaccination'
  | 'insurance'
  | 'other';

export const RECORD_KINDS: RecordKind[] = [
  'prescription', 'lab_report', 'scan', 'discharge', 'bill', 'vaccination', 'insurance', 'other',
];

export interface HealthRecord {
  id: string;
  user_id: string;
  kind: RecordKind;
  title: string;
  provider: string | null;
  record_date: string | null;
  file_paths: string[];
  note: string | null;
  /** Family member this belongs to; null = the account holder (migration 033). */
  member_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Reminder {
  id: string;
  user_id: string;
  medicine_id: string | null;
  medicine_name: string;
  dose: string | null;
  times: string[];
  weekdays: number[] | null;
  start_date: string;
  end_date: string | null;
  units_left: number | null;
  units_per_dose: number;
  refill_alert_days: number;
  active: boolean;
  member_id: string | null;
  created_at: string;
  updated_at: string;
}

// Migration 030 ---------------------------------------------------------------

export type DiscountType = 'percent' | 'flat';

/** Row from app_list_offers(). */
export interface Offer {
  id: string;
  title: string;
  message: string | null;
  image_url: string | null;
  code: string | null;
  discount_type: DiscountType;
  discount_value: number;
  max_discount: number | null;
  min_order: number;
  valid_to: string | null;
  first_order_only: boolean;
  /** False once this customer has used up the code (or, for a reward, can't swap now). */
  usable: boolean;
  /** Set = a loyalty reward bought with points (migration 035). */
  points_cost: number | null;
  /** Why it isn't usable: a CouponProblem, or 'not_enough_points' for a reward. */
  problem: string | null;
}

export type RewardProblem = 'not_found' | 'not_started' | 'expired' | 'not_for_you' | 'used_up' | 'already_used' | 'not_enough_points';

export interface PointsEntry {
  id: string;
  kind: 'earn' | 'redeem' | 'reverse' | 'adjust' | 'referral';
  points: number;
  created_at: string;
  expires_at: string | null;
  note: string | null;
  order_no: number | null;
  /** Shop-counter bill number when earned at the counter (migration 037). */
  bill_no?: string | null;
}

export interface RewardCode {
  code: string;
  expires_at: string;
  title: string;
  discount_type: DiscountType;
  discount_value: number;
  max_discount: number | null;
  min_order: number;
}

/** app_my_points() */
export interface PointsInfo {
  enabled: boolean;
  per_rupee: number;
  expiry_days: number;
  /** Migration 037: shop-counter bills earn too. */
  counter_bills?: boolean;
  balance: number;
  expiring_soon: number;
  next_expiry: string | null;
  lifetime: number;
  history: PointsEntry[];
  codes: RewardCode[];
}

export type CouponProblem =
  | 'not_found'
  | 'not_started'
  | 'expired'
  | 'not_for_you'
  | 'used_up'
  | 'already_used'
  | 'first_order_only'
  | 'min_order';

/** Result of app_check_coupon(). */
export type CouponCheck =
  | { ok: false; reason: CouponProblem; min_order?: number }
  | {
      ok: true;
      code: string;
      title: string;
      discount_type: DiscountType;
      discount_value: number;
      max_discount: number | null;
      min_order: number;
      /** Likely discount on the cart's listed prices, or null if it can't be priced yet. */
      estimate: number | null;
    };

// Migration 032 ---------------------------------------------------------------

/** Row from app_my_share_links(). */
export interface ShareLink {
  id: string;
  token: string;
  record_ids: string[];
  label: string | null;
  has_pin: boolean;
  expires_at: string;
  revoked_at: string | null;
  open_count: number;
  last_opened_at: string | null;
  created_at: string;
  record_titles: string[];
}

// Migration 033 ---------------------------------------------------------------

export type Relation =
  | 'spouse' | 'father' | 'mother' | 'son' | 'daughter'
  | 'brother' | 'sister' | 'grandparent' | 'grandchild' | 'other';

export interface FamilyMember {
  id: string;
  user_id: string;
  name: string;
  relation: Relation | null;
  birth_year: number | null;
  created_at: string;
}

export interface DoseLog {
  id: string;
  reminder_id: string;
  scheduled_for: string;
  status: 'taken' | 'skipped';
  logged_at: string;
}

/** In-app chat message (migration 038). */
export interface ChatMessage {
  id: string;
  user_id: string;
  sender: 'customer' | 'staff';
  body: string | null;
  photo_paths: string[];
  order_id: string | null;
  read_at: string | null;
  created_at: string;
}

/** Refer a friend (migration 040, app_my_referrals). */
export type ReferralStatus = 'pending' | 'rewarded' | 'void' | 'expired';
export interface ReferralInfo {
  enabled: boolean;
  code: string | null;
  points: number;
  min_order: number;
  window_days: number;
  can_claim: boolean;
  share_problem: string | null;
  my_referral: { status: ReferralStatus; referrer_name: string; deadline: string } | null;
  friends: { name: string; status: ReferralStatus; created_at: string; rewarded_at: string | null }[];
  earned: number;
}

/** A shop receipt sent for points (migration 042). */
export type ReceiptStatus = 'pending' | 'approved' | 'rejected';
export interface ReceiptClaim {
  id: string;
  bill_no: string;
  bill_date: string;
  amount: number;
  photo_paths: string[];
  status: ReceiptStatus;
  points: number | null;
  reject_reason: string | null;
  created_at: string;
}
export interface ReceiptRules {
  enabled: boolean;
  max_age_days: number;
  per_rupee: number;
}

/** A saved delivery address with an optional map pin (migration 043). */
export type AddressLabel = 'home' | 'work' | 'other';
export interface SavedAddress {
  id: string;
  label: AddressLabel;
  house: string;
  street: string | null;
  area: string | null;
  landmark: string | null;
  city: string;
  pincode: string | null;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
  updated_at: string;
}
