import { useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';

export function ProfileForm({ submitLabel, onSaved }: { submitLabel: string; onSaved?: () => void }) {
  const { profile, refreshProfile } = useAuth();
  const [name, setName] = useState(profile?.name ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [landmark, setLandmark] = useState(profile?.landmark ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (name.trim().length < 2) {
      setError('Please enter your name.');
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
      <Field label="Your name" placeholder="Full name" value={name} onChangeText={setName} autoComplete="name" />
      <Field
        label="Delivery address"
        placeholder="Flat / house no., building, street, area"
        value={address}
        onChangeText={setAddress}
        multiline
        hint="Optional. Needed only for home delivery."
      />
      <Field label="Landmark" placeholder="Near …" value={landmark} onChangeText={setLandmark} />
      <ErrorText>{error}</ErrorText>
      <Button title={submitLabel} onPress={save} loading={busy} />
      <ThemedText type="small" themeColor="textSecondary">
        Your details are only shared with Shree Shyam Pharmacy.
      </ThemedText>
    </Card>
  );
}
