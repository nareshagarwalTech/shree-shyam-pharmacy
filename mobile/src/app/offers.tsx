import { useState } from 'react';
import { View } from 'react-native';

import { OfferCard } from '@/components/offer-card';
import { ThemedText } from '@/components/themed-text';
import { Appear, EmptyState, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useT } from '@/lib/i18n';
import { useOffers } from '@/lib/offers';

export default function OffersScreen() {
  const t = useT();
  const { offers: all, loading, reload } = useOffers();
  // Points rewards live on the Points screen.
  const offers = all.filter((o) => o.points_cost == null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <Screen tabs={false} onRefresh={reload} refreshing={loading && offers.length > 0}>
      {notice ? (
        <ThemedText type="small" themeColor="primary">
          {notice}
        </ThemedText>
      ) : null}
      {!loading && offers.length === 0 ? <EmptyState icon="pricetags" title={t('offers.empty')} /> : null}
      <View style={{ gap: Spacing.three }}>
        {offers.map((o, i) => (
          <Appear key={o.id} index={i}>
            <OfferCard offer={o} onNotice={setNotice} />
          </Appear>
        ))}
      </View>
    </Screen>
  );
}
