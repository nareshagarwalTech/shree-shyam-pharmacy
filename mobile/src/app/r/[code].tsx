import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { savePendingReferral } from '@/lib/referrals';

/**
 * Invite links (https://shreeshyampharmacy.com/r/<code> or
 * shreeshyampharmacy://r/<code>) land here: keep the code, then go to the
 * screen where it is used (sign-up form, or Refer a friend once signed in).
 */
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { session, profile } = useAuth();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    savePendingReferral(String(code ?? '')).finally(() => setSaved(true));
  }, [code]);

  if (!saved) return null;
  if (session && profile?.name) return <Redirect href="/refer" />;
  return <Redirect href="/" />;
}
