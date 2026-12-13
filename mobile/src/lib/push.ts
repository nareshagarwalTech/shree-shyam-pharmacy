import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

import type { Lang } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

/**
 * Push notifications from the pharmacy (offers, order updates), sent by the
 * website's server through Expo's push service (migration 031). Reminders
 * stay local (lib/notifications.ts) and need none of this.
 *
 * Needs an EAS project ID (EAS_PROJECT_ID at build time, see app.config.ts)
 * plus Firebase (Android) and Apple push keys uploaded to that EAS project.
 * Without them registration quietly does nothing.
 */

const supported = (Platform.OS === 'ios' || Platform.OS === 'android') && Device.isDevice;

export type PushData = { kind: 'offer'; offerId: string } | { kind: 'order'; orderId: string } | { kind: 'chat' };

let lastToken: string | null = null;

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

async function setupChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('orders', { name: 'Order updates', importance: AndroidImportance.HIGH });
  await Notifications.setNotificationChannelAsync('offers', { name: 'Offers', importance: AndroidImportance.DEFAULT });
}

/**
 * Registers this phone for pushes. Asks for permission only when `ask` is
 * true (the customer just turned something on); otherwise uses permission
 * already given. Safe to call often.
 */
export async function registerForPush(lang: Lang, ask = false): Promise<boolean> {
  if (!supported) return false;
  const id = projectId();
  if (!id) return false;
  await setupChannels();
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && ask && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return false;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    lastToken = token;
    const { error } = await supabase.rpc('app_register_push_token', {
      p_token: token,
      p_platform: Platform.OS,
      p_lang: lang,
    });
    return !error;
  } catch {
    return false;
  }
}

/** Before sign-out, so this phone stops getting the account's pushes. */
export async function unregisterPush(): Promise<void> {
  if (!lastToken) return;
  await supabase.rpc('app_unregister_push_token', { p_token: lastToken });
  lastToken = null;
}

export async function setNotificationPrefs(prefs: { offers?: boolean; orders?: boolean }) {
  const { data, error } = await supabase.rpc('app_set_notification_prefs', {
    p_offers: prefs.offers ?? null,
    p_orders: prefs.orders ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Tapping a pharmacy push: offers open the Offers screen, order updates open the order. */
export function addPushTapListener(onTap: (data: PushData) => void) {
  if (!supported) return { remove: () => {} };
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as PushData | undefined;
    if (data?.kind === 'offer' || data?.kind === 'order') onTap(data);
  });
}
