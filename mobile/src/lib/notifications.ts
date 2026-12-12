import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import { BRAND } from '@/config/brand';
import { translate } from '@/lib/i18n';
import type { Reminder } from '@/lib/supabase';

/**
 * Medicine reminders are LOCAL notifications scheduled on the phone, so they
 * work offline and need no push server. The reminders table is the source of
 * truth; every load re-syncs the schedule from it.
 *
 * Each dose notification has Taken / Skip buttons. If a dose isn't logged,
 * a nudge follows 30 minutes later. Nudges are one-off notifications for the
 * next two days (refreshed whenever the app syncs), so logging a dose can
 * cancel that day's nudge.
 */

const supported = Platform.OS === 'ios' || Platform.OS === 'android';
const CHANNEL = 'medicine-reminders';
export const DOSE_CATEGORY = 'dose';
const NUDGE_MINUTES = 30;
const NUDGE_DAYS = 2;
/** iOS keeps at most 64 pending notifications per app; leave headroom. */
const BUDGET = 60;
/** Courses ending within this many days are scheduled day by day so they stop on time. */
const DATED_DAYS = 14;

export type ReminderNotificationData =
  | { kind: 'dose'; reminderId: string; time: string; nudge?: boolean }
  | { kind: 'refill'; reminderId: string; medicineId: string | null; medicineName: string };

if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Taken / Skip buttons on dose notifications, in the current language. */
async function setupDoseActions() {
  await Notifications.setNotificationCategoryAsync(DOSE_CATEGORY, [
    { identifier: 'taken', buttonTitle: translate('dose.taken'), options: { opensAppToForeground: true } },
    { identifier: 'skipped', buttonTitle: translate('dose.skip'), options: { opensAppToForeground: true } },
  ]);
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!supported) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Medicine reminders',
      importance: AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

function refillAlertDate(r: Reminder): Date | null {
  if (r.units_left == null) return null;
  const daysPerWeek = r.weekdays?.length ? r.weekdays.length : 7;
  const perDay = (r.times.length * Number(r.units_per_dose) * daysPerWeek) / 7;
  if (perDay <= 0) return null;
  const runOut = new Date(r.updated_at).getTime() + (Number(r.units_left) / perDay) * 86_400_000;
  const alert = new Date(runOut - r.refill_alert_days * 86_400_000);
  alert.setHours(9, 0, 0, 0);
  return alert;
}

function localIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function takes(r: Reminder, day: Date): boolean {
  const iso = localIso(day);
  if (iso < r.start_date) return false;
  if (r.end_date && iso > r.end_date) return false;
  return !r.weekdays?.length || r.weekdays.includes(day.getDay() + 1);
}

function at(day: Date, hhmm: string, plusMinutes = 0): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m + plusMinutes, 0, 0);
  return d;
}

export function nudgeId(reminderId: string, doseAt: Date): string {
  return `nudge:${reminderId}:${doseAt.toISOString()}`;
}

/** Called after a dose is logged so its "did you take it?" nudge doesn't fire. */
export async function cancelNudge(reminderId: string, doseAt: Date): Promise<void> {
  if (!supported) return;
  await Notifications.cancelScheduledNotificationAsync(nudgeId(reminderId, doseAt));
}

type Planned = { priority: number; request: Notifications.NotificationRequestInput };

/**
 * Re-schedules everything from the reminders list. `logged` holds keys of
 * doses already logged (`<reminderId>@<ISO time>`) so their nudges are skipped.
 */
