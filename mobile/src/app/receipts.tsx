import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, Chip, ErrorText, Field, Icon, MainAction, Screen, SectionTitle } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { formatRupees } from '@/lib/format';
import { currentLocale, useT } from '@/lib/i18n';
import { formatPoints } from '@/lib/points';
import type { PickedImage } from '@/lib/prescriptions';
import { submitReceipt, useReceipts } from '@/lib/receipts';
import { parseDateInput } from '@/lib/records';
import type { ReceiptClaim } from '@/lib/supabase';

const MAX_PHOTOS = 3;

/** yyyy-mm-dd for today minus n days, in local time. */
function isoDaysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const toDmy = (iso: string) => iso.split('-').reverse().join('/');

/**
 * Earn points on a shop bill that didn't earn on its own: photo + bill
 * number, date and amount go to the pharmacy to check (migration 042).
 */
export default function ReceiptsScreen() {
  const t = useT();
  const theme = useTheme();
  const { session } = useAuth();
  const { receipts, rules, loading, reload } = useReceipts();
  const [photos, setPhotos] = useState<PickedImage[]>([]);
  const [billNo, setBillNo] = useState('');
  const [date, setDate] = useState(toDmy(isoDaysAgo(0)));
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const maxAge = rules?.max_age_days ?? 30;
  const rupees = Number(amount.replace(/,/g, ''));
  const preview = rupees > 0 ? Math.floor(rupees * Number(rules?.per_rupee ?? 1)) : 0;

  async function addPhoto(source: 'camera' | 'library') {
    const perm =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError(t('rec.errPerm'));
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, selectionLimit: MAX_PHOTOS - photos.length });
    if (res.canceled) return;
    setPhotos((p) => [...p, ...res.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType }))].slice(0, MAX_PHOTOS));
  }

  async function send() {
    if (!session) return;
    setError(null);
    setSent(null);
    const iso = parseDateInput(date);
    if (photos.length === 0) return setError(t('rcpt.err.photo'));
    if (!billNo.trim()) return setError(t('rcpt.err.bill_no'));
    if (!iso) return setError(t('rcpt.err.date'));
    if (!(rupees > 0)) return setError(t('rcpt.err.amount'));
    setBusy(true);
    try {
      await submitReceipt(session.user.id, photos, billNo.trim(), iso, rupees, maxAge);
      setSent(t('rcpt.sent', { no: billNo.trim() }));
      setPhotos([]);
      setBillNo('');
      setAmount('');
      setDate(toDmy(isoDaysAgo(0)));
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('rcpt.err.send'));
    } finally {
      setBusy(false);
    }
  }

  if (!loading && rules && !rules.enabled) {
    return (
      <Screen tabs={false}>
        <Card>
          <ThemedText>{t('rcpt.off')}</ThemedText>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen tabs={false} onRefresh={reload} refreshing={false}>
      <Appear>
        <View style={[styles.hero, { backgroundColor: theme.primary }]}>
          <Icon name="receipt" size={26} color={theme.onPrimary} />
          <ThemedText style={[styles.heroTitle, { color: theme.onPrimary }]}>{t('rcpt.title')}</ThemedText>
          <ThemedText style={{ color: theme.onPrimary }}>{t('rcpt.intro', { n: String(maxAge) })}</ThemedText>
        </View>
      </Appear>

      <Appear index={1}>
        <Card>
          <SectionTitle icon="camera" title={t('rcpt.photo')} />
          <View style={styles.thumbs}>
            {photos.map((p, i) => (
              <View key={p.uri} style={{ position: 'relative' }}>
                <Image source={{ uri: p.uri }} style={[styles.thumb, { borderColor: theme.border }]} contentFit="cover" />
                <Pressable
                  accessibilityLabel={t('removeFile', { n: i + 1 })}
                  onPress={() => setPhotos((prev) => prev.filter((x) => x.uri !== p.uri))}
                  style={[styles.remove, { backgroundColor: theme.danger }]}>
                  <ThemedText style={{ color: '#0F1012', fontWeight: 700, lineHeight: 20 }}>×</ThemedText>
                </Pressable>
              </View>
            ))}
          </View>
          {photos.length < MAX_PHOTOS ? (
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button title={t('camera')} icon="camera-outline" variant="secondary" onPress={() => addPhoto('camera')} style={{ flex: 1 }} />
              <Button title={t('gallery')} icon="images-outline" variant="secondary" onPress={() => addPhoto('library')} style={{ flex: 1 }} />
            </View>
          ) : null}
          <ThemedText type="small" themeColor="textSecondary">{t('rcpt.photoHint')}</ThemedText>
        </Card>
      </Appear>

      <Appear index={2}>
        <Card>
          <Field label={t('rcpt.billNo')} placeholder="SSP-1234" autoCapitalize="characters" value={billNo} onChangeText={setBillNo} />
          <Field
            label={t('rcpt.date')}
            placeholder="DD/MM/YYYY"
            keyboardType="numbers-and-punctuation"
            value={date}
            onChangeText={setDate}
          />
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <Chip label={t('rcpt.today')} selected={date === toDmy(isoDaysAgo(0))} onPress={() => setDate(toDmy(isoDaysAgo(0)))} />
            <Chip label={t('rcpt.yesterday')} selected={date === toDmy(isoDaysAgo(1))} onPress={() => setDate(toDmy(isoDaysAgo(1)))} />
          </View>
          <Field
            label={t('rcpt.amount')}
            placeholder="0"
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={setAmount}
            hint={preview > 0 ? t('rcpt.preview', { n: formatPoints(preview) }) : undefined}
          />
        </Card>
      </Appear>

      <ErrorText>{error}</ErrorText>
      {sent ? (
        <ThemedText type="small" themeColor="primary">
          {sent}
        </ThemedText>
      ) : null}
      <MainAction title={t('rcpt.send')} onPress={send} loading={busy} />

      {receipts.length > 0 ? (
        <Card>
          <SectionTitle icon="time" title={t('rcpt.mine')} />
          {receipts.map((r) => (
            <ReceiptRow key={r.id} r={r} />
          ))}
        </Card>
      ) : null}
    </Screen>
  );
}

function ReceiptRow({ r }: { r: ReceiptClaim }) {
  const t = useT();
  const day = new Date(r.bill_date).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText numberOfLines={1}>
          {t('rcpt.rowTitle', { no: r.bill_no })} · {formatRupees(Number(r.amount))}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {day}
          {r.status === 'rejected' && r.reject_reason ? ` · ${r.reject_reason}` : ''}
        </ThemedText>
      </View>
      {r.status === 'pending' ? (
        <Badge tone="muted" label={t('rcpt.st.pending')} />
      ) : r.status === 'approved' ? (
        <Badge tone="ok" label={t('rcpt.st.approved', { n: formatPoints(r.points ?? 0) })} />
      ) : (
        <Badge tone="warn" label={t('rcpt.st.rejected')} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: Radius.lg, padding: Spacing.four, gap: Spacing.two },
  heroTitle: { fontFamily: Type.display, fontSize: 26, lineHeight: 32 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  thumb: { width: 76, height: 96, borderRadius: Radius.sm, borderWidth: 1 },
  remove: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 6 },
});
