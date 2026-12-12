import { StyleSheet, Text, type TextProps, type TextStyle } from 'react-native';

import { ThemeColor, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { scriptFont, useI18n, type Lang } from '@/lib/i18n';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'hero' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'label' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const { lang } = useI18n();
  const linkColor = type === 'linkPrimary' ? { color: theme.primary } : null;
  const merged = (StyleSheet.flatten([{ color: theme[themeColor ?? 'text'] }, styles[type], linkColor, style]) ?? {}) as TextStyle;
  return <Text style={forScript(merged, lang)} {...rest} />;
}

/**
 * Devanagari and Telugu need their own font, taller lines and no negative
 * letter spacing (which breaks joined letters).
 */
export function forScript(style: TextStyle, lang: Lang): TextStyle {
  if (lang === 'en') return style;
  return {
    ...style,
    fontFamily: scriptFont(style.fontFamily, lang),
    letterSpacing: style.letterSpacing && style.letterSpacing < 0 ? 0 : style.letterSpacing,
    lineHeight: style.lineHeight ? Math.round(style.lineHeight * 1.25) : undefined,
    textTransform: 'none',
  };
}

const styles = StyleSheet.create({
  small: { fontFamily: Type.body, fontSize: 14, lineHeight: 20 },
  smallBold: { fontFamily: Type.bodyBold, fontSize: 14, lineHeight: 20 },
  default: { fontFamily: Type.body, fontSize: 16, lineHeight: 24 },
  /** Big numbers and headline moments (price, "Out for delivery"). */
  hero: { fontFamily: Type.display, fontSize: 44, lineHeight: 46, letterSpacing: -1.5 },
  title: { fontFamily: Type.display, fontSize: 32, lineHeight: 36, letterSpacing: -1 },
  subtitle: { fontFamily: Type.display, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  /** Small caps-style kicker above a heading. */
  label: { fontFamily: Type.bodyBold, fontSize: 12, lineHeight: 16, letterSpacing: 0.8, textTransform: 'uppercase' },
  link: { fontFamily: Type.bodyBold, lineHeight: 30, fontSize: 14 },
  linkPrimary: { fontFamily: Type.bodyBold, lineHeight: 30, fontSize: 14 },
  code: { fontFamily: Type.bodyMedium, fontSize: 12 },
});
