import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, ErrorText, Icon, Meter, Screen, SectionTitle } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { formatDateTime } from '@/lib/format';
import { currentLocale, useT } from '@/lib/i18n';
import { offerSummary, offerValidTill, useOffers } from '@/lib/offers';
import { formatPoints, redeemReward, rewardProblemText, usePoints } from '@/lib/points';
import type { Offer, PointsEntry, RewardProblem } from '@/lib/supabase';

export default function PointsScreen() {
  const t = useT();
  const theme = useTheme();
  const cart = useCart();
  const { points, loading, reload } = usePoints();
  const { offers, reload: reloadOffers } = useOffers();
  const [notice, setNotice] = useState<string | null>(null);
  const rewards = offers.filter((o) => o.points_cost != null);

  async function refresh() {
    await Promise.all([reload(), reloadOffers()]);
  }

  if (!loading && (!points || !points.enabled)) {
    return (
      <Screen tabs={false}>
        <EmptyState icon="sparkles" title={t('pts.off')} />
      </Screen>
    );
  }

  const nextExpiry = points?.next_expiry
    ? new Date(points.next_expiry).toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

  return (
    <Screen tabs={false} onRefresh={refresh} refreshing={loading && points != null}>
      <Appear>
        <View style={[styles.hero, { backgroundColor: theme.primary }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="sparkles" size={18} color={theme.onPrimary} />
            <ThemedText type="small" style={{ color: theme.onPrimary, fontFamily: Type.display, letterSpacing: 1 }}>
              {t('pts.kicker').toUpperCase()}
            </ThemedText>
          </View>
          <ThemedText style={[styles.balance, { color: theme.onPrimary }]}>{formatPoints(points?.balance ?? 0)}</ThemedText>
          <ThemedText style={{ color: theme.onPrimary }}>
            {t(points?.counter_bills ? 'pts.howEarnShop' : 'pts.howEarn', { n: String(Number(points?.per_rupee ?? 1)) })}
          </ThemedText>
          {points && points.expiring_soon > 0 && nextExpiry ? (
            <ThemedText type="small" style={{ color: theme.onPrimary, opacity: 0.8 }}>
              {t('pts.expiring', { n: formatPoints(points.expiring_soon), date: nextExpiry })}
            </ThemedText>
          ) : null}
        </View>
      </Appear>

      {notice ? (
        <ThemedText type="small" themeColor="primary">
          {notice}
        </ThemedText>
      ) : null}

      <Button title={t('pts.addReceipt')} icon="receipt-outline" variant="secondary" onPress={() => router.push('/receipts')} />

      {points && points.codes.length > 0 ? (
        <Appear index={1}>
          <Card>
            <SectionTitle icon="ticket" title={t('pts.yourCodes')} />
            {points.codes.map((c) => {
              const inCart = cart.coupon === c.code;
              return (
                <View key={c.code} style={[styles.codeRow, { borderColor: theme.border }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ThemedText style={[styles.code, { color: theme.primary }]}>{c.code}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" style={{ flex: 1, textAlign: 'right' }}>
                      {offerValidTill(c.expires_at)}
                    </ThemedText>
                  </View>
                  <ThemedText>{c.title}</ThemedText>
                  <ThemedText type="small" themeColor="textSecondary">{offerSummary(c)}</ThemedText>
                  <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                    <Button
                      title={t('offers.copy')}
                      icon="copy-outline"
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() => Clipboard.setStringAsync(c.code).then(() => setNotice(t('offers.copied', { code: c.code })))}
                    />
                    <Button
                      title={inCart ? t('offers.using') : t('offers.use')}
                      icon={inCart ? 'checkmark-circle' : 'bag-add-outline'}
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() => {
                        cart.setCoupon(c.code);
                        router.navigate('/');
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </Card>
        </Appear>
      ) : null}

      <Appear index={2}>
        <View style={{ gap: Spacing.two }}>
          <SectionTitle icon="gift" title={t('pts.rewards')} />
          {rewards.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('pts.noRewards')}
            </ThemedText>
          ) : (
            rewards.map((r) => (
              <RewardCard
                key={r.id}
                reward={r}
                balance={points?.balance ?? 0}
                onSwapped={async (code) => {
                  setNotice(t('pts.swapped', { code }));
                  await refresh();
                }}
              />
            ))
          )}
        </View>
      </Appear>

      <Appear index={3}>
        <Card>
          <SectionTitle icon="time" title={t('pts.history')} />
          {points && points.history.length > 0 ? (
            points.history.map((h) => <HistoryRow key={h.id} entry={h} />)
          ) : (
            <ThemedText type="small" themeColor="textSecondary">
              {t('pts.noHistory')}
            </ThemedText>
          )}
          {points ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('pts.rules', { days: String(points.expiry_days) })}
              {points.counter_bills ? ` ${t('pts.rulesShop')}` : ''}
            </ThemedText>
          ) : null}
        </Card>
      </Appear>
    </Screen>
  );
}

function RewardCard({ reward, balance, onSwapped }: { reward: Offer; balance: number; onSwapped: (code: string) => Promise<void> }) {
  const t = useT();
  const theme = useTheme();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cost = reward.points_cost ?? 0;
  const short = Math.max(0, cost - balance);

  async function swap() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const code = await redeemReward(reward.id);
      setConfirming(false);
      await onSwapped(code);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('pts.swapFailed'));
    } finally {
      setBusy(false);
    }
  }

  const problem = reward.problem as RewardProblem | null;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two }}>
        <View style={[styles.giftIcon, { backgroundColor: theme.primarySoft }]}>
          <Icon name="gift" size={18} color={theme.primary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText type="subtitle">{reward.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">{offerSummary(reward)}</ThemedText>
        </View>
        <Badge label={t('pts.cost', { n: formatPoints(cost) })} tone="ok" />
      </View>
      {reward.message ? <ThemedText type="small" themeColor="textSecondary">{reward.message}</ThemedText> : null}
      {short > 0 ? (
        <View style={{ gap: 6 }}>
          <Meter fraction={cost > 0 ? balance / cost : 0} />
          <ThemedText type="small" themeColor="textSecondary">{t('pts.short', { n: formatPoints(short) })}</ThemedText>
        </View>
      ) : null}
      {problem && problem !== 'not_enough_points' ? (
        <ThemedText type="small" themeColor="textSecondary">{rewardProblemText(problem)}</ThemedText>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {reward.usable ? (
        <Button
          title={confirming ? t('pts.confirm', { n: formatPoints(cost) }) : t('pts.swap')}
          icon={confirming ? 'checkmark' : 'swap-horizontal'}
          variant={confirming ? 'primary' : 'secondary'}
          loading={busy}
          onPress={swap}
        />
      ) : null}
    </Card>
  );
}

function HistoryRow({ entry }: { entry: PointsEntry }) {
  const t = useT();
  const theme = useTheme();
  const label =
    entry.kind === 'referral'
      ? entry.note === 'welcome'
        ? t('pts.h.refWelcome')
        : t('pts.h.refFriend', { name: entry.note || t('ref.yourFriend') })
      : entry.kind === 'reverse' && entry.note === 'referral'
        ? t('pts.h.refBack')
        : entry.bill_no && entry.points > 0
      ? t('pts.h.bill', { no: entry.bill_no })
      : entry.bill_no
        ? t('pts.h.billBack', { no: entry.bill_no })
        : entry.kind === 'earn'
      ? t('pts.h.earn', { no: String(entry.order_no ?? '') })
      : entry.kind === 'redeem'
        ? t('pts.h.redeem', { title: entry.note ?? '' })
        : entry.kind === 'reverse'
          ? t('pts.h.reverse', { no: String(entry.order_no ?? '') })
          : t('pts.h.adjust');
  const plus = entry.points > 0;
  return (
    <View style={styles.histRow}>
      <Icon name={plus ? 'add-circle' : 'remove-circle'} size={18} color={plus ? theme.primary : theme.textSecondary} />
      <View style={{ flex: 1 }}>
        <ThemedText numberOfLines={1}>{label}</ThemedText>
        {entry.kind === 'adjust' && entry.note ? (
          <ThemedText type="small" numberOfLines={2}>{entry.note}</ThemedText>
        ) : null}
        <ThemedText type="small" themeColor="textSecondary">{formatDateTime(entry.created_at)}</ThemedText>
      </View>
      <ThemedText style={{ fontFamily: Type.display, color: plus ? theme.primary : theme.textSecondary }}>
        {plus ? '+' : '−'}
        {formatPoints(Math.abs(entry.points))}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: Radius.lg, padding: Spacing.four, gap: Spacing.one },
  balance: { fontFamily: Type.display, fontSize: 56, lineHeight: 64 },
  codeRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two, gap: 4 },
  code: { fontFamily: Type.display, fontSize: 20, letterSpacing: 2 },
  giftIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 4 },
});
