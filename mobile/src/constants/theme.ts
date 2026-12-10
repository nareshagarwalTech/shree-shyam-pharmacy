import '@/global.css';

import { Platform } from 'react-native';

import { BRAND } from '@/config/brand';

export const Colors = {
  light: {
    text: '#0f172a',
    background: '#f8fafc',
    backgroundElement: '#ffffff',
    backgroundSelected: '#e2e8f0',
    textSecondary: '#64748b',
    primary: BRAND.primaryColor,
    primaryDark: BRAND.primaryDark,
    primarySoft: '#d1fae5',
    border: '#e2e8f0',
    danger: '#dc2626',
    warning: '#d97706',
  },
  dark: {
    text: '#f8fafc',
    background: '#0b1120',
    backgroundElement: '#162032',
    backgroundSelected: '#1e293b',
    textSecondary: '#94a3b8',
    primary: BRAND.primaryColor,
    primaryDark: '#34d399',
    primarySoft: '#064e3b',
    border: '#1e293b',
    danger: '#f87171',
    warning: '#fbbf24',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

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

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const Radius = { sm: 8, md: 12, lg: 16 } as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 640;