export async function syncReminderNotifications(reminders: Reminder[], logged: Set<string> = new Set()): Promise<void> {
  if (!supported) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;
  await setupDoseActions();

  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const plan: Planned[] = [];

  for (const r of reminders.filter((x) => x.active)) {
    if (r.end_date && r.end_date < localIso(now)) continue; // course finished
    const body = r.dose ? `${r.medicine_name} · ${r.dose}` : r.medicine_name;
    const dated = !!r.end_date && (new Date(`${r.end_date}T00:00:00`).getTime() - today.getTime()) / 86_400_000 < DATED_DAYS;

    for (const time of r.times) {
      const [hour, minute] = time.split(':').map(Number);
      const content: Notifications.NotificationContentInput = {
        title: translate('notif.doseTitle'),
        body,
        categoryIdentifier: DOSE_CATEGORY,
        data: { kind: 'dose', reminderId: r.id, time } satisfies ReminderNotificationData,
      };

      if (dated) {
        // Short course: one notification per remaining day, so it stops at the end date.
        for (let i = 0; i < DATED_DAYS; i++) {
          const day = new Date(today);
          day.setDate(today.getDate() + i);
          const when = at(day, time);
          if (when <= now || !takes(r, day)) continue;
          plan.push({ priority: 1 + i, request: { content, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNEL } } });
        }
      } else if (!r.weekdays?.length) {
        plan.push({ priority: 0, request: { content, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNEL } } });
      } else {
        for (const weekday of r.weekdays) {
          plan.push({ priority: 0, request: { content, trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute, channelId: CHANNEL } } });
        }
      }

      // Missed-dose nudges for the next two days.
      for (let i = 0; i < NUDGE_DAYS; i++) {
        const day = new Date(today);
        day.setDate(today.getDate() + i);
        if (!takes(r, day)) continue;
        const doseAt = at(day, time);
        const nudgeAt = at(day, time, NUDGE_MINUTES);
        if (nudgeAt <= now || logged.has(`${r.id}@${doseAt.toISOString()}`)) continue;
        plan.push({
          priority: 20 + i,
          request: {
            identifier: nudgeId(r.id, doseAt),
            content: {
              title: translate('dose.nudgeTitle', { name: r.medicine_name }),
              body: translate('dose.nudgeBody'),
              categoryIdentifier: DOSE_CATEGORY,
              data: { kind: 'dose', reminderId: r.id, time, nudge: true } satisfies ReminderNotificationData,
            },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: nudgeAt, channelId: CHANNEL },
          },
        });
      }
    }

    const alertAt = refillAlertDate(r);
    if (alertAt && alertAt.getTime() > Date.now()) {
      plan.push({
        priority: 10,
        request: {
          content: {
            title: translate('notif.lowTitle', { name: r.medicine_name }),
            body: translate('notif.lowBody', { pharmacy: BRAND.pharmacyName }),
            data: {
              kind: 'refill',
              reminderId: r.id,
              medicineId: r.medicine_id,
              medicineName: r.medicine_name,
            } satisfies ReminderNotificationData,
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: alertAt, channelId: CHANNEL },
        },
      });
    }
  }

  // This app schedules nothing else locally, so a full reset keeps it simple.
  await Notifications.cancelAllScheduledNotificationsAsync();
  plan.sort((a, b) => a.priority - b.priority);
  for (const p of plan.slice(0, BUDGET)) {
    await Notifications.scheduleNotificationAsync(p.request);
  }
}

export function addRefillTapListener(onRefill: (data: Extract<ReminderNotificationData, { kind: 'refill' }>) => void) {
  if (!supported) return { remove: () => {} };
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as ReminderNotificationData | undefined;
    if (data?.kind === 'refill') onRefill(data);
  });
}

/**
 * Taken / Skip pressed on a dose notification (or the notification itself
 * tapped, with action 'open'). `doseAt` is the dose's scheduled time on the
 * day the notification fired.
 */
export function addDoseActionListener(
  onAction: (reminderId: string, doseAt: Date, action: 'taken' | 'skipped' | 'open') => void,
) {
  if (!supported) return { remove: () => {} };
  const handle = (response: Notifications.NotificationResponse) => {
    const data = response.notification.request.content.data as ReminderNotificationData | undefined;
    if (data?.kind !== 'dose') return;
    const fired = new Date(response.notification.date);
    const doseAt = at(fired, data.time);
    // A nudge fires 30 minutes after the dose; near midnight that can be the next day.
    if (doseAt.getTime() > fired.getTime()) doseAt.setDate(doseAt.getDate() - 1);
    const action =
      response.actionIdentifier === 'taken' ? 'taken' : response.actionIdentifier === 'skipped' ? 'skipped' : 'open';
    onAction(data.reminderId, doseAt, action);
  };
  // The app may have been closed when the button was pressed.
  const last = Notifications.getLastNotificationResponse();
  if (last) {
    handle(last);
    Notifications.clearLastNotificationResponse();
  }
  return Notifications.addNotificationResponseReceivedListener(handle);
}
