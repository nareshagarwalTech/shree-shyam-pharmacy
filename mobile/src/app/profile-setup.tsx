import { ThemedText } from '@/components/themed-text';
import { ProfileForm } from '@/components/profile-form';
import { StyleSheet, View } from 'react-native';

import { Appear, Button, Icon, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';

export default function ProfileSetupScreen() {
  const { signOut } = useAuth();
  const t = useT();
  const theme = useTheme();
  return (
    <Screen tabs={false}>
      <Appear style={{ gap: Spacing.two }}>
        <View style={[styles.wave, { backgroundColor: theme.primary }]}>
          <Icon name="hand-left" size={28} color={theme.onPrimary} />
        </View>
        <ThemedText type="title">{t('profile.welcome')}</ThemedText>
        <ThemedText themeColor="textSecondary">{t('profile.welcomeHint')}</ThemedText>
      </Appear>
      <ProfileForm submitLabel={t('continue')} askReferral />
      <Button title={t('profile.otherNumber')} variant="secondary" onPress={signOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  wave: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
});
