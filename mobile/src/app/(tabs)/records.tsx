import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, Chip, EmptyState, ErrorText, Heading, Icon, IconButton, PressScale, Screen, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, recordKindLabel, useHealthRecords } from '@/lib/records';
import { type TKey } from '@/lib/i18n';
import type { RecordKind } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

const FILTERS: { value: RecordKind | 'all'; label: TKey; icon: IconName }[] = [
  { value: 'all', label: 'locker.all', icon: 'apps-outline' },
  { value: 'prescription', label: 'locker.prescriptions', icon: 'document-text-outline' },
  { value: 'lab_report', label: 'locker.labReports', icon: 'flask-outline' },
  { value: 'other', label: 'kind.other', icon: 'folder-outline' },
];

export default function RecordsScreen() {
  const theme = useTheme();
  const t = useT();
  const [filter, setFilter] = useState<RecordKind | 'all'>('all');
  const { records, loading, error, reload } = useHealthRecords(filter === 'all' ? undefined : filter);

  return (
    <Screen onRefresh={reload} refreshing={loading && records.length > 0}>
      <Heading
        kicker={t('locker.kicker')}
        title={t('tab.locker')}
        right={
          <View style={{ flexDirection: 'row', gap: Spacing.two }}>
            <IconButton icon="link" label={t('hdr.shareLinks')} onPress={() => router.push('/share')} />
            <Button title={t('add')} icon="add" onPress={() => router.push('/record/new')} style={{ minHeight: 44 }} />
          </View>
        }
      />
      <ThemedText type="small" themeColor="textSecondary">
        {t('locker.intro')}
      </ThemedText>

      <View style={styles.chips}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={t(f.label)} icon={f.icon} selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </View>

      <ErrorText>{error}</ErrorText>

      {!loading && records.length === 0 ? (
        <EmptyState
          icon="folder-open"
          title={t('locker.empty')}
          body={t('locker.emptyHint')}
          action={<Button title={t('locker.addFirst')} icon="add" onPress={() => router.push('/record/new')} />}
        />
      ) : null}

      {records.map((r, i) => (
        <Appear key={r.id} index={i}>
        <PressScale
          scaleTo={0.98}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/record/[id]', params: { id: r.id } })}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={[styles.icon, { backgroundColor: r.kind === 'prescription' ? theme.primary : theme.inverse }]}>
              <Icon
                name={r.kind === 'prescription' ? 'document-text' : r.kind === 'lab_report' ? 'flask' : 'folder'}
                size={22}
                color={theme.onPrimary}
              />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <ThemedText type="smallBold" style={{ fontSize: 16 }} numberOfLines={1}>
                {r.title}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                {[r.provider, formatDate(r.record_date)].filter(Boolean).join(' · ')}
              </ThemedText>
              <View style={{ flexDirection: 'row', gap: Spacing.two }}>
                <Badge label={recordKindLabel(r.kind)} tone="muted" />
                <Badge label={t('files', { count: r.file_paths.length })} tone="muted" />
              </View>
            </View>
          </Card>
        </PressScale>
        </Appear>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
