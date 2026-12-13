import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, ErrorText, Field, Icon, Screen, SectionTitle } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees } from '@/lib/format';
import { currentLocale, useT } from '@/lib/i18n';
import { formatPoints } from '@/lib/points';
import { claimReferral, getPendingReferral, referralLink, useReferrals } from '@/lib/referrals';
import type { ReferralStatus } from '@/lib/supabase';
import { openWhatsApp } from '@/lib/whatsapp';

const STATUS_TONE: Record<ReferralStatus, 'ok' | 'warn' | 'muted'> = {
  rewarded: 'ok',
  pending: 'warn',
  void: 'muted',
  expired: 'muted',
};

export default function ReferScreen() {
  const t = useT();
  const theme = useTheme();
  const { info, loading, reload } = useReferrals();
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    getPendingReferral().then((c) => c && setCode(c));
  }, []);

  if (!loading && (!info || !info.enabled)) {
    return (
      <Screen tabs={false}>
        <EmptyState icon="gift" title={t('ref.off')} />
      </Screen>
    );
  }
  if (!info) return <Screen tabs={false}>{null}</Screen>;

  const pts = formatPoints(info.points);
  const min = formatRupees(info.min_order);
  const link = info.code ? referralLink(info.code) : '';
  const message = t('ref.shareText', { pts, min, code: info.code ?? '', link, app: BRAND.displayName });
  const canShare = !info.share_problem && !!info.code;
  const rewarded = info.friends.filter((f) => f.status === 'rewarded').length;

  async function claim() {
    if (!code.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const { referrerName } = await claimReferral(code);
      setNotice(t('ref.claimed', { name: referrerName || t('ref.yourFriend'), pts, min }));
      setCode('');
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('ref.p.failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen tabs={false} onRefresh={reload} refreshing={false}>
      <Appear>
        <View style={[styles.hero, { backgroundColor: theme.primary }]}>
          <Icon name="gift" size={30} color={theme.onPrimary} />
          <ThemedText style={[styles.heroTitle, { color: theme.onPrimary }]}>{t('ref.heroTitle', { pts })}</ThemedText>
          <ThemedText style={{ color: theme.onPrimary }}>{t('ref.heroBody', { pts, min })}</ThemedText>
        </View>
      </Appear>

      {info.my_referral ? (
        <Card tone="hint">
          <ThemedText type="smallBold">
            {info.my_referral.status === 'rewarded'
              ? t('ref.mine.rewarded', { name: info.my_referral.referrer_name || t('ref.yourFriend'), pts })
              : info.my_referral.status === 'pending'
                ? t('ref.mine.pending', {
                    name: info.my_referral.referrer_name || t('ref.yourFriend'),
                    pts,
                    min,
                    date: new Date(info.my_referral.deadline).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' }),
                  })
                : t('ref.mine.lapsed')}
          </ThemedText>
        </Card>
      ) : null}

      {notice ? (
        <Card tone="hint">
          <ThemedText type="smallBold">{notice}</ThemedText>
        </Card>
      ) : null}

      <Appear index={1}>
        <Card>
          <SectionTitle icon="share-social" title={t('ref.yourCode')} />
          {canShare ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('ref.copyCode')}
                onPress={async () => {
                  await Clipboard.setStringAsync(info.code ?? '');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                style={[styles.codeBox, { borderColor: theme.primaryBorder, backgroundColor: theme.primarySoft }]}>
                <ThemedText style={[styles.code, { color: theme.primary }]}>{info.code}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">{copied ? t('ref.copied') : t('ref.tapToCopy')}</ThemedText>
              </Pressable>
              <Button title={t('ref.whatsapp')} icon="logo-whatsapp" onPress={() => openWhatsApp('', message)} />
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Button title={t('ref.share')} icon="share-outline" variant="secondary" onPress={() => Share.share({ message })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title={copied ? t('ref.copied') : t('ref.copyLink')}
                    icon="link-outline"
                    variant="secondary"
                    onPress={async () => {
                      await Clipboard.setStringAsync(link);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                  />
                </View>
              </View>
              <Button
                title={showQr ? t('ref.hideQr') : t('ref.showQr')}
                icon="qr-code-outline"
                variant="ghost"
                onPress={() => setShowQr((v) => !v)}
              />
              {showQr ? (
                <View style={styles.qrWrap}>
                  <View style={styles.qrCard}>
                    <QRCode value={link} size={200} color="#0F1012" backgroundColor="#FFFFFF" />
                  </View>
                  <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
                    {t('ref.qrHint')}
                  </ThemedText>
                </View>
              ) : null}
            </>
          ) : (
            <ThemedText themeColor="textSecondary">
              {info.share_problem === 'referrer_not_ready'
                ? t('ref.notReady')
                : info.share_problem === 'referrer_daily_cap'
                  ? t('ref.dailyCap')
                  : t('ref.maxed')}
            </ThemedText>
          )}
        </Card>
      </Appear>

      {info.can_claim && !info.my_referral ? (
        <Card>
          <SectionTitle icon="ticket" title={t('ref.haveCode')} />
          <Field
            label={t('ref.codeLabel')}
            placeholder={t('ref.codePh')}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase())}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
          />
          <ErrorText>{error}</ErrorText>
          <Button title={t('ref.apply')} icon="checkmark-circle" loading={busy} onPress={claim} />
        </Card>
      ) : null}

      <Card>
        <SectionTitle
          icon="people"
          title={t('ref.friends')}
          right={
            <ThemedText type="small" themeColor="textSecondary">
              {t('ref.earned', { n: formatPoints(info.earned) })}
            </ThemedText>
          }
        />
        {info.friends.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">{t('ref.noFriends')}</ThemedText>
        ) : (
          info.friends.map((f, i) => (
            <View key={`${f.created_at}-${i}`} style={styles.friend}>
              <View style={[styles.avatar, { backgroundColor: theme.backgroundSelected }]}>
                <ThemedText type="smallBold">{(f.name || '?').slice(0, 1).toUpperCase()}</ThemedText>
              </View>
              <View style={{ flex: 1 }}>
                <ThemedText>{f.name || t('ref.yourFriend')}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {new Date(f.created_at).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' })}
                </ThemedText>
              </View>
              <Badge label={t(`ref.s.${f.status}`)} tone={STATUS_TONE[f.status]} />
            </View>
          ))
        )}
        {rewarded > 0 ? (
          <Button title={t('pts.open')} icon="sparkles" variant="ghost" onPress={() => router.push('/points')} />
        ) : null}
      </Card>

      <Card>
        <SectionTitle icon="information-circle" title={t('ref.howTitle')} />
        {[t('ref.how1'), t('ref.how2', { min, days: String(info.window_days) }), t('ref.how3', { pts }), t('ref.how4')].map((line, i) => (
          <View key={i} style={styles.step}>
            <View style={[styles.stepNo, { borderColor: theme.primaryBorder }]}>
              <ThemedText type="small" style={{ color: theme.primary, fontFamily: Type.bodyBold }}>{i + 1}</ThemedText>
            </View>
            <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1 }}>{line}</ThemedText>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: Radius.xl, padding: Spacing.four, gap: Spacing.two },
  heroTitle: { fontFamily: Type.display, fontSize: 28, lineHeight: 34 },
  codeBox: { borderWidth: 1, borderStyle: 'dashed', borderRadius: Radius.lg, alignItems: 'center', paddingVertical: Spacing.three, gap: 4 },
  code: { fontFamily: Type.display, fontSize: 32, letterSpacing: 4, lineHeight: 40 },
  row: { flexDirection: 'row', gap: Spacing.two },
  qrWrap: { alignItems: 'center', gap: Spacing.two },
  qrCard: { backgroundColor: '#FFFFFF', padding: Spacing.three, borderRadius: Radius.lg },
  friend: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 6 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  stepNo: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
