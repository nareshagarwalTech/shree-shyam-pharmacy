import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Screen, Segmented } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { parseDateInput } from '@/lib/records';
import { supabase, type RecordKind } from '@/lib/supabase';

const MAX_FILES = 6;

export default function NewRecordScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const [kind, setKind] = useState<RecordKind>('prescription');
  const [title, setTitle] = useState('');
  const [provider, setProvider] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<(PickedImage & { name?: string })[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function addPhoto(source: 'camera' | 'library') {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Please allow access in Settings to add a photo.');
      return;
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, selectionLimit: MAX_FILES - files.length });
    if (res.canceled) return;
    setFiles((prev) => [...prev, ...res.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType }))].slice(0, MAX_FILES));
  }

  async function addPdf() {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', multiple: true, copyToCacheDirectory: true });
    if (res.canceled) return;
    setFiles((prev) =>
      [...prev, ...res.assets.map((a) => ({ uri: a.uri, mimeType: 'application/pdf', name: a.name }))].slice(0, MAX_FILES),
    );
  }

  async function save() {
    if (!session) return;
    setError(null);
    if (title.trim().length === 0) {
      setError('Give it a name, e.g. "Dr. Rao – thyroid" or "CBC report".');
      return;
    }
    const isoDate = parseDateInput(date);
    if (date.trim() && !isoDate) {
      setError('Enter the date as DD/MM/YYYY.');
      return;
    }
    if (files.length === 0) {
      setError('Add at least one photo or PDF.');
      return;
    }
    setBusy(true);
    try {
      const paths = await uploadPrescriptions(session.user.id, files, 'records');
      const { error: err } = await supabase.from('app_health_records').insert({
        kind,
        title: title.trim(),
        provider: provider.trim() || null,
        record_date: isoDate,
        note: note.trim() || null,
        file_paths: paths,
      });
      if (err) throw new Error(err.message);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen tabs={false}>
      <Segmented
        options={[
          { value: 'prescription', label: 'Prescription' },
          { value: 'lab_report', label: 'Lab report' },
          { value: 'other', label: 'Other' },
        ]}
        value={kind}
        onChange={setKind}
      />
      <Card>
        <ThemedText type="smallBold">Files</ThemedText>
        <View style={styles.thumbs}>
          {files.map((f, i) => (
            <View key={f.uri} style={{ position: 'relative' }}>
              {f.mimeType === 'application/pdf' ? (
                <View style={[styles.thumb, styles.pdf, { borderColor: theme.border }]}>
                  <ThemedText type="smallBold" themeColor="danger">
                    PDF
                  </ThemedText>
                  <ThemedText type="small" numberOfLines={2} style={{ fontSize: 10, lineHeight: 12, textAlign: 'center' }}>
                    {f.name ?? `File ${i + 1}`}
                  </ThemedText>
                </View>
              ) : (
                <Image source={{ uri: f.uri }} style={[styles.thumb, { borderColor: theme.border }]} contentFit="cover" />
              )}
              <Pressable
                accessibilityLabel={`Remove file ${i + 1}`}
                onPress={() => setFiles((prev) => prev.filter((x) => x.uri !== f.uri))}
                style={[styles.remove, { backgroundColor: theme.danger }]}>
                <ThemedText style={{ color: '#0F1012', fontWeight: 700, lineHeight: 20 }}>×</ThemedText>
              </Pressable>
            </View>
          ))}
        </View>
        {files.length < MAX_FILES ? (
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title="Camera" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
            <Button title="Gallery" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1 }} />
            <Button title="PDF" variant="secondary" onPress={addPdf} style={{ flex: 1 }} />
          </View>
        ) : null}
      </Card>
      <Card>
        <Field
          label="Name"
          placeholder={kind === 'lab_report' ? 'e.g. CBC and thyroid profile' : 'e.g. Dr. Rao – thyroid'}
          value={title}
          onChangeText={setTitle}
        />
        <Field
          label={kind === 'lab_report' ? 'Lab or hospital' : 'Doctor or hospital'}
          placeholder="Optional"
          value={provider}
          onChangeText={setProvider}
        />
        <Field label="Date" placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" value={date} onChangeText={setDate} />
        <Field label="Note" placeholder="Optional" value={note} onChangeText={setNote} multiline />
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button title="Save to locker" onPress={save} loading={busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  thumb: { width: 76, height: 96, borderRadius: Radius.sm, borderWidth: 1 },
  pdf: { alignItems: 'center', justifyContent: 'center', padding: 4, gap: 2 },
  remove: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
