import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, Chip, ErrorText, Heading, Icon, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDate, RECORD_KIND_LABEL, useHealthRecords } from '@/lib/records';
import type { RecordKind } from '@/lib/supabase';

const FILTERS: { value: RecordKind | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'prescription', label: 'Prescriptions' },
  { value: 'lab_report', label: 'Lab reports' },
  { value: 'other', label: 'Other' },
];

export default function RecordsScreen() {
  const theme = useTheme();
  const [filter, setFilter] = useState<RecordKind | 'all'>('all');
  const { records, loading, error, reload } = useHealthRecords(filter === 'all' ? undefined : filter);

  return (
    <Screen onRefresh={reload} refreshing={loading && records.length > 0}>
      <Heading
        kicker="Private to you"
        title="Locker"
        right={<Button title="Add" icon="add" onPress={() => router.push('/record/new')} style={{ minHeight: 44 }} />}
      />
      <ThemedText type="small" themeColor="textSecondary">
        Prescriptions and lab reports in one place. Reuse a saved prescription for every refill.
      </ThemedText>

      <View style={styles.chips}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </View>

      <ErrorText>{error}</ErrorText>

      {!loading && records.length === 0 ? (
        <Card>
          <ThemedText type="smallBold">Nothing saved yet</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Save a prescription once and reuse it for every refill. Keep lab reports here to show your doctor.
          </ThemedText>
          <Button title="Add your first record" variant="secondary" onPress={() => router.push('/record/new')} />
        </Card>
      ) : null}

      {records.map((r) => (
        <Pressable
          key={r.id}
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
                <Badge label={RECORD_KIND_LABEL[r.kind]} tone="muted" />
                <Badge label={`${r.file_paths.length} file${r.file_paths.length === 1 ? '' : 's'}`} tone="muted" />
              </View>
            </View>
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
});
