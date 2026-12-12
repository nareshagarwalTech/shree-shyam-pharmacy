import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, ErrorText, Field, Icon, MainAction, Screen, SectionTitle, Segmented, ToggleRow } from '@/components/ui';
import { Radius, Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { recordKindLabel, useHealthRecords } from '@/lib/records';
import { createShareLink, randomPin, shareUrl, type ShareHours } from '@/lib/share';

export default function NewShareLinkScreen() {
  const theme = useTheme();
  const t = useT();
  const { ids } = useLocalSearchParams<{ ids?: string }>();
  const { records } = useHealthRecords();
  const [selected, setSelected] = useState<string[]>(() => (ids ? ids.split(',').filter(Boolean) : []));
  const [hours, setHours] = useState<ShareHours>(168);
  const [usePin, setUsePin] = useState(true);
  const [pin, setPin] = useState(randomPin);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ url: string; expires: string; pin: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  async function create() {
    if (selected.length === 0) {
      setError(t('share.pickOne'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await createShareLink(selected, hours, usePin ? pin : null, label);
      setCreated({ url: shareUrl(res.token), expires: res.expires_at, pin: usePin ? pin : null });
    } catch (e) {
      setError(e instanceof Error ? e.message : t('somethingWrong'));
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <Screen tabs={false}>
        <Animated.View entering={FadeInDown} style={{ gap: Spacing.three }}>
          <View style={[styles.done, { backgroundColor: theme.primary }]}>
            <Icon name="link" size={28} color={theme.onPrimary} />
            <ThemedText style={[styles.doneTitle, { color: theme.onPrimary }]}>{t('share.ready')}</ThemedText>
            <ThemedText type="small" style={{ color: theme.onPrimary }}>
              {t('share.until', { when: formatDateTime(created.expires) })}
            </ThemedText>
          </View>
          <Card>
            <ThemedText type="small" themeColor="textSecondary" selectable>
              {created.url}
            </ThemedText>
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button
                title={t('share.send')}
                icon="share-social"
                style={{ flex: 1 }}
                onPress={() => Share.share({ message: t('share.message', { url: created.url }) })}
              />
              <Button
                title={t('order.copy')}
                icon="copy-outline"
                variant="secondary"
                style={{ flex: 1 }}
                onPress={() => Clipboard.setStringAsync(created.url).then(() => setNotice(t('share.copied')))}
              />
            </View>
            {notice ? (
              <ThemedText type="small" themeColor="primary">
                {notice}
              </ThemedText>
            ) : null}
          </Card>
          {created.pin ? (
            <Card tone="hint">
              <ThemedText type="smallBold" themeColor="primaryText">
                {t('share.pinIs')}
              </ThemedText>
              <ThemedText style={[styles.pin, { color: theme.primary }]}>{created.pin.split('').join(' ')}</ThemedText>
              <ThemedText type="small" themeColor="primaryText">
                {t('share.pinHint')}
              </ThemedText>
            </Card>
          ) : null}
        </Animated.View>
      </Screen>
    );
  }

  return (
    <Screen tabs={false}>
      <Card>
        <SectionTitle icon="folder-open" title={t('share.what')} />
        <View style={styles.chips}>
          {records.map((r) => (
            <Chip
              key={r.id}
              label={`${r.title} · ${recordKindLabel(r.kind)}`}
              icon={selected.includes(r.id) ? 'checkmark-circle' : 'ellipse-outline'}
              selected={selected.includes(r.id)}
              onPress={() => toggle(r.id)}
            />
          ))}
        </View>
      </Card>

      <Card>
        <SectionTitle icon="time" title={t('share.howLong')} />
        <Segmented
          options={[
            { value: '24', label: t('share.h24') },
            { value: '168', label: t('share.d7') },
            { value: '720', label: t('share.d30') },
          ]}
          value={String(hours) as '24' | '168' | '720'}
          onChange={(v) => setHours(Number(v) as ShareHours)}
        />
      </Card>

      <Card>
        <ToggleRow
          icon="keypad"
          title={t('share.usePin')}
          body={t('share.usePinBody')}
          value={usePin}
          onChange={(v) => {
            setUsePin(v);
            if (v) setPin(randomPin());
          }}
        />
        {usePin ? (
          <View style={[styles.pinBox, { borderColor: theme.primaryBorder, backgroundColor: theme.primarySoft }]}>
            <ThemedText style={[styles.pin, { color: theme.primary }]}>{pin.split('').join(' ')}</ThemedText>
            <Button title={t('share.newPin')} icon="refresh" variant="ghost" onPress={() => setPin(randomPin())} />
          </View>
        ) : null}
        <Field label={t('share.forWho')} placeholder={t('share.forWhoPh')} value={label} onChangeText={setLabel} maxLength={60} />
      </Card>

      <ErrorText>{error}</ErrorText>
      <MainAction title={t('share.create')} onPress={create} loading={busy} disabled={selected.length === 0} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  done: { borderRadius: Radius.lg, padding: Spacing.four, gap: Spacing.two },
  doneTitle: { fontFamily: Type.display, fontSize: 26, lineHeight: 32 },
  pin: { fontFamily: Type.display, fontSize: 34, lineHeight: 42, letterSpacing: 4 },
  pinBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
