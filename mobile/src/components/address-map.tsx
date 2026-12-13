import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { type Region } from 'react-native-maps';

import { Icon } from '@/components/ui';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export interface Pin {
  latitude: number;
  longitude: number;
}

/**
 * Map with a pin fixed in the middle: the customer drags the map to put the
 * pin on their door. Google Maps on Android, Apple Maps on iOS.
 * `jumpTo` moves the map (e.g. to the current location) when its value changes.
 */
export function AddressMap({ jumpTo, onMove, height = 260 }: { jumpTo: Pin; onMove: (p: Pin) => void; height?: number }) {
  const theme = useTheme();
  const map = useRef<MapView>(null);
  // Where the map opens; later moves go through animateToRegion.
  const [first] = useState<Region>(() => ({ ...jumpTo, latitudeDelta: 0.004, longitudeDelta: 0.004 }));

  useEffect(() => {
    map.current?.animateToRegion({ ...jumpTo, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 400);
  }, [jumpTo]);

  return (
    <View style={[styles.wrap, { height, borderColor: theme.border }]}>
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={first}
        onRegionChangeComplete={(r) => onMove({ latitude: r.latitude, longitude: r.longitude })}
        showsUserLocation
        showsMyLocationButton={false}
        toolbarEnabled={false}
      />
      <View pointerEvents="none" style={styles.pin}>
        <Icon name="location" size={40} color={theme.primary} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: Radius.md, overflow: 'hidden', borderWidth: 1 },
  // The tip of the icon sits on the centre of the map.
  pin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -20, marginTop: -38 },
});
