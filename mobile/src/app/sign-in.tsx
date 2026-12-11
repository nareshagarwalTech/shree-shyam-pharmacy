import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Spacing, Type } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { toIndianE164 } from '@/lib/format';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export default function SignInScreen() {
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
      setError('Enter a valid 10-digit Indian mobile number.');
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
        <View style={styles.hero}>
          <ThemedText style={styles.logo}>
            {BRAND.displayName.toLowerCase()}
            <ThemedText style={[styles.logo, { color: BRAND.primaryColor }]}>.</ThemedText>
          </ThemedText>
          <ThemedText type="title" style={{ fontSize: 34, lineHeight: 38 }}>
            Medicines,{'\n'}sorted.
          </ThemedText>
          <ThemedText themeColor="textSecondary">{BRAND.tagline}</ThemedText>
        </View>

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
              <ThemedText type="subtitle">Sign in with your phone</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                We&apos;ll text you a 6-digit code. Use the number you give the pharmacy so we can find your past bills.
              </ThemedText>
              <Field
                label="Mobile number"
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
              <Button title="Send code" onPress={sendOtp} loading={busy} />
            </>
          ) : (
            <>
              <ThemedText type="subtitle">Enter the code</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Sent to {sentTo.replace('+91', '+91 ')}
              </ThemedText>
              <Field
                label="6-digit code"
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
              <Button title="Verify and continue" onPress={verifyOtp} loading={busy || authLoading} disabled={otp.length < 6} />
              <Button
                title="Change number"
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
  hero: { gap: Spacing.three, paddingTop: Spacing.six, paddingBottom: Spacing.three },
  logo: { fontFamily: Type.display, fontSize: 40, lineHeight: 46, letterSpacing: -1 },
});
