import { Tabs, type BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Icon, type IconName } from '@/components/ui';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useI18n, type TKey } from '@/lib/i18n';

const TABS: Record<string, { label: TKey; icon: IconName; iconActive: IconName }> = {
  index: { label: 'tab.home', icon: 'home-outline', iconActive: 'home' },
  medicines: { label: 'tab.search', icon: 'search-outline', iconActive: 'search' },
  reminders: { label: 'tab.refills', icon: 'alarm-outline', iconActive: 'alarm' },
  records: { label: 'tab.locker', icon: 'folder-open-outline', iconActive: 'folder-open' },
  orders: { label: 'tab.orders', icon: 'receipt-outline', iconActive: 'receipt' },
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const SLIDE = LinearTransition.springify().damping(18).stiffness(220);

/** Kit's floating light pill: the active tab is a dark capsule with a lime icon and label. */
function KitTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) + 8 }]}>
      <View style={[styles.bar, { backgroundColor: theme.inverse }]}>
        {state.routes.map((route, index) => {
          const tab = TABS[route.name];
          if (!tab) return null;
          const focused = state.index === index;
          return (
            <AnimatedPressable
              key={route.key}
              layout={SLIDE}
              accessibilityRole="tab"
              accessibilityLabel={t(tab.label)}
              accessibilityState={{ selected: focused }}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={[styles.item, focused && { flex: 2.2, backgroundColor: theme.onInverse, paddingHorizontal: 10 }]}>
              <Icon name={focused ? tab.iconActive : tab.icon} size={focused ? 18 : 22} color={focused ? theme.primary : theme.onInverse} />
              {focused ? (
                <Animated.View entering={FadeIn.duration(220).delay(80)} style={{ flexShrink: 1 }}>
                  <ThemedText numberOfLines={1} style={{ color: theme.primary, fontFamily: Type.bodyBold, fontSize: 13, lineHeight: 18 }}>
                    {t(tab.label)}
                  </ThemedText>
                </Animated.View>
              ) : null}
            </AnimatedPressable>
          );
        })}
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  const { t } = useI18n();
  return (
    <Tabs
      tabBar={(props) => <KitTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: theme.background } }}>
      <Tabs.Screen name="index" options={{ title: t('tab.home') }} />
      <Tabs.Screen name="medicines" options={{ title: t('tab.search') }} />
      <Tabs.Screen name="reminders" options={{ title: t('tab.refills') }} />
      <Tabs.Screen name="records" options={{ title: t('tab.locker') }} />
      <Tabs.Screen name="orders" options={{ title: t('tab.orders') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 18, right: 18, alignItems: 'center' },
  bar: {
    width: '100%',
    maxWidth: 520,
    height: 64,
    borderRadius: 32,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    gap: 4,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  item: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
