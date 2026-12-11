import { StyleSheet, Text, type TextProps } from 'react-native';

import { ThemeColor, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'hero' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'label' | 'link' | 'linkPrimary' | 'code';
  themeColor?: ThemeColor;
};

export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const linkColor = type === 'linkPrimary' ? { color: theme.primary } : null;
  return <Text style={[{ color: theme[themeColor ?? 'text'] }, styles[type], linkColor, style]} {...rest} />;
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
