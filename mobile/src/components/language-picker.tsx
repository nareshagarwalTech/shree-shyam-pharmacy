import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Appear, Icon, PressScale } from '@/components/ui';
import { BRAND } from '@/config/brand';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { LANGUAGES, scriptFont, translate, useI18n, type Lang } from '@/lib/i18n';

/** The language choice as three big cards, each written in its own script. */
export function LanguageOptions({ onPicked }: { onPicked?: (lang: Lang) => void }) {
  const theme = useTheme();
  const { lang, setLang } = useI18n();
  return (
    <View style={{ gap: Spacing.two + 2 }}>
      {LANGUAGES.map((l, i) => {
        const active = l.value === lang;
        return (
          <Appear key={l.value} index={i}>
            <PressScale
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={l.english}
              onPress={() => {
                setLang(l.value);
                onPicked?.(l.value);
              }}
              style={[
                styles.option,
                active
                  ? { backgroundColor: theme.primary, borderColor: theme.primary }
                  : { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              ]}>
              <View style={{ flex: 1 }}>
                <ThemedText
                  style={{
                    fontFamily: scriptFont(Type.display, l.value),
                    fontSize: 24,
                    lineHeight: l.value === 'en' ? 30 : 38,
                    color: active ? theme.onPrimary : theme.text,
                  }}>
                  {l.native}
                </ThemedText>
                {l.value !== 'en' ? (
                  <ThemedText type="small" style={{ color: active ? theme.onPrimary : theme.textSecondary }}>
                    {l.english}
                  </ThemedText>
                ) : null}
              </View>
              <View
                style={[
                  styles.radio,
                  { borderColor: active ? theme.onPrimary : theme.borderStrong, backgroundColor: active ? theme.onPrimary : 'transparent' },
                ]}>
                {active ? <Icon name="checkmark" size={16} color={theme.primary} /> : null}
              </View>
            </PressScale>
          </Appear>
        );
      })}
    </View>
  );
}

/** First-launch screen. Picking a language saves it and moves on. */
export function LanguagePicker() {
  const theme = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={styles.wrap}>
        <ThemedText style={styles.logo}>
          {BRAND.displayName.toLowerCase()}
          <ThemedText style={[styles.logo, { color: theme.primary }]}>.</ThemedText>
        </ThemedText>
        <View style={[styles.globe, { backgroundColor: theme.primarySoft, borderColor: theme.primaryBorder }]}>
          <Icon name="language" size={30} color={theme.primary} />
        </View>
        {/* Shown in all three languages, since none is chosen yet. */}
        <View style={{ gap: 2 }}>
          <ThemedText type="title" style={{ fontSize: 28, lineHeight: 34 }}>
            {translate('lang.choose', undefined, 'en')}
          </ThemedText>
          <ThemedText style={{ fontFamily: scriptFont(Type.bodyBold, 'hi'), fontSize: 16, lineHeight: 26 }} themeColor="textSecondary">
            {translate('lang.choose', undefined, 'hi')}
          </ThemedText>
          <ThemedText style={{ fontFamily: scriptFont(Type.bodyBold, 'te'), fontSize: 16, lineHeight: 28 }} themeColor="textSecondary">
            {translate('lang.choose', undefined, 'te')}
          </ThemedText>
        </View>
        <LanguageOptions />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 18, paddingTop: Spacing.five, gap: Spacing.four },
  logo: { fontFamily: Type.display, fontSize: 32, lineHeight: 38, letterSpacing: -0.5 },
  globe: { width: 64, height: 64, borderRadius: 32, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: 20,
    paddingVertical: 16,
    minHeight: 76,
  },
  radio: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
