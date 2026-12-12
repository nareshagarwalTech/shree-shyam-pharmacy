import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Radius, Spacing, TabBarSpace, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { scriptFont, useI18n } from '@/lib/i18n';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Pressable that springs down a little while pressed. */
export function PressScale({
  children,
  style,
  scaleTo = 0.96,
  disabled,
  ...props
}: Omit<ComponentProps<typeof Pressable>, 'style' | 'children'> & {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
}) {
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(e) => {
        scale.set(withSpring(scaleTo, { damping: 18, stiffness: 320 }));
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, { damping: 14, stiffness: 260 }));
        props.onPressOut?.(e);
      }}
      style={[style, animated]}>
      {children}
    </AnimatedPressable>
  );
}

/** Fades and lifts a list item in, staggered by its position. */
export function Appear({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  return (
    <Animated.View
      entering={reduced ? undefined : FadeInDown.delay(Math.min(index, 8) * 50).duration(360)}
      style={style}>
      {children}
    </Animated.View>
  );
}

/** Lime icon disc + heading, used at the top of each card. */
export function SectionTitle({ icon, title, right }: { icon: IconName; title: string; right?: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={[styles.sectionIcon, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
        <Icon name={icon} size={17} color={theme.primary} />
      </View>
      <ThemedText type="subtitle" style={{ flex: 1, fontSize: 18 }}>
        {title}
      </ThemedText>
      {right}
    </View>
  );
}

/** Big icon, a line of text and an optional action, for empty lists. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Appear>
      <Card style={{ alignItems: 'center', paddingVertical: Spacing.four, gap: Spacing.two }}>
        <View style={[styles.emptyIcon, { backgroundColor: theme.primary }]}>
          <Icon name={icon} size={30} color={theme.onPrimary} />
        </View>
        <ThemedText type="subtitle" style={{ textAlign: 'center' }}>
          {title}
        </ThemedText>
        {body ? (
          <ThemedText type="small" themeColor="textSecondary" style={{ textAlign: 'center' }}>
            {body}
          </ThemedText>
        ) : null}
        {action ? <View style={{ alignSelf: 'stretch', marginTop: Spacing.one }}>{action}</View> : null}
      </Card>
    </Appear>
  );
}

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) {
  const theme = useTheme();
  return <Ionicons name={name} size={size} color={color ?? theme.text} />;
}

export function Screen({
  children,
  scroll = true,
  onRefresh,
  refreshing,
  tabs = true,
}: {
  children: ReactNode;
  scroll?: boolean;
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Leave room for the floating tab bar. Off for pushed screens. */
  tabs?: boolean;
}) {
  const theme = useTheme();
  const inner = <View style={styles.inner}>{children}</View>;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: theme.background }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.scroll, { paddingBottom: tabs ? TabBarSpace + Spacing.four : Spacing.six }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={theme.primary} />
            ) : undefined
          }>
          {inner}
        </ScrollView>
      ) : (
        inner
      )}
    </SafeAreaView>
  );
}

/** Big screen heading with an optional lime kicker above it. */
export function Heading({ kicker, title, right }: { kicker?: string; title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.three }}>
      <View style={{ flex: 1, gap: 2 }}>
        {kicker ? (
          <ThemedText type="label" themeColor="primary">
            {kicker}
          </ThemedText>
        ) : null}
        <ThemedText type="title">{title}</ThemedText>
      </View>
      {right}
    </View>
  );
}

export function Card({
  children,
  style,
  tone = 'default',
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'default' | 'accent' | 'hint' | 'warn';
}) {
  const theme = useTheme();
  const tones = {
    default: { backgroundColor: theme.backgroundElement, borderColor: theme.border },
    accent: { backgroundColor: theme.primary, borderColor: theme.primary },
    hint: { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder },
    warn: { backgroundColor: '#2A1C17', borderColor: '#5C3424' },
  };
  return <View style={[styles.card, tones[tone], style]}>{children}</View>;
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const look = {
    primary: { bg: theme.primary, fg: theme.onPrimary, border: theme.primary },
    secondary: { bg: theme.backgroundElement, fg: theme.text, border: theme.borderStrong },
    ghost: { bg: 'transparent', fg: theme.primary, border: 'transparent' },
    danger: { bg: 'transparent', fg: theme.danger, border: theme.danger },
  }[variant];
  const inactive = disabled || loading;
  return (
    <PressScale
      accessibilityRole="button"
      onPress={onPress}
      disabled={inactive}
      style={[styles.button, { backgroundColor: look.bg, borderColor: look.border, opacity: inactive ? 0.45 : 1 }, style]}>
      {loading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {icon ? <Icon name={icon} size={18} color={look.fg} /> : null}
          <ThemedText style={{ color: look.fg, fontFamily: Type.bodyBold, fontSize: 15, lineHeight: 20 }}>{title}</ThemedText>
        </View>
      )}
    </PressScale>
  );
}

