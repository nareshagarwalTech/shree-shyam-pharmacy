import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { syncReminderNotifications } from '@/lib/notifications';
import { unregisterPush } from '@/lib/push';
import { supabase, type AppCustomer } from '@/lib/supabase';

interface AuthState {
  /** True until the stored session (and profile, if signed in) has loaded. */
  loading: boolean;
  /** Becomes true once the stored session has been checked at startup. */
  initialized: boolean;
  session: Session | null;
  profile: AppCustomer | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<AppCustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('app_customers').select('*').eq('id', s.user.id).maybeSingle();
    setProfile((data as AppCustomer | null) ?? null);
  }, []);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        // Hold the UI (splash) until we know whether a profile exists, so the
        // router doesn't flash the profile-setup screen. The query is deferred
        // because supabase-js warns against awaiting inside this callback.
        setLoading(true);
        setTimeout(() => {
          loadProfile(s).finally(() => {
            setLoading(false);
            setInitialized(true);
          });
        }, 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  const value = useMemo<AuthState>(
    () => ({
      loading,
      initialized,
      session,
      profile,
      refreshProfile: () => loadProfile(session),
      signOut: async () => {
        await unregisterPush().catch(() => {});
        // Don't leave this person's pill reminders on a phone they signed out of.
        await syncReminderNotifications([]).catch(() => {});
        await supabase.auth.signOut().catch(() => {});
        setProfile(null);
      },
    }),
    [loading, initialized, session, profile, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
