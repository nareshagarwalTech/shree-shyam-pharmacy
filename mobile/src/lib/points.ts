import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { currentLocale, translate } from '@/lib/i18n';
import type { StringKey } from '@/lib/strings';
import { supabase, type PointsInfo, type RewardCode, type RewardProblem } from '@/lib/supabase';

/** The customer's points, history and unused reward codes (app_my_points, migration 035). */
export function usePoints() {
  const [points, setPoints] = useState<PointsInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('app_my_points');
    // Before migration 035 the RPC doesn't exist: treat as "no points yet".
    setPoints(error ? null : (data as PointsInfo | null));
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { points, loading, reload: load };
}

/** Swap points for a personal one-time code. Throws with a translated message. */
export async function redeemReward(offerId: string): Promise<RewardCode['code']> {
  const { data, error } = await supabase.rpc('app_redeem_points', { p_offer_id: offerId });
  if (error) {
    const m = /reward:([a-z_]+)/.exec(error.message);
    throw new Error(m ? rewardProblemText(m[1] as RewardProblem) : translate('pts.swapFailed'));
  }
  return (data as { code: string }).code;
}

export function rewardProblemText(problem: RewardProblem): string {
  return translate(`pts.err.${problem}` as StringKey);
}

export function formatPoints(n: number): string {
  return Math.round(n).toLocaleString(currentLocale());
}