/** The big lime "do it" button with a dark arrow disc on the right. */
export function MainAction({
  title,
  onPress,
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const inactive = disabled || loading;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={inactive}
      scaleTo={0.97}
      style={[styles.mainAction, { backgroundColor: theme.primary, opacity: inactive ? 0.45 : 1 }]}>
      <ThemedText style={{ color: theme.onPrimary, fontFamily: Type.display, fontSize: 19, lineHeight: 24, flex: 1 }} numberOfLines={1}>
        {title}
      </ThemedText>
      <View style={[styles.mainActionDisc, { backgroundColor: theme.onPrimary }]}>
        {loading ? <ActivityIndicator color={theme.primary} /> : <Icon name="arrow-forward" size={22} color={theme.primary} />}
      </View>
    </PressScale>
  );
}

/** Round icon button, as used for back, search and the avatar. */
export function IconButton({
  icon,
  label,
  onPress,
  children,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      scaleTo={0.9}
      style={[styles.iconButton, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      {children ?? (icon ? <Icon name={icon} /> : null)}
    </PressScale>
  );
}

/** Big square shortcut tile: light or dark. */
export function Tile({
  icon,
  title,
  onPress,
  light,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  light?: boolean;
}) {
  const theme = useTheme();
  const fg = light ? theme.onInverse : theme.text;
  return (
    <PressScale
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.tile,
        light
          ? { backgroundColor: theme.inverse, borderColor: theme.inverse }
          : { backgroundColor: theme.backgroundElement, borderColor: theme.border },
      ]}>
      <View style={[styles.tileIcon, { backgroundColor: light ? theme.onInverse : theme.primary }]}>
        <Icon name={icon} size={22} color={light ? theme.primary : theme.onPrimary} />
      </View>
      <ThemedText style={{ color: fg, fontFamily: Type.display, fontSize: 17 }} numberOfLines={2}>
        {title}
      </ThemedText>
    </PressScale>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const theme = useTheme();
  const { lang } = useI18n();
  return (
    <View style={{ gap: 6 }}>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
      <TextInput
        placeholderTextColor="#6B6E75"
        selectionColor={theme.primary}
        {...props}
        style={[
          styles.input,
          {
            color: theme.text,
            backgroundColor: theme.background,
            borderColor: theme.border,
            minHeight: props.multiline ? 96 : 52,
            textAlignVertical: props.multiline ? 'top' : 'center',
            fontFamily: scriptFont(Type.body, lang),
          },
          props.style,
        ]}
      />
      {hint ? (
        <ThemedText type="small" themeColor="textSecondary">
          {hint}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.segment}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <PressScale
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            style={[
              styles.segmentItem,
              {
                backgroundColor: theme.background,
                borderColor: active ? theme.primary : theme.border,
                borderWidth: active ? 2 : 1,
              },
            ]}>
            {o.icon ? <Icon name={o.icon} size={20} color={active ? theme.primary : theme.textSecondary} /> : null}
            <ThemedText
              type="smallBold"
              style={{ color: active ? theme.text : theme.textSecondary, fontSize: 14, textAlign: 'center' }}>
              {o.label}
            </ThemedText>
          </PressScale>
        );
      })}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <ThemedText type="small" themeColor="danger">
      {children}
    </ThemedText>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: IconName;
}) {
  const theme = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      scaleTo={0.93}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? theme.primary : theme.backgroundElement,
          borderColor: selected ? theme.primary : theme.border,
        },
      ]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {icon ? <Icon name={selected ? 'checkmark' : icon} size={15} color={selected ? theme.onPrimary : theme.textSecondary} /> : null}
        <ThemedText type="smallBold" style={{ color: selected ? theme.onPrimary : theme.text }}>
          {label}
        </ThemedText>
      </View>
    </PressScale>
  );
}

