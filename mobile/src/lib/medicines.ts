import { useEffect, useState } from 'react';

import { supabase, type Medicine } from '@/lib/supabase';

export function medicinePrice(m: Pick<Medicine, 'mrp' | 'selling_price'>): number | null {
  return m.selling_price ?? m.mrp;
}

/** Debounced directory search by brand or salt (app_search_medicines RPC). */
export function useMedicineSearch(query: string) {
  const [results, setResults] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      const { data, error: err } = await supabase.rpc('app_search_medicines', { p_query: q, p_limit: 40 });
      if (cancelled) return;
      setError(err?.message ?? null);
      setResults((data as Medicine[] | null) ?? []);
      setLoading(false);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return { results: q.length < 2 ? [] : results, loading: q.length >= 2 && loading, error };
}

export async function fetchMedicine(id: string): Promise<Medicine | null> {
  const { data } = await supabase.from('app_medicines').select('*').eq('id', id).maybeSingle();
  return (data as Medicine | null) ?? null;
}

export async function fetchAlternatives(id: string): Promise<Medicine[]> {
  const { data } = await supabase.rpc('app_medicine_alternatives', { p_medicine_id: id });
  return (data as Medicine[] | null) ?? [];
}
