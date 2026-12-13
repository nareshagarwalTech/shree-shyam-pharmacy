import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Icon, PressScale } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { useT } from '@/lib/i18n';
import { offerSummary, offerValidTill } from '@/lib/offers';
import type { Offer } from '@/lib/supabase';

/**
 * A ticket-shaped offer. `compact` is the Home strip size (tap opens the
 * Offers screen); the full card has Copy and Use buttons.
 */
export function OfferCard({
  offer,
  compact,
  onNotice,
}: {
  offer: Offer;
  compact?: boolean;
  onNotice?: (text: string) => void;
}) {
  const theme = useTheme();
  const t = useT();
  const cart = useCart();
  const inCart = offer.code != null && cart.coupon === offer.code;
  const till = offerValidTill(offer.valid_to);
  const meta = [offer.first_order_only ? t('offers.firstOrder') : null, till].filter(Boolean).join(' · ');

  const body = (
    <View
      style={[
        styles.card,
        compact && styles.compact,
        { backgroundColor: theme.primary, opacity: offer.usable ? 1 : 0.55 },
      ]}>
      {offer.image_url && !compact ? (
        <Image source={{ uri: offer.image_url }} style={styles.image} contentFit="cover" />
      ) : null}
      <View style={styles.top}>
        <View style={[styles.disc, { backgroundColor: theme.onPrimary }]}>
          <Icon name="pricetag" size={18} color={theme.primary} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <ThemedText style={[styles.title, { color: theme.onPrimary }]} numberOfLines={compact ? 2 : undefined}>
            {offer.title}
          </ThemedText>
          {offer.code ? (
            <ThemedText type="small" style={{ color: theme.onPrimary, opacity: 0.8 }} numberOfLines={1}>
              {offerSummary(offer)}
            </ThemedText>
          ) : null}
        </View>
      </View>
      {offer.message && !compact ? (
        <ThemedText type="small" style={{ color: theme.onPrimary }}>
          {offer.message}
        </ThemedText>
      ) : null}

      {/* perforation */}
      {offer.code ? (
        <View style={styles.perfRow}>
          <View style={[styles.notch, styles.notchLeft, { backgroundColor: theme.background }]} />
          <View style={[styles.dash, { borderColor: theme.onPrimary }]} />
          <View style={[styles.notch, styles.notchRight, { backgroundColor: theme.background }]} />
        </View>
      ) : null}

      <View style={styles.bottom}>
        {offer.code ? (
          <View style={[styles.code, { backgroundColor: theme.onPrimary }]}>
            <ThemedText style={[styles.codeText, { color: theme.primary }]}>{offer.code}</ThemedText>
          </View>
        ) : null}
        <ThemedText type="small" style={{ color: theme.onPrimary, flex: 1, opacity: 0.75 }} numberOfLines={1}>
          {offer.usable ? meta : t('offers.usedUp')}
        </ThemedText>
      </View>

      {!compact && offer.code && offer.usable ? (
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <Button
            title={t('offers.copy')}
            icon="copy-outline"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() =>
              Clipboard.setStringAsync(offer.code ?? '').then(() => onNotice?.(t('offers.copied', { code: offer.code ?? '' })))
            }
          />
          <Button
            title={inCart ? t('offers.using') : t('offers.use')}
            icon={inCart ? 'checkmark-circle' : 'bag-add-outline'}
            variant="secondary"
            style={{ flex: 1 }}
            onPress={() => {
              cart.setCoupon(offer.code);
              router.navigate('/');
            }}
          />
        </View>
      ) : null}
    </View>
  );

  if (!compact) return body;
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={offer.title} onPress={() => router.push('/offers')}>
      {body}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: Radius.lg, padding: Spacing.three, gap: Spacing.two, overflow: 'hidden' },
  compact: { width: 264, minHeight: 148 },
  image: { height: 120, marginHorizontal: -Spacing.three, marginTop: -Spacing.three, marginBottom: Spacing.one },
  top: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  disc: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: Type.display, fontSize: 18, lineHeight: 23 },
  perfRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -Spacing.three, height: 16 },
  notch: { width: 16, height: 16, borderRadius: 8 },
  notchLeft: { marginLeft: -8 },
  notchRight: { marginRight: -8 },
  dash: { flex: 1, borderTopWidth: 1.5, borderStyle: 'dashed', opacity: 0.35, marginHorizontal: 6 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  code: { borderRadius: Radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  codeText: { fontFamily: Type.display, fontSize: 14, letterSpacing: 1.5, lineHeight: 18 },
});