export function Badge({ label, tone }: { label: string; tone: 'rx' | 'muted' | 'ok' | 'warn' }) {
  const colors = {
    rx: { bg: '#3A1A1A', fg: '#FF9C9C' },
    muted: { bg: '#232529', fg: '#A3A6AD' },
    ok: { bg: '#232517', fg: '#C6F432' },
    warn: { bg: '#2A1C17', fg: '#FF8A65' },
  }[tone];
  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]}>
      <ThemedText style={{ color: colors.fg, fontSize: 11, lineHeight: 16, fontFamily: Type.bodyBold }}>{label}</ThemedText>
    </View>
  );
}

export function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.stepper, { borderColor: theme.borderStrong }]}>
      <Pressable accessibilityLabel="Decrease quantity" onPress={() => onChange(value - 1)} style={styles.stepBtn}>
        <Icon name="remove" size={18} />
      </Pressable>
      <ThemedText type="smallBold" style={{ minWidth: 20, textAlign: 'center' }}>
        {value}
      </ThemedText>
      <Pressable
        accessibilityLabel="Increase quantity"
        onPress={() => onChange(value + 1)}
        style={[styles.stepBtn, { backgroundColor: theme.primary, borderRadius: 18 }]}>
        <Icon name="add" size={18} color={theme.onPrimary} />
      </Pressable>
    </View>
  );
}

/** Thin progress meter, lime when plenty is left and coral when low. */
export function Meter({ fraction, low }: { fraction: number; low?: boolean }) {
  const theme = useTheme();
  const pct = Math.max(0.06, Math.min(1, fraction));
  const width = useSharedValue(0);
  useEffect(() => {
    width.set(withTiming(pct * 100, { duration: 700 }));
  }, [pct, width]);
  const animated = useAnimatedStyle(() => ({ width: `${width.value}%` }));
  return (
    <View style={[styles.meter, { backgroundColor: theme.border }]}>
      <Animated.View style={[styles.meter, { backgroundColor: low ? theme.warning : theme.primary }, animated]} />
    </View>
  );
}

/** A label, an optional line under it, and a lime on/off switch. */
export function ToggleRow({
  icon,
  title,
  body,
  value,
  onChange,
  disabled,
}: {
  icon: IconName;
  title: string;
  body?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const reduced = useReducedMotion();
  const x = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    x.set(reduced ? (value ? 1 : 0) : withTiming(value ? 1 : 0, { duration: 180 }));
  }, [value, reduced, x]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 20 }] }));
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={title}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={[styles.toggleRow, { opacity: disabled ? 0.5 : 1 }]}>
      <Icon name={icon} size={20} color={value ? theme.primary : theme.textSecondary} />
      <View style={{ flex: 1, gap: 2 }}>
        <ThemedText type="smallBold" style={{ fontSize: 15 }}>
          {title}
        </ThemedText>
        {body ? (
          <ThemedText type="small" themeColor="textSecondary" style={{ fontSize: 12 }}>
            {body}
          </ThemedText>
        ) : null}
      </View>
      <View style={[styles.track, { backgroundColor: value ? theme.primary : theme.backgroundSelected, borderColor: value ? theme.primary : theme.borderStrong }]}>
        <Animated.View style={[styles.knob, { backgroundColor: value ? theme.onPrimary : theme.textSecondary }, knob]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  track: { width: 50, height: 30, borderRadius: 15, borderWidth: 1, padding: 3, justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11 },
  scroll: { flexGrow: 1 },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingTop: Spacing.three,
    gap: Spacing.three,
  },
  card: { borderRadius: Radius.lg, borderWidth: 1, padding: Spacing.three, gap: Spacing.two + 2 },
  button: {
    minHeight: 48,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  mainAction: {
    height: 64,
    borderRadius: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 26,
    paddingRight: 8,
  },
  mainActionDisc: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  sectionIcon: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  tileIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  iconButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tile: {
    flex: 1,
    minHeight: 112,
    gap: Spacing.two,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.three,
    justifyContent: 'space-between',
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    fontSize: 16,
    fontFamily: Type.body,
  },
  segment: { flexDirection: 'row', gap: Spacing.two },
  segmentItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: Radius.md, paddingVertical: 8, paddingHorizontal: 6, gap: 4 },
  chip: { borderWidth: 1, borderRadius: Radius.pill, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: Radius.pill, padding: 3 },
  stepBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  meter: { height: 6, borderRadius: 3, width: 60, overflow: 'hidden' },
});
