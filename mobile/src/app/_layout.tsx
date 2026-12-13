import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import {
  NotoSansDevanagari_400Regular,
  NotoSansDevanagari_500Medium,
  NotoSansDevanagari_600SemiBold,
  NotoSansDevanagari_700Bold,
} from '@expo-google-fonts/noto-sans-devanagari';
import {
  NotoSansTelugu_400Regular,
  NotoSansTelugu_500Medium,
  NotoSansTelugu_600SemiBold,
  NotoSansTelugu_700Bold,
} from '@expo-google-fonts/noto-sans-telugu';
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Colors, Type } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CartProvider, useCart } from '@/lib/cart';
import { I18nProvider, scriptFont, useI18n } from '@/lib/i18n';
import { LanguagePicker } from '@/components/language-picker';
import { fetchMedicine } from '@/lib/medicines';
import { logDose } from '@/lib/doses';
import { addDoseActionListener, addRefillTapListener } from '@/lib/notifications';
import { addPushTapListener, registerForPush } from '@/lib/push';

SplashScreen.preventAutoHideAsync();

const kit = Colors.dark;
const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: kit.primary,
    background: kit.background,
    card: kit.background,
    text: kit.text,
    border: kit.border,
  },
};

function RootNavigator() {
  const { loading, initialized, session, profile } = useAuth();

  const { add } = useCart();
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_500Medium,
    NotoSansDevanagari_600SemiBold,
    NotoSansDevanagari_700Bold,
    NotoSansTelugu_400Regular,
    NotoSansTelugu_500Medium,
    NotoSansTelugu_600SemiBold,
    NotoSansTelugu_700Bold,
  });
  const { t, lang, chosen, ready: langReady } = useI18n();
  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (initialized && fontsReady && langReady) SplashScreen.hideAsync();
  }, [initialized, fontsReady, langReady]);

  // Tapping a "running low" notification puts the medicine in the cart.
  useEffect(() => {
    const sub = addRefillTapListener(async (data) => {
      const med = data.medicineId ? await fetchMedicine(data.medicineId) : null;
      add(med, data.medicineName);
      router.navigate('/');
    });
    return () => sub.remove();
  }, [add]);

  // Pharmacy pushes: keep this phone registered (in the current language)
  // and open the right screen when one is tapped.
  const signedIn = !!session && !!profile;
  useEffect(() => {
    if (signedIn) registerForPush(lang);
  }, [signedIn, lang]);

  // Taken / Skip on a dose notification logs it; tapping the notification opens Refills.
  useEffect(() => {
    if (!signedIn) return;
    const sub = addDoseActionListener((reminderId, doseAt, action) => {
      if (action === 'open') router.navigate('/reminders');
      else logDose(reminderId, doseAt, action).catch(() => {});
    });
    return () => sub.remove();
  }, [signedIn]);

  useEffect(() => {
    const sub = addPushTapListener((data) => {
      if (data.kind === 'order') router.push({ pathname: '/order/[id]', params: { id: data.orderId } });
      else if (data.kind === 'chat') router.push('/chat');
      else router.push('/offers');
    });
    return () => sub.remove();
  }, []);

  if (!initialized || !fontsReady || !langReady) return null;
  // First launch on this device: pick a language before anything else.
  if (!chosen) return <LanguagePicker />;

  // While a fresh sign-in is still loading the profile, stay on sign-in
  // instead of flashing the profile setup screen.
  const signedOut = !session || (loading && !profile);
  const needsProfile = !!session && !profile && !loading;
  const ready = !!session && !!profile;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerTintColor: kit.text,
        headerStyle: { backgroundColor: kit.background },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: scriptFont(Type.display, lang), fontSize: 18 },
        contentStyle: { backgroundColor: kit.background },
      }}>
      <Stack.Protected guard={signedOut}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      <Stack.Protected guard={needsProfile}>
        <Stack.Screen name="profile-setup" />
      </Stack.Protected>
      <Stack.Protected guard={ready}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="order/[id]" options={{ headerShown: true, title: t('hdr.orderDetails'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="edit-profile" options={{ headerShown: true, title: t('hdr.yourDetails'), presentation: 'modal' }} />
        <Stack.Screen name="account" options={{ headerShown: true, title: t('hdr.account'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="medicine/[id]" options={{ headerShown: true, title: t('hdr.medicine'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="record/new" options={{ headerShown: true, title: t('hdr.addToLocker'), presentation: 'modal' }} />
        <Stack.Screen name="record/[id]" options={{ headerShown: true, title: t('hdr.savedRecord'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="share/new" options={{ headerShown: true, title: t('hdr.shareNew'), presentation: 'modal' }} />
        <Stack.Screen name="share/index" options={{ headerShown: true, title: t('hdr.shareLinks'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="family" options={{ headerShown: true, title: t('fam.title'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="offers" options={{ headerShown: true, title: t('hdr.offers'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="chat" options={{ headerShown: true, title: t('hdr.chat'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="refer" options={{ headerShown: true, title: t('hdr.refer'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="receipts" options={{ headerShown: true, title: t('hdr.receipts'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="addresses" options={{ headerShown: true, title: t('hdr.addresses'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="address/edit" options={{ headerShown: true, title: t('hdr.addressEdit'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="points" options={{ headerShown: true, title: t('hdr.points'), headerBackTitle: t('hdr.back') }} />
        <Stack.Screen name="reminder/[id]" options={{ headerShown: true, title: t('hdr.reminder'), presentation: 'modal' }} />
      </Stack.Protected>
      {/* Invite links work signed in or out. */}
      <Stack.Screen name="r/[code]" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <I18nProvider>
        <AuthProvider>
          <CartProvider>
            <RootNavigator />
          </CartProvider>
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
