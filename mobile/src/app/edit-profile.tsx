import { router } from 'expo-router';

import { ProfileForm } from '@/components/profile-form';
import { Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';

export default function EditProfileScreen() {
  const t = useT();
  return (
    <Screen tabs={false}>
      <ProfileForm submitLabel={t('save')} onSaved={() => router.back()} />
    </Screen>
  );
}
