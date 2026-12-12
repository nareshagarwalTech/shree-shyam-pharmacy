import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button, PressScale } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatRupees } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { medicinePrice } from '@/lib/medicines';
import type { Medicine } from '@/lib/supabase';

type McName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** Picks a glyph from the dosage form: pill, bottle, tube, drops, injection… */
function formIcon(form: string | null | undefined): McName {
  const f = (form ?? '').toLowerCase();
  if (/syrup|suspension|liquid|solution|tonic/.test(f)) return 'bottle-tonic-plus-outline';
  if (/inject|vial|ampoule/.test(f)) return 'needle';
  if (/drop/.test(f)) return 'eyedropper';
  if (/cream|gel|ointment/.test(f)) return 'lotion-plus-outline';
  if (/inhal|rotacap/.test(f)) return 'lungs';
  if (/capsule/.test(f)) return 'pill';
  return 'pill';
}

export function MedIcon({ form, size = 44 }: { form?: string | null; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.icon,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
      ]}>
      <MaterialCommunityIcons name={formIcon(form)} size={size * 0.5} color={theme.primary} />
    </View>
  );
}

export function MedicineRow({ medicine, onAdd, inCart }: { medicine: Medicine; onAdd: () => void; inCart: boolean }) {
  const theme = useTheme();
  const t = useT();
  const price = medicinePrice(medicine);
  const discounted = medicine.selling_price != null && medicine.mrp != null && medicine.selling_price < medicine.mrp;
  return (
    <PressScale
      scaleTo={0.98}
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/medicine/[id]', params: { id: medicine.id } })}
      style={[styles.row, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
      <MedIcon form={medicine.form} />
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
          {!medicine.in_stock ? <Badge label={t('outOfStock')} tone="muted" /> : null}
        </View>
      </View>
      <Button
        title={inCart ? t('added') : t('add')}
        icon={inCart ? 'checkmark' : 'add'}
        variant={inCart ? 'secondary' : 'primary'}
        disabled={!medicine.in_stock}
        onPress={onAdd}
        style={{ minHeight: 40, paddingHorizontal: 14 }}
      />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three - 4, borderWidth: 1, borderRadius: 18, padding: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  icon: { borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
