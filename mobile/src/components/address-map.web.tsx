import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Icon } from '@/components/ui';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { Pin } from './address-map';

export type { Pin };

/**
 * Web preview stand-in: react-native-maps has no web version. The phone app
 * shows a real map here. Shows the pin's coordinates.
 */
export function AddressMap({ jumpTo, height = 260 }: { jumpTo: Pin; onMove: (p: Pin) => void; height?: number }) {
  const theme = useTheme();
  const lines = Array.from({ length: 9 }, (_, i) => i);
  return (
    <View style={[styles.wrap, { height, borderColor: theme.border, backgroundColor: '#1B1D21' }]}>
      {lines.map((i) => (
        <View key={`h${i}`} style={[styles.road, { top: `${i * 12 + 4}%`, height: i % 3 === 0 ? 6 : 2 }]} />
      ))}
      {lines.map((i) => (
        <View key={`v${i}`} style={[styles.road, { left: `${i * 13 + 2}%`, width: i % 4 === 1 ? 6 : 2, top: 0, bottom: 0, right: undefined }]} />
      ))}
      <View style={[styles.block, { left: '18%', top: '20%', width: '22%', height: '18%' }]} />
      <View style={[styles.block, { left: '58%', top: '55%', width: '26%', height: '22%', backgroundColor: '#1F2A1E' }]} />
      <View pointerEvents="none" style={styles.pin}>
        <Icon name="location" size={40} color={theme.primary} />
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.coords}>
        {jumpTo.latitude.toFixed(5)}, {jumpTo.longitude.toFixed(5)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: Radius.md, overflow: 'hidden', borderWidth: 1 },
  road: { position: 'absolute', left: 0, right: 0, backgroundColor: '#2A2D33' },
  block: { position: 'absolute', backgroundColor: '#22252A', borderRadius: 4 },
  pin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -20, marginTop: -38 },
  coords: { position: 'absolute', bottom: 6, right: 10, fontSize: 11 },
});
