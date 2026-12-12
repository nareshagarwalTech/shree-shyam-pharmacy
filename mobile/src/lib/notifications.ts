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
 */

const supported = Platform.OS === 'ios' || Platform.OS === 'android';
const CHANNEL = 'medicine-reminders';

export type ReminderNotificationData =
  | { kind: 'dose'; reminderId: string }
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

export async function syncReminderNotifications(reminders: Reminder[]): Promise<void> {
  if (!supported) return;
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return;

  // This app schedules nothing else locally, so a full reset keeps it simple.
  await Notifications.cancelAllScheduledNotificationsAsync();

  for (const r of reminders.filter((x) => x.active)) {
    const body = r.dose ? `${r.medicine_name} · ${r.dose}` : r.medicine_name;
    for (const t of r.times) {
      const [hour, minute] = t.split(':').map(Number);
      const content = {
        title: translate('notif.doseTitle'),
        body,
        data: { kind: 'dose', reminderId: r.id } satisfies ReminderNotificationData,
      };
      if (!r.weekdays?.length) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNEL },
        });
      } else {
        for (const weekday of r.weekdays) {
          await Notifications.scheduleNotificationAsync({
            content,
            trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday, hour, minute, channelId: CHANNEL },
          });
        }
      }
    }

    const alertAt = refillAlertDate(r);
    if (alertAt && alertAt.getTime() > Date.now()) {
      await Notifications.scheduleNotificationAsync({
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
      });
    }
  }
}

export function addRefillTapListener(onRefill: (data: Extract<ReminderNotificationData, { kind: 'refill' }>) => void) {
  if (!supported) return { remove: () => {} };
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as ReminderNotificationData | undefined;
    if (data?.kind === 'refill') onRefill(data);
  });
}
