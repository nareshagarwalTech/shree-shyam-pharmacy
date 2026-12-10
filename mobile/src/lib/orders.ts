import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { supabase, type AppOrder } from '@/lib/supabase';

/** Loads the signed-in customer's orders (RLS limits rows to their own). Refetches on focus. */
export function useMyOrders() {
  const [orders, setOrders] = useState<AppOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase
      .from('app_orders')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
    setError(err?.message ?? null);
    setOrders((data as AppOrder[] | null) ?? []);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { orders, loading, error, reload: load };
}

export function useOrder(id: string) {
  const [order, setOrder] = useState<AppOrder | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from('app_orders').select('*').eq('id', id).maybeSingle();
    setOrder((data as AppOrder | null) ?? null);
    setLoading(false);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { order, setOrder, loading, reload: load };
}
