import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Button, Card, ErrorText, Field, MainAction, Screen, SectionTitle } from '@/components/ui';
import { LanguageSwitch } from '@/components/language-switch';
import { BRAND } from '@/config/brand';
import { Spacing, Type } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { toIndianE164 } from '@/lib/format';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

export default function SignInScreen() {
  const t = useT();
  const { loading: authLoading } = useAuth();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendOtp() {
    setError(null);
    const e164 = toIndianE164(phone);
    if (!e164) {
      setError(t('signin.invalid'));
      return;
    }
    setBusy(true);
    const { error: err } = await supabase.auth.signInWithOtp({ phone: e164 });
    setBusy(false);
    if (err) setError(err.message);
    else setSentTo(e164);
  }

  async function verifyOtp() {
    if (!sentTo) return;
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.auth.verifyOtp({ phone: sentTo, token: otp.trim(), type: 'sms' });
    setBusy(false);
    if (err) setError(err.message);
    // On success the auth listener routes to profile setup or the home tabs.
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen tabs={false}>
        <View style={styles.top}>
          <View style={{ flex: 1 }} />
          <LanguageSwitch />
        </View>
        <Appear style={styles.hero}>
          <ThemedText style={styles.logo}>
            {BRAND.displayName.toLowerCase()}
            <ThemedText style={[styles.logo, { color: BRAND.primaryColor }]}>.</ThemedText>
          </ThemedText>
          <ThemedText type="title" style={{ fontSize: 34, lineHeight: 38 }}>
            {t('signin.hero')}
          </ThemedText>
          <ThemedText themeColor="textSecondary">{t('tagline', { pharmacy: BRAND.pharmacyName })}</ThemedText>
        </Appear>

        {!isSupabaseConfigured ? (
          <Card>
            <ThemedText type="smallBold" themeColor="warning">
              Developer note: set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in mobile/.env.local.
            </ThemedText>
          </Card>
        ) : null}

        <Card>
          {!sentTo ? (
            <>
              <SectionTitle icon="phone-portrait" title={t('signin.title')} />
              <ThemedText type="small" themeColor="textSecondary">
                {t('signin.hint')}
              </ThemedText>
              <Field
                label={t('signin.mobile')}
                placeholder="98765 43210"
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                maxLength={14}
                value={phone}
                onChangeText={setPhone}
                onSubmitEditing={sendOtp}
              />
              <ErrorText>{error}</ErrorText>
              <MainAction title={t('signin.send')} onPress={sendOtp} loading={busy} />
            </>
          ) : (
            <>
              <SectionTitle icon="keypad" title={t('signin.enterCode')} />
              <ThemedText type="small" themeColor="textSecondary">
                {t('signin.sentTo', { phone: sentTo.replace('+91', '+91 ') })}
              </ThemedText>
              <Field
                label={t('signin.codeLabel')}
                placeholder="123456"
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                maxLength={6}
                value={otp}
                onChangeText={setOtp}
                onSubmitEditing={verifyOtp}
              />
              <ErrorText>{error}</ErrorText>
              <MainAction title={t('signin.verify')} onPress={verifyOtp} loading={busy || authLoading} disabled={otp.length < 6} />
              <Button
                title={t('signin.change')}
                variant="secondary"
                onPress={() => {
                  setSentTo(null);
                  setOtp('');
                  setError(null);
                }}
              />
            </>
          )}
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center' },
  hero: { gap: Spacing.three, paddingTop: Spacing.four, paddingBottom: Spacing.three },
  logo: { fontFamily: Type.display, fontSize: 40, lineHeight: 46, letterSpacing: -1 },
});
