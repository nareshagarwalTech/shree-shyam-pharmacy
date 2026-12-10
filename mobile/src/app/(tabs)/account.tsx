import Constants from 'expo-constants';
import { router } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, Screen } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { useAuth } from '@/lib/auth';
import { openWhatsApp } from '@/lib/whatsapp';

export default function AccountScreen() {
  const { profile, signOut } = useAuth();
  return (
    <Screen>
      <ThemedText type="title">Account</ThemedText>
      <Card>
        <ThemedText type="subtitle">{profile?.name ?? 'Customer'}</ThemedText>
        <ThemedText themeColor="textSecondary">{profile?.phone ? `+${profile.phone.replace(/^\+/, '')}` : ''}</ThemedText>
        {profile?.address ? <ThemedText type="small">{profile.address}</ThemedText> : null}
        <Button title="Edit details" variant="secondary" onPress={() => router.push('/edit-profile')} />
      </Card>
      <Card>
        <ThemedText type="subtitle">{BRAND.pharmacyName}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {BRAND.pharmacyAddress}
        </ThemedText>
        <Button
          title="Chat with the pharmacist"
          variant="secondary"
          onPress={() => openWhatsApp(BRAND.pharmacyPhone, 'Hello, I have a question about my medicines.')}
        />
      </Card>
      <Button title="Sign out" variant="danger" onPress={signOut} />
      <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
        {BRAND.displayName} v{Constants.expoConfig?.version ?? '0.0.0'}
      </ThemedText>
    </Screen>
  );
}
