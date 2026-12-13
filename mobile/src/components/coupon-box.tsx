import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, ErrorText, Field, Icon, SectionTitle } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { formatRupees } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { checkCoupon, couponProblemText, offerSummary, type CartItemForCheck } from '@/lib/offers';
import type { CouponCheck } from '@/lib/supabase';

type Applied = Extract<CouponCheck, { ok: true }>;

/**
 * "Have a coupon?" box on the order screen. The code is checked as soon as it
 * is applied (and again when the cart changes, for the minimum order and the
 * estimate); the server checks it once more when the order is placed.
 */
export function CouponBox({ items }: { items: CartItemForCheck[] }) {
  const theme = useTheme();
  const t = useT();
  const cart = useCart();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [applied, setApplied] = useState<Applied | null>(null);
  const [error, setError] = useState<string | null>(null);
  const itemsKey = JSON.stringify(items);

  // Re-check whenever the applied code or the cart changes.
  useEffect(() => {
    const code = cart.coupon;
    if (!code) return;
    let live = true;
    checkCoupon(code, JSON.parse(itemsKey) as CartItemForCheck[])
      .then((res) => {
        if (!live) return;
        if (res.ok) {
          setApplied(res);
          setError(null);
        } else {
          setApplied(null);
          setError(couponProblemText(res.reason, res.min_order));
          if (res.reason !== 'min_order') cart.setCoupon(null);
        }
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : t('somethingWrong')));
    return () => {
      live = false;
    };
    // cart.setCoupon is stable in behaviour; re-run only on code or items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart.coupon, itemsKey]);

  async function apply() {
    const code = input.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    setError(null);
    try {
      const res = await checkCoupon(code, items);
      if (res.ok) {
        setApplied(res);
        cart.setCoupon(res.code);
        setInput('');
      } else {
        setError(couponProblemText(res.reason, res.min_order));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWrong'));
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    cart.setCoupon(null);
    setApplied(null);
    setError(null);
  }

  const showApplied = cart.coupon && applied && applied.code === cart.coupon;

  return (
    <Card>
      <SectionTitle icon="pricetag" title={t('coupon.title')} />
      {showApplied ? (
        <Animated.View entering={FadeIn} layout={LinearTransition} style={{ gap: Spacing.two }}>
          <View style={[styles.applied, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
            <Icon name="checkmark-circle" size={22} color={theme.primary} />
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText style={[styles.code, { color: theme.primary }]}>{t('coupon.applied', { code: applied.code })}</ThemedText>
              <ThemedText type="small" style={{ color: theme.primaryText }}>
                {applied.title} · {offerSummary(applied)}
              </ThemedText>
            </View>
            <Button title={t('coupon.remove')} variant="ghost" onPress={remove} style={{ minHeight: 36, paddingHorizontal: 8 }} />
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {applied.estimate != null && applied.estimate > 0
              ? t('coupon.estimate', { amount: formatRupees(applied.estimate) })
              : t('coupon.noEstimate')}
          </ThemedText>
        </Animated.View>
      ) : (
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Field
              label={t('coupon.have')}
              placeholder={t('coupon.placeholder')}
              value={input}
              onChangeText={(v) => setInput(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={20}
              onSubmitEditing={apply}
              returnKeyType="done"
              style={{ letterSpacing: 1.5 }}
            />
          </View>
          <Button title={t('coupon.apply')} onPress={apply} loading={busy} disabled={!input.trim()} style={styles.applyBtn} />
        </View>
      )}
      <ErrorText>{error}</ErrorText>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.two },
  applyBtn: { minHeight: 52, paddingHorizontal: 18 },
  applied: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: 12,
  },
  code: { fontFamily: Type.display, fontSize: 16, lineHeight: 21, letterSpacing: 0.5 },
});
