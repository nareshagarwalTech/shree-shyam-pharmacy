import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Card, ErrorText, Field, MainAction } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

export function ProfileForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: () => void }) {
  const { profile, refreshProfile } = useAuth();
  const t = useT();
  const [name, setName] = useState(profile?.name ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [landmark, setLandmark] = useState(profile?.landmark ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (name.trim().length < 2) {
      setError(t('profile.nameRequired'));
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.rpc('app_save_profile', {
      p_name: name,
      p_address: address,
      p_landmark: landmark,
    });
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    await refreshProfile();
    setBusy(false);
    onSaved?.();
  }

  return (
    <Card>
      <Field label={t('profile.name')} placeholder={t('profile.namePh')} value={name} onChangeText={setName} autoComplete="name" />
      <Field
        label={t('profile.address')}
        placeholder={t('profile.addressPh')}
        value={address}
        onChangeText={setAddress}
        multiline
        hint={t('profile.addressHint')}
      />
      <Field label={t('profile.landmark')} placeholder={t('profile.landmarkPh')} value={landmark} onChangeText={setLandmark} />
      <ErrorText>{error}</ErrorText>
      <MainAction title={submitLabel} onPress={save} loading={busy} />
      <ThemedText type="small" themeColor="textSecondary">
        {t('profile.privacy', { pharmacy: BRAND.pharmacyName })}
      </ThemedText>
    </Card>
  );
}
