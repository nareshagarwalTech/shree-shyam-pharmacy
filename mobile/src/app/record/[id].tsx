import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, EmptyState, ErrorText, Icon, Screen, SectionTitle } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { isPdf, signedPrescriptionUrls } from '@/lib/prescriptions';
import { canShareFiles, shareRecordFile } from '@/lib/share';
import { useFamily, whoLabel } from '@/lib/family';
import { formatDate, recordKindLabel } from '@/lib/records';
import { PRESCRIPTION_BUCKET, supabase, type HealthRecord } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

export default function RecordDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const theme = useTheme();
  const { records: attached, toggleRecord } = useCart();
  const [record, setRecord] = useState<HealthRecord | null>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { members } = useFamily();
  const [sharing, setSharing] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase.from('app_health_records').select('*').eq('id', id).maybeSingle();
      const rec = (data as HealthRecord | null) ?? null;
      const signed = rec ? await signedPrescriptionUrls(rec.file_paths) : [];
      if (!active) return;
      setRecord(rec);
      setUrls(signed);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <Screen tabs={false}>
        <ActivityIndicator />
      </Screen>
    );
  }
  if (!record) {
    return (
      <Screen tabs={false}>
        <EmptyState icon="trash-outline" title={t('rec.removed')} />
      </Screen>
    );
  }

  const isAttached = attached.some((r) => r.id === record.id);

  async function remove() {
    if (!record) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from('app_health_records').delete().eq('id', record.id);
    if (err) {
      setBusy(false);
      setError(err.message);
      return;
    }
    // Files already attached to an order stay with that order.
    await supabase.storage.from(PRESCRIPTION_BUCKET).remove(record.file_paths);
    router.back();
  }

  return (
    <Screen tabs={false}>
      <View style={{ gap: Spacing.one }}>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <Badge label={recordKindLabel(record.kind)} tone="muted" />
          {members.length > 0 ? <Badge label={whoLabel(record.member_id, members)} tone="ok" /> : null}
        </View>
        <ThemedText type="title">{record.title}</ThemedText>
        <ThemedText themeColor="textSecondary">
          {[record.provider, formatDate(record.record_date)].filter(Boolean).join(' · ')}
        </ThemedText>
        {record.note ? <ThemedText type="small">{record.note}</ThemedText> : null}
      </View>

      {record.kind === 'prescription' ? (
        <Card tone="hint">
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon name="repeat" size={18} color={theme.primary} />
            <ThemedText type="smallBold" themeColor="primaryText" style={{ flex: 1 }}>
              {t('rec.needAgain')}
            </ThemedText>
          </View>
          <ThemedText type="small" themeColor="primaryText">
            {t('rec.needAgainHint')}
          </ThemedText>
          <Button
            title={t(isAttached ? 'rec.attached' : 'rec.orderWith')}
            icon={isAttached ? 'checkmark' : 'cart'}
            onPress={() => {
              if (!isAttached) toggleRecord(record);
              router.navigate('/');
            }}
          />
        </Card>
      ) : null}

      <View style={styles.files}>
        {urls.map((u, i) =>
          isPdf(record.file_paths[i] ?? '') ? (
            <Pressable
              key={u}
              accessibilityRole="link"
              onPress={() => Linking.openURL(u)}
              style={[styles.pdf, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
              <Icon name="document" size={26} color={theme.danger} />
              <ThemedText type="small">{t('rec.openFile', { n: i + 1 })}</ThemedText>
            </Pressable>
          ) : (
            <Pressable key={u} accessibilityRole="link" accessibilityLabel={t('rec.openPage', { n: i + 1 })} onPress={() => Linking.openURL(u)}>
              <Image source={{ uri: u }} style={[styles.image, { borderColor: theme.border }]} contentFit="cover" />
            </Pressable>
          ),
        )}
      </View>

      <Card>
        <SectionTitle icon="share-social" title={t('share.title')} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('share.recordHint')}
        </ThemedText>
        <Button
          title={t('share.createLink')}
          icon="link"
          onPress={() => router.push({ pathname: '/share/new', params: { ids: record.id } })}
        />
        {canShareFiles && record.file_paths.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
            {record.file_paths.map((p, i) => (
              <Button
                key={p}
                title={record.file_paths.length === 1 ? t('share.sendFile') : t('share.sendFileN', { n: i + 1 })}
                icon="paper-plane-outline"
                variant="secondary"
                loading={sharing === p}
                style={{ flexGrow: 1 }}
                onPress={async () => {
                  setSharing(p);
                  setError(null);
                  try {
                    await shareRecordFile(p, record.title);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t('somethingWrong'));
                  } finally {
                    setSharing(null);
                  }
                }}
              />
            ))}
          </View>
        ) : null}
      </Card>

      <ErrorText>{error}</ErrorText>
      {confirmDelete ? (
        <Card style={{ borderColor: theme.danger }}>
          <ThemedText type="smallBold">{t('rec.confirmDelete')}</ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title={t('delete')} icon="trash-outline" variant="danger" loading={busy} onPress={remove} style={{ flex: 1 }} />
            <Button title={t('keep')} variant="secondary" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
          </View>
        </Card>
      ) : (
        <Button title={t('rec.delete')} icon="trash-outline" variant="danger" onPress={() => setConfirmDelete(true)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  image: { width: 160, height: 210, borderRadius: Radius.md, borderWidth: 1 },
  pdf: { width: 160, height: 100, borderRadius: Radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
});
