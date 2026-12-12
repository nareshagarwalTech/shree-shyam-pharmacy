import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { translate, type TKey } from '@/lib/i18n';
import { syncReminderNotifications } from '@/lib/notifications';
import { supabase, type Reminder } from '@/lib/supabase';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Units the customer takes per day on average. */
export function unitsPerDay(r: Pick<Reminder, 'times' | 'weekdays' | 'units_per_dose'>): number {
  const daysPerWeek = r.weekdays?.length ? r.weekdays.length : 7;
  return (r.times.length * Number(r.units_per_dose) * daysPerWeek) / 7;
}

/**
 * Estimated date the medicine runs out, counting from when units_left was last
 * saved. Null when the customer didn't enter a count.
 */
export function runOutDate(r: Reminder): Date | null {
  if (r.units_left == null) return null;
  const perDay = unitsPerDay(r);
  if (perDay <= 0) return null;
  return new Date(new Date(r.updated_at).getTime() + (Number(r.units_left) / perDay) * DAY_MS);
}

export function daysLeft(r: Reminder, now = new Date()): number | null {
  const out = runOutDate(r);
  if (!out) return null;
  return Math.max(0, Math.floor((out.getTime() - now.getTime()) / DAY_MS));
}

export function needsRefill(r: Reminder, now = new Date()): boolean {
  const d = daysLeft(r, now);
  return r.active && d != null && d <= r.refill_alert_days;
}

/** YYYY-MM-DD in the phone's time zone. */
export function localIsoDate(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function takesOn(r: Pick<Reminder, 'active' | 'start_date' | 'end_date' | 'weekdays'>, date: Date): boolean {
  if (!r.active) return false;
  const iso = localIsoDate(date);
  if (iso < r.start_date) return false;
  if (r.end_date && iso > r.end_date) return false;
  return !r.weekdays?.length || r.weekdays.includes(date.getDay() + 1);
}

export interface Dose {
  time: string;
  reminder: Reminder;
}

/** Today's doses in time order. */
export function dosesFor(reminders: Reminder[], date = new Date()): Dose[] {
  return reminders
    .filter((r) => takesOn(r, date))
    .flatMap((r) => r.times.map((time) => ({ time, reminder: r })))
    .sort((a, b) => a.time.localeCompare(b.time));
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Short weekday name; 1 = Sunday … 7 = Saturday, as stored. */
export function weekdayLabel(day: number): string {
  return translate(`wd.${day - 1}` as TKey);
}

/** Reschedules notifications, skipping nudges for doses already logged. */
export async function syncWithLogs(rows: Reminder[]): Promise<void> {
  const since = new Date(Date.now() - 2 * DAY_MS).toISOString();
  const { data } = await supabase.from('app_dose_logs').select('reminder_id, scheduled_for').gte('scheduled_for', since);
  const logged = new Set(
    ((data as { reminder_id: string; scheduled_for: string }[] | null) ?? []).map(
      (l) => `${l.reminder_id}@${new Date(l.scheduled_for).toISOString()}`,
    ),
  );
  await syncReminderNotifications(rows, logged);
}

export function useReminders() {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.from('app_reminders').select('*').order('created_at');
    const rows = (data as Reminder[] | null) ?? [];
    setError(err?.message ?? null);
    setReminders(rows);
    setLoading(false);
    if (!err) syncWithLogs(rows).catch(() => {});
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { reminders, loading, error, reload: load };
}
