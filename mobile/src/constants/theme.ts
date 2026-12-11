import '@/global.css';

import { Platform } from 'react-native';

import { BRAND } from '@/config/brand';

/**
 * Kit look: near-black surfaces, off-white text and one loud lime accent.
 * The app is dark only, so both schemes share the same palette.
 */
const kit = {
  text: '#F3F4F1',
  textSecondary: '#A3A6AD',
  background: '#0F1012',
  backgroundElement: '#18191C',
  backgroundSelected: '#232529',
  border: '#2A2C30',
  borderStrong: '#3A3C41',
  primary: BRAND.primaryColor,
  /** Text and icons that sit on the lime accent. */
  onPrimary: '#0F1012',
  /** Lime used as a text colour on dark surfaces. */
  primaryDark: BRAND.primaryColor,
  primarySoft: '#232517',
  primaryBorder: '#4A5A12',
  primaryText: '#E6F5B8',
  /** Light surface used for the tab bar and secondary hero tiles. */
  inverse: '#F3F4F1',
  onInverse: '#0F1012',
  danger: '#FF6B6B',
  warning: '#FF8A65',
} as const;

export const Colors = { light: kit, dark: kit } as const;

export type ThemeColor = keyof typeof kit;

export const Fonts = Platform.select({
  ios: { sans: 'system-ui', serif: 'ui-serif', rounded: 'ui-rounded', mono: 'ui-monospace' },
  default: { sans: 'normal', serif: 'serif', rounded: 'normal', mono: 'monospace' },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

/** Loaded in app/_layout.tsx with useFonts. */
export const Type = {
  display: 'SpaceGrotesk_700Bold',
  displayMedium: 'SpaceGrotesk_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodyBold: 'Inter_600SemiBold',
} as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = { sm: 10, md: 16, lg: 22, xl: 26, pill: 999 } as const;

/** Space the floating tab bar takes at the bottom of each tab screen. */
export const TabBarSpace = 112;
export const MaxContentWidth = 640;
