import Constants from 'expo-constants';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { LanguageOptions } from '@/components/language-picker';
import { ThemedText } from '@/components/themed-text';
import { Appear, Button, Card, Icon, Screen, SectionTitle } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { syncReminderNotifications } from '@/lib/notifications';
import { supabase, type Reminder } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

/** Reminder text is written when it is scheduled, so reschedule after a language change. */
async function rescheduleInNewLanguage() {
  const { data } = await supabase.from('app_reminders').select('*');
  await syncReminderNotifications((data as Reminder[] | null) ?? []);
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
          <Button
            title={t('account.chat')}
            icon="logo-whatsapp"
            variant="secondary"
            onPress={() => openWhatsApp(BRAND.pharmacyPhone, t('account.waText'))}
          />
        </Card>
      </Appear>
      <Button title={t('account.signOut')} icon="log-out-outline" variant="danger" onPress={signOut} />
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {BRAND.displayName} v{Constants.expoConfig?.version ?? '0.0.0'}
      </ThemedText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
