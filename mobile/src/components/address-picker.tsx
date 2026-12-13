import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Icon } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ADDRESS_ICON, addressLabelText, addressText } from '@/lib/addresses';
import { useT } from '@/lib/i18n';
import type { SavedAddress } from '@/lib/supabase';

/** One saved address as a selectable row (checkout) or a tappable row (address book). */
export function AddressRow({
  a,
  selected,
  onPress,
  trailing,
}: {
  a: SavedAddress;
  selected?: boolean;
  onPress?: () => void;
  trailing?: 'radio' | 'edit';
}) {
  const t = useT();
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={trailing === 'radio' ? 'radio' : 'button'}
      accessibilityState={{ selected }}
      style={[
        styles.row,
        { borderColor: selected ? theme.primary : theme.border, backgroundColor: selected ? 'rgba(198,244,50,0.08)' : 'transparent' },
      ]}>
      <View style={[styles.icon, { backgroundColor: theme.backgroundElement }]}>
        <Icon name={ADDRESS_ICON[a.label]} size={18} color={theme.primary} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <ThemedText type="smallBold">{addressLabelText(a.label)}</ThemedText>
          {a.is_default ? (
            <ThemedText type="small" themeColor="textSecondary">
              · {t('addr.default')}
            </ThemedText>
          ) : null}
          {a.lat != null ? <Icon name="pin" size={12} color={theme.textSecondary} /> : null}
        </View>
        <ThemedText type="small" numberOfLines={2}>
          {addressText(a)}
        </ThemedText>
        {a.landmark ? (
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {t('addr.near', { place: a.landmark })}
          </ThemedText>
        ) : null}
      </View>
      {trailing === 'radio' ? (
        <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? theme.primary : theme.textSecondary} />
      ) : trailing === 'edit' ? (
        <Icon name="create-outline" size={20} color={theme.textSecondary} />
      ) : null}
    </Pressable>
  );
}

/** Checkout: choose where to deliver, or add a new address on the map. */
export function AddressPicker({
  addresses,
  value,
  onChange,
}: {
  addresses: SavedAddress[];
  value: string | null;
  onChange: (id: string) => void;
}) {
  const t = useT();
  return (
    <View style={{ gap: Spacing.two }}>
      {addresses.map((a) => (
        <AddressRow key={a.id} a={a} selected={a.id === value} onPress={() => onChange(a.id)} trailing="radio" />
      ))}
      <Button
        title={addresses.length ? t('addr.addNew') : t('addr.addFirst')}
        icon="map-outline"
        variant="secondary"
        onPress={() => router.push('/address/edit')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, padding: Spacing.two, borderRadius: Radius.md, borderWidth: 1 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
