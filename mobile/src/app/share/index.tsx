import { router } from 'expo-router';
import { useState } from 'react';
import { Share, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, ErrorText, Icon, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { linkState, revokeShareLink, shareUrl, useShareLinks } from '@/lib/share';

export default function ShareLinksScreen() {
  const theme = useTheme();
  const t = useT();
  const { links, loading, reload } = useShareLinks();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(id: string) {
    setError(null);
    try {
      await revokeShareLink(id);
      setConfirm(null);
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWrong'));
    }
  }

  return (
    <Screen tabs={false} onRefresh={reload} refreshing={loading && links.length > 0}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('share.listIntro')}
      </ThemedText>
      <ErrorText>{error}</ErrorText>
      {!loading && links.length === 0 ? (
        <EmptyState
          icon="link"
          title={t('share.none')}
          action={<Button title={t('share.new')} icon="add" onPress={() => router.push('/share/new')} />}
        />
      ) : null}
      {links.map((l, i) => {
        const state = linkState(l);
        return (
          <Appear key={l.id} index={i}>
            <Card style={{ opacity: state === 'active' ? 1 : 0.6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.two }}>
                <Icon name={l.has_pin ? 'lock-closed' : 'link'} size={18} color={state === 'active' ? theme.primary : theme.textSecondary} />
                <ThemedText type="smallBold" style={{ flex: 1, fontSize: 16 }} numberOfLines={1}>
                  {l.label || l.record_titles.join(', ')}
                </ThemedText>
                <Badge
                  label={state === 'active' ? t('share.active') : state === 'expired' ? t('share.expired') : t('share.revoked')}
                  tone={state === 'active' ? 'ok' : 'muted'}
                />
              </View>
              {l.label ? (
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                  {l.record_titles.join(', ')}
                </ThemedText>
              ) : null}
              <ThemedText type="small" themeColor="textSecondary">
                {l.open_count > 0
                  ? t('share.opened', { count: l.open_count, when: formatDateTime(l.last_opened_at ?? l.created_at) })
                  : t('share.notOpened')}
                {state === 'active' ? ` · ${t('share.until', { when: formatDateTime(l.expires_at) })}` : ''}
              </ThemedText>
              {state === 'active' ? (
                confirm === l.id ? (
                  <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                    <Button title={t('share.turnOff')} icon="close-circle-outline" variant="danger" style={{ flex: 1 }} onPress={() => revoke(l.id)} />
                    <Button title={t('keep')} variant="secondary" style={{ flex: 1 }} onPress={() => setConfirm(null)} />
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                    <Button
                      title={t('share.send')}
                      icon="share-social-outline"
                      variant="secondary"
                      style={{ flex: 1 }}
                      onPress={() => Share.share({ message: t('share.message', { url: shareUrl(l.token) }) })}
                    />
                    <Button title={t('share.turnOff')} variant="ghost" style={{ flex: 1 }} onPress={() => setConfirm(l.id)} />
                  </View>
                )
              ) : null}
            </Card>
          </Appear>
        );
      })}
    </Screen>
  );
}
