import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MemberPicker } from '@/components/member-picker';
import { Button, Card, Chip, ErrorText, Field, Icon, MainAction, Screen, SectionTitle, type IconName } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { useFamily } from '@/lib/family';
import { KIND_ICON, parseDateInput, recordKindLabel } from '@/lib/records';
import { RECORD_KINDS, supabase, type RecordKind } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

const MAX_FILES = 6;

export default function NewRecordScreen() {
  const theme = useTheme();
  const t = useT();
  const { session } = useAuth();
  const [kind, setKind] = useState<RecordKind>('prescription');
  const { members } = useFamily();
  const [memberId, setMemberId] = useState<string | null>(null);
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
      setError(t('rec.errPerm'));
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
      setError(t('rec.errTitle'));
      return;
    }
    const isoDate = parseDateInput(date);
    if (date.trim() && !isoDate) {
      setError(t('rec.errDate'));
      return;
    }
    if (files.length === 0) {
      setError(t('rec.errFiles'));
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
        member_id: memberId,
      });
      if (err) throw new Error(err.message);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('rec.errSave'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen tabs={false}>
      <Card>
        <SectionTitle icon="pricetag" title={t('rec.type')} />
        <View style={styles.thumbs}>
          {RECORD_KINDS.map((k) => (
            <Chip
              key={k}
              label={recordKindLabel(k)}
              icon={`${KIND_ICON[k]}-outline` as IconName}
              selected={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </View>
        {members.length > 0 ? (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('fam.whose')}
            </ThemedText>
            <MemberPicker members={members} value={memberId} onChange={(v) => setMemberId(v === 'all' ? null : v)} />
          </>
        ) : null}
      </Card>
      <Card>
        <SectionTitle icon="attach" title={t('rec.files')} />
        <View style={styles.thumbs}>
          {files.map((f, i) => (
            <View key={f.uri} style={{ position: 'relative' }}>
              {f.mimeType === 'application/pdf' ? (
                <View style={[styles.thumb, styles.pdf, { borderColor: theme.border }]}>
                  <Icon name="document" size={22} color={theme.danger} />
                  <ThemedText type="small" numberOfLines={2} style={{ fontSize: 10, lineHeight: 12, textAlign: 'center' }}>
                    {f.name ?? t('rec.fileN', { n: i + 1 })}
                  </ThemedText>
                </View>
              ) : (
                <Image source={{ uri: f.uri }} style={[styles.thumb, { borderColor: theme.border }]} contentFit="cover" />
              )}
              <Pressable
                accessibilityLabel={t('removeFile', { n: i + 1 })}
                onPress={() => setFiles((prev) => prev.filter((x) => x.uri !== f.uri))}
                style={[styles.remove, { backgroundColor: theme.danger }]}>
                <ThemedText style={{ color: '#0F1012', fontWeight: 700, lineHeight: 20 }}>×</ThemedText>
              </Pressable>
            </View>
          ))}
        </View>
        {files.length < MAX_FILES ? (
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title={t('camera')} icon="camera-outline" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1, paddingHorizontal: 8 }} />
            <Button title={t('gallery')} icon="images-outline" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1, paddingHorizontal: 8 }} />
            <Button title="PDF" icon="document-outline" variant="secondary" onPress={addPdf} style={{ flex: 1, paddingHorizontal: 8 }} />
          </View>
        ) : null}
      </Card>
      <Card>
        <Field
          label={t('rec.name')}
          placeholder={t(kind === 'lab_report' || kind === 'scan' ? 'rec.namePhLab' : 'rec.namePhRx')}
          value={title}
          onChangeText={setTitle}
        />
        <Field
          label={t(kind === 'lab_report' || kind === 'scan' ? 'rec.lab' : 'rec.doctor')}
          placeholder={t('optional')}
          value={provider}
          onChangeText={setProvider}
        />
        <Field label={t('rec.date')} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" value={date} onChangeText={setDate} />
        <Field label={t('rec.note')} placeholder={t('optional')} value={note} onChangeText={setNote} multiline />
      </Card>
      <ErrorText>{error}</ErrorText>
      <MainAction title={t('rec.save')} onPress={save} loading={busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  thumb: { width: 76, height: 96, borderRadius: Radius.sm, borderWidth: 1 },
  pdf: { alignItems: 'center', justifyContent: 'center', padding: 4, gap: 2 },
  remove: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
