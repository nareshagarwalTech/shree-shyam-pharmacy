import { ThemedText } from '@/components/themed-text';
import { ProfileForm } from '@/components/profile-form';
import { Button, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';

export default function ProfileSetupScreen() {
  const { signOut } = useAuth();
  return (
    <Screen tabs={false}>
      <ThemedText type="title">Welcome!</ThemedText>
      <ThemedText themeColor="textSecondary">Tell us who you are so the pharmacy knows who the order is for.</ThemedText>
      <ProfileForm submitLabel="Continue" />
      <Button title="Use a different number" variant="secondary" onPress={signOut} />
    </Screen>
  );
}
