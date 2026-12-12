import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Icon, PressScale } from '@/components/ui';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { LANGUAGES, scriptFont, useI18n } from '@/lib/i18n';

/** Compact EN / हि / తె switch for screens before sign-in. */
export function LanguageSwitch() {
  const theme = useTheme();
  const { lang, setLang } = useI18n();
  const short = { en: 'EN', hi: 'हि', te: 'తె' } as const;
  return (
    <View style={[styles.wrap, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
      <Icon name="language" size={16} color={theme.textSecondary} />
      {LANGUAGES.map((l) => {
        const active = l.value === lang;
        return (
          <PressScale
            key={l.value}
            scaleTo={0.9}
            accessibilityRole="button"
            accessibilityLabel={l.english}
            accessibilityState={{ selected: active }}
            onPress={() => setLang(l.value)}
            style={[styles.item, active && { backgroundColor: theme.primary }]}>
            <ThemedText
              style={{
                fontFamily: scriptFont(Type.bodyBold, l.value),
                fontSize: 13,
                lineHeight: 18,
                color: active ? theme.onPrimary : theme.text,
              }}>
              {short[l.value]}
            </ThemedText>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 2, borderWidth: 1, borderRadius: 999, paddingLeft: 10, padding: 3 },
  item: { minWidth: 36, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
});
