import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees } from '@/lib/format';
import { medicinePrice } from '@/lib/medicines';
import type { Medicine } from '@/lib/supabase';

export function MedicineRow({ medicine, onAdd, inCart }: { medicine: Medicine; onAdd: () => void; inCart: boolean }) {
  const theme = useTheme();
  const price = medicinePrice(medicine);
  const discounted = medicine.selling_price != null && medicine.mrp != null && medicine.selling_price < medicine.mrp;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/medicine/[id]', params: { id: medicine.id } })}
      style={[styles.row, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.titleRow}>
          <ThemedText type="smallBold" style={{ fontSize: 16 }}>
            {medicine.brand_name}
          </ThemedText>
          {medicine.rx_required ? <Badge label="Rx" tone="rx" /> : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {medicine.composition}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {[medicine.pack_size, medicine.manufacturer].filter(Boolean).join(' · ')}
        </ThemedText>
        <View style={styles.titleRow}>
          <ThemedText type="smallBold">{formatRupees(price)}</ThemedText>
          {discounted ? (
            <ThemedText type="small" themeColor="textSecondary" style={{ textDecorationLine: 'line-through' }}>
              {formatRupees(medicine.mrp)}
            </ThemedText>
          ) : null}
          {!medicine.in_stock ? <Badge label="Out of stock" tone="muted" /> : null}
        </View>
      </View>
      <Button
        title={inCart ? 'Added' : 'Add'}
        variant={inCart ? 'secondary' : 'primary'}
        disabled={!medicine.in_stock}
        onPress={onAdd}
        style={{ minHeight: 40, paddingHorizontal: 18 }}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, borderWidth: 1, borderRadius: 14, padding: Spacing.three },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
});
