import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { CartBar } from '@/components/cart-bar';
import { MedicineRow , MedIcon } from '@/components/medicine-row';
import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, Screen, SectionTitle, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useCart } from '@/lib/cart';
import { formatRupees } from '@/lib/format';
import { fetchAlternatives, fetchMedicine, medicinePrice } from '@/lib/medicines';
import type { Medicine } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

export default function MedicineDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const { lines, add, setQty } = useCart();
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [alternatives, setAlternatives] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([fetchMedicine(id), fetchAlternatives(id)]).then(([m, alts]) => {
      if (!active) return;
      setMedicine(m);
      setAlternatives(alts);
      setLoading(false);
    });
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
  if (!medicine) {
    return (
      <Screen tabs={false}>
        <EmptyState icon="alert-circle" title={t('med.notListed')} />
      </Screen>
    );
  }

  const line = lines.find((l) => l.key === medicine.id);
  const price = medicinePrice(medicine);
  const cheaper = alternatives.filter((a) => {
    const p = medicinePrice(a);
    return p != null && price != null && p < price && a.in_stock;
  });
  const inCart = new Set(lines.map((l) => l.key));

  return (
    <Screen tabs={false}>
      <Appear style={{ gap: Spacing.one }}>
        <MedIcon form={medicine.form} size={56} />
        <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' }}>
          <ThemedText type="title">{medicine.brand_name}</ThemedText>
          {medicine.rx_required ? <Badge label={t('med.rxNeeded')} tone="rx" /> : <Badge label={t('med.noRx')} tone="ok" />}
        </View>
        <ThemedText themeColor="textSecondary">{medicine.composition}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {[medicine.form, medicine.pack_size, medicine.manufacturer].filter(Boolean).join(' · ')}
        </ThemedText>
      </Appear>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two }}>
          <ThemedText type="subtitle">{formatRupees(price)}</ThemedText>
          {medicine.selling_price != null && medicine.mrp != null && medicine.selling_price < medicine.mrp ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('med.mrp', { amount: formatRupees(medicine.mrp) })}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {t('med.finalPrice')}
        </ThemedText>
        {!medicine.in_stock ? (
          <Badge label={t('med.outNow')} tone="muted" />
        ) : line ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <Stepper value={line.qty} onChange={(q) => setQty(line.key, q)} />
            <Button title={t('reviewOrder')} icon="bag-handle-outline" variant="secondary" onPress={() => router.navigate('/')} style={{ flex: 1 }} />
          </View>
        ) : (
          <Button title={t('med.addToOrder')} icon="add" onPress={() => add(medicine)} />
        )}
        {medicine.rx_required ? (
          <ThemedText type="small" themeColor="danger">
            {t('med.rxWarn')}
          </ThemedText>
        ) : null}
      </Card>

      {alternatives.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          <SectionTitle icon="swap-horizontal" title={t('med.otherBrands')} />
          <ThemedText type="small" themeColor="textSecondary">
            {cheaper.length > 0 ? t('med.cheaper', { count: cheaper.length }) : t('med.sameSalt')}
          </ThemedText>
          {alternatives.map((a, i) => (
            <Appear key={a.id} index={i + 1}>
              <MedicineRow medicine={a} inCart={inCart.has(a.id)} onAdd={() => add(a)} />
            </Appear>
          ))}
        </View>
      ) : null}

      <CartBar />
    </Screen>
  );
}
