import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { DarkTheme, router, Stack, ThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Colors, Type } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CartProvider, useCart } from '@/lib/cart';
import { fetchMedicine } from '@/lib/medicines';
import { addRefillTapListener } from '@/lib/notifications';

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
  });
  const fontsReady = fontsLoaded || !!fontError;

  useEffect(() => {
    if (initialized && fontsReady) SplashScreen.hideAsync();
  }, [initialized, fontsReady]);

  // Tapping a "running low" notification puts the medicine in the cart.
  useEffect(() => {
    const sub = addRefillTapListener(async (data) => {
      const med = data.medicineId ? await fetchMedicine(data.medicineId) : null;
      add(med, data.medicineName);
      router.navigate('/');
    });
    return () => sub.remove();
  }, [add]);

  if (!initialized || !fontsReady) return null;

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
        headerTitleStyle: { fontFamily: Type.display, fontSize: 18 },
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
        <Stack.Screen name="order/[id]" options={{ headerShown: true, title: 'Order details', headerBackTitle: 'Back' }} />
        <Stack.Screen name="edit-profile" options={{ headerShown: true, title: 'Your details', presentation: 'modal' }} />
        <Stack.Screen name="account" options={{ headerShown: true, title: 'Account', headerBackTitle: 'Back' }} />
        <Stack.Screen name="medicine/[id]" options={{ headerShown: true, title: 'Medicine', headerBackTitle: 'Back' }} />
        <Stack.Screen name="record/new" options={{ headerShown: true, title: 'Add to health locker', presentation: 'modal' }} />
        <Stack.Screen name="record/[id]" options={{ headerShown: true, title: 'Saved record', headerBackTitle: 'Back' }} />
        <Stack.Screen name="reminder/[id]" options={{ headerShown: true, title: 'Medicine reminder', presentation: 'modal' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <AuthProvider>
        <CartProvider>
          <RootNavigator />
        </CartProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
