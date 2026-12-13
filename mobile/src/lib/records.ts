import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { IconName } from '@/components/ui';
import { currentLocale, translate } from '@/lib/i18n';
import { supabase, type HealthRecord, type RecordKind } from '@/lib/supabase';

export function recordKindLabel(kind: RecordKind): string {
  return translate(`kind.${kind}`);
}

export const KIND_ICON: Record<RecordKind, IconName> = {
  prescription: 'document-text',
  lab_report: 'flask',
  scan: 'scan',
  discharge: 'bed',
  bill: 'receipt',
  vaccination: 'bandage',
  insurance: 'shield-checkmark',
  other: 'folder',
};

/** Matches title, doctor / lab and note, case-insensitively. */
export function matchesRecord(r: { title: string; provider: string | null; note: string | null }, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [r.title, r.provider, r.note].some((x) => x?.toLowerCase().includes(s));
}

export function useHealthRecords(kind?: RecordKind) {
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    let q = supabase
      .from('app_health_records')
      .select('*')
      .order('record_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });
    if (kind) q = q.eq('kind', kind);
    const { data, error: err } = await q;
    setError(err?.message ?? null);
    setRecords((data as HealthRecord[] | null) ?? []);
    setLoading(false);
  }, [kind]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { records, loading, error, reload: load };
}

/** Accepts "2026-12-01", "01/12/2026" or "1-12-2026"; returns ISO date or null. */
export function parseDateInput(s: string): string | null {
  const t = s.trim();
  if (!t) return null;
  let y: number, m: number, d: number;
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const dmy = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00`).toLocaleDateString(currentLocale(), { day: '2-digit', month: 'short', year: 'numeric' });
}
