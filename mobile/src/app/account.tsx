import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { LanguageOptions } from '@/components/language-picker';
import { ThemedText } from '@/components/themed-text';
import { Appear, Button, Card, ErrorText, Icon, Screen, SectionTitle, ToggleRow } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useI18n, useT } from '@/lib/i18n';
import { registerForPush, setNotificationPrefs } from '@/lib/push';
import { syncWithLogs } from '@/lib/reminders';
import { supabase, type Reminder } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';
import { deleteMyAccount } from '@/lib/account';

/** Reminder text is written when it is scheduled, so reschedule after a language change. */
async function rescheduleInNewLanguage() {
  const { data } = await supabase.from('app_reminders').select('*');
  await syncWithLogs((data as Reminder[] | null) ?? []);
}

export default function AccountScreen() {
  const theme = useTheme();
  const t = useT();
  const { profile, signOut } = useAuth();
  const initial = (profile?.name ?? '?').trim().slice(0, 1).toUpperCase();
  return (
    <Screen tabs={false}>
      <Appear>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <View style={[styles.avatar, { backgroundColor: theme.primary }]}>
            <ThemedText style={{ fontFamily: Type.display, fontSize: 24, lineHeight: 30, color: theme.onPrimary }}>{initial}</ThemedText>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <ThemedText type="subtitle">{profile?.name ?? t('account.customer')}</ThemedText>
            <ThemedText themeColor="textSecondary">{profile?.phone ? `+${profile.phone.replace(/^\+/, '')}` : ''}</ThemedText>
            {profile?.address ? (
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                {profile.address}
              </ThemedText>
            ) : null}
          </View>
        </Card>
      </Appear>
      <Button title={t('account.edit')} icon="create-outline" variant="secondary" onPress={() => router.push('/edit-profile')} />

      <Appear index={1}>
        <Button title={t('pts.open')} icon="sparkles-outline" variant="secondary" onPress={() => router.push('/points')} />
        <Button title={t('addr.myAddresses')} icon="map-outline" variant="secondary" onPress={() => router.push('/addresses')} />
        <Button title={t('ref.open')} icon="gift-outline" variant="secondary" onPress={() => router.push('/refer')} />
      </Appear>

      <Appear index={1}>
        <NotificationPrefs />
      </Appear>

      <Appear index={1}>
        <Button title={t('fam.manage')} icon="people-outline" variant="secondary" onPress={() => router.push('/family')} />
      </Appear>

      <Appear index={1}>
        <Card>
          <SectionTitle icon="language" title={t('lang.title')} />
          <LanguageOptions onPicked={() => rescheduleInNewLanguage()} />
        </Card>
      </Appear>

      <Appear index={2}>
        <Card>
          <SectionTitle icon="storefront" title={BRAND.pharmacyName} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Icon name="location-outline" size={16} color={theme.textSecondary} />
            <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>
              {BRAND.pharmacyAddress}
            </ThemedText>
          </View>
          <Button title={t('chat.open')} icon="chatbubbles-outline" onPress={() => router.push('/chat')} />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <View style={{ flex: 1 }}>
              <Button
                title={t('chat.whatsapp')}
                icon="logo-whatsapp"
                variant="secondary"
                onPress={() => openWhatsApp(BRAND.pharmacyPhone, t('account.waText'))}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={t('chat.call')} icon="call-outline" variant="secondary" onPress={() => Linking.openURL(`tel:+${BRAND.pharmacyPhone}`)} />
            </View>
          </View>
        </Card>
      </Appear>
      <Button
        title={t('account.privacy')}
        icon="shield-checkmark-outline"
        variant="ghost"
        onPress={() => WebBrowser.openBrowserAsync(`${BRAND.websiteUrl}/privacy`)}
      />
      <Button title={t('account.signOut')} icon="log-out-outline" variant="danger" onPress={signOut} />
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {BRAND.displayName} v{Constants.expoConfig?.version ?? '0.0.0'}
      </ThemedText>
      <DeleteAccount />
    </Screen>
  );
}

function NotificationPrefs() {
  const t = useT();
  const { lang } = useI18n();
  const { profile, refreshProfile } = useAuth();
  const [offers, setOffers] = useState(profile?.notify_offers ?? false);
  const [orders, setOrders] = useState(profile?.notify_orders ?? true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const onPhone = Platform.OS === 'ios' || Platform.OS === 'android';

  async function change(next: { offers?: boolean; orders?: boolean }) {
    setBusy(true);
    setNote(null);
    // Turning something on asks the phone for permission if needed.
    if (next.offers || next.orders) {
      const ok = await registerForPush(lang, true);
      if (!ok && onPhone) setNote(t('notif.blocked'));
    }
    try {
      await setNotificationPrefs(next);
      if (next.offers !== undefined) setOffers(next.offers);
      if (next.orders !== undefined) setOrders(next.orders);
      await refreshProfile();
    } catch (e) {
      setNote(e instanceof Error ? e.message : t('somethingWrong'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <SectionTitle icon="notifications" title={t('notif.sectionTitle')} />
      <ToggleRow
        icon="bag-check-outline"
        title={t('notif.orders')}
        body={t('notif.ordersBody')}
        value={orders}
        disabled={busy}
        onChange={(v) => change({ orders: v })}
      />
      <ToggleRow
        icon="pricetags-outline"
        title={t('notif.offers')}
        body={t('notif.offersBody')}
        value={offers}
        disabled={busy}
        onChange={(v) => change({ offers: v })}
      />
      {!onPhone ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('notif.notOnWeb')}
        </ThemedText>
      ) : null}
      <ErrorText>{note}</ErrorText>
    </Card>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});

// App Store and Google Play require in-app account deletion. Two steps, inline
// (no system alert) so it reads the same on every platform.
function DeleteAccount() {
  const t = useT();
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    const result = await deleteMyAccount();
    if (result === 'ok') {
      await signOut().catch(() => {});
      return;
    }
    setBusy(false);
    setError(t(result === 'open_orders' ? 'del.openOrders' : 'del.failed'));
  }

  if (!open) {
    return (
      <Button title={t('del.button')} icon="trash-outline" variant="ghost" onPress={() => setOpen(true)} />
    );
  }
  return (
    <Card>
      <SectionTitle icon="trash" title={t('del.title')} />
      <ThemedText type="small" themeColor="textSecondary">{t('del.body')}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">{t('del.kept')}</ThemedText>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button title={t('del.confirm')} icon="trash-outline" variant="danger" loading={busy} onPress={confirm} />
      <Button title={t('del.cancel')} variant="secondary" disabled={busy} onPress={() => setOpen(false)} />
    </Card>
  );
}
