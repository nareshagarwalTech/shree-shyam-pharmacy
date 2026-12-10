import { router } from 'expo-router';

import { ProfileForm } from '@/components/profile-form';
import { Screen } from '@/components/ui';

export default function EditProfileScreen() {
  return (
    <Screen>
      <ProfileForm submitLabel="Save" onSaved={() => router.back()} />
    </Screen>
  );
}
