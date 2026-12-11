import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { CartBar } from '@/components/cart-bar';
import { MedicineRow } from '@/components/medicine-row';
import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, Screen, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useCart } from '@/lib/cart';
import { formatRupees } from '@/lib/format';
import { fetchAlternatives, fetchMedicine, medicinePrice } from '@/lib/medicines';
import type { Medicine } from '@/lib/supabase';

export default function MedicineDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
        <ThemedText>This medicine is no longer listed.</ThemedText>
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
      <View style={{ gap: Spacing.one }}>
        <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'center', flexWrap: 'wrap' }}>
          <ThemedText type="title">{medicine.brand_name}</ThemedText>
          {medicine.rx_required ? <Badge label="Prescription needed" tone="rx" /> : <Badge label="No prescription needed" tone="ok" />}
        </View>
        <ThemedText themeColor="textSecondary">{medicine.composition}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {[medicine.form, medicine.pack_size, medicine.manufacturer].filter(Boolean).join(' · ')}
        </ThemedText>
      </View>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two }}>
          <ThemedText type="subtitle">{formatRupees(price)}</ThemedText>
          {medicine.selling_price != null && medicine.mrp != null && medicine.selling_price < medicine.mrp ? (
            <ThemedText type="small" themeColor="textSecondary">
              MRP {formatRupees(medicine.mrp)}
            </ThemedText>
          ) : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          Final price is confirmed by the pharmacist before you pay.
        </ThemedText>
        {!medicine.in_stock ? (
          <Badge label="Out of stock right now" tone="muted" />
        ) : line ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <Stepper value={line.qty} onChange={(q) => setQty(line.key, q)} />
            <Button title="Review order" variant="secondary" onPress={() => router.navigate('/')} style={{ flex: 1 }} />
          </View>
        ) : (
          <Button title="Add to order" onPress={() => add(medicine)} />
        )}
        {medicine.rx_required ? (
          <ThemedText type="small" themeColor="danger">
            You&apos;ll need to attach a prescription for this one when you order.
          </ThemedText>
        ) : null}
      </Card>

      {alternatives.length > 0 ? (
        <View style={{ gap: Spacing.two }}>
          <ThemedText type="subtitle">Same medicine, other brands</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {cheaper.length > 0
              ? `${cheaper.length} cheaper option${cheaper.length === 1 ? '' : 's'} with the same salt and strength. Ask your doctor or pharmacist before switching.`
              : 'Same salt and strength. Ask your doctor or pharmacist before switching.'}
          </ThemedText>
          {alternatives.map((a) => (
            <MedicineRow key={a.id} medicine={a} inCart={inCart.has(a.id)} onAdd={() => add(a)} />
          ))}
        </View>
      ) : null}

      <CartBar />
    </Screen>
  );
}
