import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { BRAND } from '@/config/brand';
import { translate } from '@/lib/i18n';
import type { StringKey } from '@/lib/strings';
import { supabase, type ReferralInfo } from '@/lib/supabase';

const PENDING_KEY = 'kit.pendingReferral';

export function referralLink(code: string) {
  return `${BRAND.websiteUrl}/r/${code}`;
}

/** The customer's code, friends and rules (app_my_referrals, migration 040). */
export function useReferrals() {
  const [info, setInfo] = useState<ReferralInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('app_my_referrals');
    setInfo(error ? null : (data as ReferralInfo | null));
    setLoading(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { info, loading, reload: load };
}

const PROBLEM_KEYS: Record<string, StringKey> = {
  not_found: 'ref.p.not_found',
  self: 'ref.p.self',
  already_referred: 'ref.p.already_referred',
  too_late: 'ref.p.too_late',
  not_new: 'ref.p.not_new',
  referrer_not_ready: 'ref.p.referrer_not_ready',
  referrer_daily_cap: 'ref.p.referrer_busy',
  referrer_max: 'ref.p.referrer_busy',
  too_many_tries: 'ref.p.too_many_tries',
  off: 'ref.p.off',
};

export function referralProblemText(problem: string): string {
  return translate(PROBLEM_KEYS[problem] ?? 'ref.p.failed');
}

/** Use a friend's code. Resolves with the friend's first name; throws a translated message. */
export async function claimReferral(code: string): Promise<{ referrerName: string }> {
  const { data, error } = await supabase.rpc('app_claim_referral', { p_code: code.trim().toUpperCase() });
  if (error) {
    const m = /referral:([a-z_]+)/.exec(error.message);
    throw new Error(referralProblemText(m?.[1] ?? 'failed'));
  }
  const res = data as { problem: string | null; referrer_name?: string };
  if (res.problem) throw new Error(referralProblemText(res.problem));
  await clearPendingReferral();
  return { referrerName: res.referrer_name ?? '' };
}

/** A code from an invite link opened before sign-up. */
export async function savePendingReferral(code: string) {
  const clean = code.trim().toUpperCase();
  if (/^[A-Z0-9]{4,12}$/.test(clean)) await AsyncStorage.setItem(PENDING_KEY, clean);
}
export function getPendingReferral() {
  return AsyncStorage.getItem(PENDING_KEY);
}
export function clearPendingReferral() {
  return AsyncStorage.removeItem(PENDING_KEY);
}
