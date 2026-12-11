import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, ErrorText, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { isPdf, signedPrescriptionUrls } from '@/lib/prescriptions';
import { formatDate, RECORD_KIND_LABEL } from '@/lib/records';
import { PRESCRIPTION_BUCKET, supabase, type HealthRecord } from '@/lib/supabase';

export default function RecordDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { records: attached, toggleRecord } = useCart();
  const [record, setRecord] = useState<HealthRecord | null>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        <ThemedText>This record was removed.</ThemedText>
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
        <Badge label={RECORD_KIND_LABEL[record.kind]} tone="muted" />
        <ThemedText type="title">{record.title}</ThemedText>
        <ThemedText themeColor="textSecondary">
          {[record.provider, formatDate(record.record_date)].filter(Boolean).join(' · ')}
        </ThemedText>
        {record.note ? <ThemedText type="small">{record.note}</ThemedText> : null}
      </View>

      {record.kind === 'prescription' ? (
        <Card tone="hint">
          <ThemedText type="smallBold" themeColor="primaryText">
            Need these medicines again?
          </ThemedText>
          <ThemedText type="small" themeColor="primaryText">
            Attach this prescription to a new order. No need to photograph it again.
          </ThemedText>
          <Button
            title={isAttached ? 'Attached. Review order' : 'Order with this prescription'}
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
              <ThemedText type="smallBold" themeColor="danger">
                PDF
              </ThemedText>
              <ThemedText type="small">Open file {i + 1}</ThemedText>
            </Pressable>
          ) : (
            <Pressable key={u} accessibilityRole="link" accessibilityLabel={`Open page ${i + 1}`} onPress={() => Linking.openURL(u)}>
              <Image source={{ uri: u }} style={[styles.image, { borderColor: theme.border }]} contentFit="cover" />
            </Pressable>
          ),
        )}
      </View>

      <ErrorText>{error}</ErrorText>
      {confirmDelete ? (
        <Card style={{ borderColor: theme.danger }}>
          <ThemedText type="smallBold">Delete this record and its files?</ThemedText>
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Button title="Delete" variant="danger" loading={busy} onPress={remove} style={{ flex: 1 }} />
            <Button title="Keep" variant="secondary" onPress={() => setConfirmDelete(false)} style={{ flex: 1 }} />
          </View>
        </Card>
      ) : (
        <Button title="Delete record" variant="danger" onPress={() => setConfirmDelete(true)} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  files: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  image: { width: 160, height: 210, borderRadius: Radius.md, borderWidth: 1 },
  pdf: { width: 160, height: 100, borderRadius: Radius.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
});
