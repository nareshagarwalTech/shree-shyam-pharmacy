import { DefaultTheme, router, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/lib/auth';
import { CartProvider, useCart } from '@/lib/cart';
import { fetchMedicine } from '@/lib/medicines';
import { addRefillTapListener } from '@/lib/notifications';

SplashScreen.preventAutoHideAsync();

const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Colors.light.primary,
    background: Colors.light.background,
    card: Colors.light.backgroundElement,
    text: Colors.light.text,
    border: Colors.light.border,
  },
};

function RootNavigator() {
  const { loading, initialized, session, profile } = useAuth();

  const { add } = useCart();

  useEffect(() => {
    if (initialized) SplashScreen.hideAsync();
  }, [initialized]);

  // Tapping a "running low" notification puts the medicine in the cart.
  useEffect(() => {
    const sub = addRefillTapListener(async (data) => {
      const med = data.medicineId ? await fetchMedicine(data.medicineId) : null;
      add(med, data.medicineName);
      router.navigate('/');
    });
    return () => sub.remove();
  }, [add]);

  if (!initialized) return null;

  // While a fresh sign-in is still loading the profile, stay on sign-in
  // instead of flashing the profile setup screen.
  const signedOut = !session || (loading && !profile);
  const needsProfile = !!session && !profile && !loading;
  const ready = !!session && !!profile;

  return (
    <Stack screenOptions={{ headerShown: false, headerTintColor: Colors.light.primaryDark }}>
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
      <StatusBar style="dark" />
      <AuthProvider>
        <CartProvider>
          <RootNavigator />
        </CartProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
