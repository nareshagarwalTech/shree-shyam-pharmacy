import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Appear, Button, Card, Chip, EmptyState, ErrorText, Field, Icon, IconButton, MainAction, Screen, SectionTitle } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { MAX_FAMILY, RELATIONS, relationLabel, useFamily } from '@/lib/family';
import { useT } from '@/lib/i18n';
import { supabase, type Relation } from '@/lib/supabase';

export default function FamilyScreen() {
  const theme = useTheme();
  const t = useT();
  const { members, loading, reload } = useFamily();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState<Relation | null>(null);
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = members.length >= MAX_FAMILY;

  async function add() {
    setError(null);
    if (!name.trim()) return setError(t('fam.errName'));
    const by = year.trim() ? Number(year) : null;
    if (by != null && (!Number.isInteger(by) || by < 1900 || by > new Date().getFullYear())) return setError(t('fam.errYear'));
    setBusy(true);
    const { error: err } = await supabase.from('app_family_members').insert({ name: name.trim(), relation, birth_year: by });
    setBusy(false);
    if (err) return setError(err.message);
    setName('');
    setRelation(null);
    setYear('');
    reload();
  }

  async function remove(id: string) {
    const { error: err } = await supabase.from('app_family_members').delete().eq('id', id);
    if (err) setError(err.message);
    setConfirm(null);
    reload();
  }

  return (
    <Screen tabs={false}>
      <ThemedText type="small" themeColor="textSecondary">
        {t('fam.intro', { max: MAX_FAMILY })}
      </ThemedText>

      {!loading && members.length === 0 ? <EmptyState icon="people" title={t('fam.none')} /> : null}

      {members.map((m, i) => (
        <Appear key={m.id} index={i}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
            <View style={[styles.avatar, { backgroundColor: theme.inverse }]}>
              <ThemedText style={[styles.initial, { color: theme.onInverse }]}>{m.name.slice(0, 1).toUpperCase()}</ThemedText>
            </View>
            <View style={{ flex: 1 }}>
              <ThemedText type="smallBold" style={{ fontSize: 16 }}>
                {m.name}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {[relationLabel(m.relation), m.birth_year ? t('fam.born', { year: m.birth_year }) : null].filter(Boolean).join(' · ')}
              </ThemedText>
            </View>
            {confirm === m.id ? (
              <View style={{ flexDirection: 'row', gap: Spacing.one }}>
                <Button title={t('delete')} variant="danger" onPress={() => remove(m.id)} style={{ minHeight: 36, paddingHorizontal: 10 }} />
                <Button title={t('keep')} variant="ghost" onPress={() => setConfirm(null)} style={{ minHeight: 36, paddingHorizontal: 8 }} />
              </View>
            ) : (
              <IconButton icon="trash-outline" label={t('delete')} onPress={() => setConfirm(m.id)} />
            )}
          </Card>
        </Appear>
      ))}

      {full ? (
        <Card tone="hint" style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Icon name="information-circle" size={18} color={theme.primary} />
          <ThemedText type="small" themeColor="primaryText" style={{ flex: 1 }}>
            {t('fam.full', { max: MAX_FAMILY })}
          </ThemedText>
        </Card>
      ) : (
        <Card>
          <SectionTitle icon="person-add" title={t('fam.add')} />
          <Field label={t('fam.name')} value={name} onChangeText={setName} maxLength={60} />
          <ThemedText type="small" themeColor="textSecondary">
            {t('fam.relation')}
          </ThemedText>
          <View style={styles.chips}>
            {RELATIONS.map((r) => (
              <Chip key={r} label={relationLabel(r)} selected={relation === r} onPress={() => setRelation(relation === r ? null : r)} />
            ))}
          </View>
          <Field label={t('fam.year')} placeholder={t('optional')} keyboardType="number-pad" maxLength={4} value={year} onChangeText={setYear} />
          <ErrorText>{error}</ErrorText>
          <MainAction title={t('fam.save')} onPress={add} loading={busy} />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: Type.display, fontSize: 20, lineHeight: 26 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
