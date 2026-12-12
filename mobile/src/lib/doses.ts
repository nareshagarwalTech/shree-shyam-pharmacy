import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { cancelNudge } from '@/lib/notifications';
import { takesOn } from '@/lib/reminders';
import { supabase, type DoseLog, type Reminder } from '@/lib/supabase';

/** Taken / skipped doses (migration 033). */

export type DoseStatus = 'taken' | 'skipped';

/** The dose's moment as an ISO string: local date + 'HH:MM'. */
export function doseMoment(date: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

export function doseKey(reminderId: string, at: Date): string {
  return `${reminderId}@${at.toISOString()}`;
}

export function useDoseLogs(days = 7) {
  const [logs, setLogs] = useState<Map<string, DoseStatus>>(new Map());
  const load = useCallback(async () => {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data } = await supabase
      .from('app_dose_logs')
      .select('reminder_id, scheduled_for, status')
      .gte('scheduled_for', since);
    const map = new Map<string, DoseStatus>();
    for (const l of (data as Pick<DoseLog, 'reminder_id' | 'scheduled_for' | 'status'>[] | null) ?? []) {
      map.set(doseKey(l.reminder_id, new Date(l.scheduled_for)), l.status);
    }
    setLogs(map);
  }, [days]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { logs, setLogs, reload: load };
}

export async function logDose(reminderId: string, at: Date, status: DoseStatus): Promise<Reminder> {
  const { data, error } = await supabase
    .rpc('app_log_dose', { p_reminder_id: reminderId, p_scheduled_for: at.toISOString(), p_status: status })
    .single();
  if (error) throw new Error(error.message);
  await cancelNudge(reminderId, at).catch(() => {});
  return data as Reminder;
}

export interface Adherence {
  expected: number;
  taken: number;
  skipped: number;
  /** Last `days` days, oldest first: 'taken' | 'skipped' | 'missed' | 'none' (no dose that day) | 'later' (today, not yet due). */
  daily: ('taken' | 'partial' | 'skipped' | 'missed' | 'none' | 'later')[];
}

/** Doses due in the last `days` days (including today up to now) and how many were logged. */
export function adherence(r: Reminder, logs: Map<string, DoseStatus>, days = 7, now = new Date()): Adherence {
  let expected = 0;
  let taken = 0;
  let skipped = 0;
  const daily: Adherence['daily'] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(now);
    day.setDate(now.getDate() - i);
    if (!takesOn({ ...r, active: true }, day)) {
      daily.push('none');
      continue;
    }
    let due = 0;
    let t = 0;
    let s = 0;
    for (const time of r.times) {
      const at = doseMoment(day, time);
      if (at.getTime() > now.getTime()) continue;
      due += 1;
      const st = logs.get(doseKey(r.id, at));
      if (st === 'taken') t += 1;
      else if (st === 'skipped') s += 1;
    }
    expected += due;
    taken += t;
    skipped += s;
    if (due === 0) daily.push('later');
    else if (t === due) daily.push('taken');
    else if (t > 0) daily.push('partial');
    else if (s > 0) daily.push('skipped');
    else daily.push('missed');
  }
  return { expected, taken, skipped, daily };
}
