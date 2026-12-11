import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, ErrorText, Field, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useMedicineSearch } from '@/lib/medicines';
import { ensureNotificationPermission } from '@/lib/notifications';
import { formatTime, WEEKDAY_LABELS } from '@/lib/reminders';
import { supabase, type Medicine, type Reminder } from '@/lib/supabase';

const PRESETS = [
  { label: 'Morning', time: '08:00' },
  { label: 'Afternoon', time: '14:00' },
  { label: 'Evening', time: '19:00' },
  { label: 'Night', time: '21:30' },
];

function validTime(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export default function ReminderEditScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const theme = useTheme();
  const [loading, setLoading] = useState(!isNew);
  const [name, setName] = useState('');
  const [medicineId, setMedicineId] = useState<string | null>(null);
  const [dose, setDose] = useState('');
  const [times, setTimes] = useState<string[]>(['08:00']);
  const [customTime, setCustomTime] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [unitsLeft, setUnitsLeft] = useState('');
  const [perDose, setPerDose] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuggest, setShowSuggest] = useState(false);
  const { results } = useMedicineSearch(showSuggest ? name : '');

  useEffect(() => {
    if (isNew) return;
    supabase
      .from('app_reminders')
      .select('*')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        const r = data as Reminder | null;
        if (r) {
          setName(r.medicine_name);
          setMedicineId(r.medicine_id);
          setDose(r.dose ?? '');
          setTimes(r.times);
          setWeekdays(r.weekdays ?? []);
          setUnitsLeft(r.units_left != null ? String(r.units_left) : '');
          setPerDose(String(r.units_per_dose));
        }
        setLoading(false);
      });
  }, [id, isNew]);

  function toggleTime(t: string) {
    setTimes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t].sort()));
  }

  function pickMedicine(m: Medicine) {
    setName(m.brand_name);
    setMedicineId(m.id);
    setShowSuggest(false);
  }

  async function save() {
    setError(null);
    if (!name.trim()) return setError('Enter the medicine name.');
    if (times.length === 0) return setError('Pick at least one time.');
    const left = unitsLeft.trim() ? Number(unitsLeft) : null;
    const per = Number(perDose);
    if (left != null && (!Number.isFinite(left) || left < 0)) return setError('Tablets left must be a number.');
    if (!Number.isFinite(per) || per <= 0) return setError('Tablets per dose must be more than 0.');
    setBusy(true);
    const row = {
      medicine_name: name.trim(),
      medicine_id: medicineId,
      dose: dose.trim() || null,
      times,
      weekdays: weekdays.length && weekdays.length < 7 ? weekdays : null,
      units_left: left,
      units_per_dose: per,
      active: true,
    };
    const { error: err } = isNew
      ? await supabase.from('app_reminders').insert(row)
      : await supabase.from('app_reminders').update(row).eq('id', id);
    setBusy(false);
    if (err) return setError(err.message);
    await ensureNotificationPermission();
    router.back();
  }

  async function remove() {
    setBusy(true);
    await supabase.from('app_reminders').delete().eq('id', id);
    setBusy(false);
    router.back();
  }

  if (loading) {
    return (
      <Screen tabs={false}>
        <ActivityIndicator />
      </Screen>
    );
  }

  return (
    <Screen tabs={false}>
      <Card>
        <Field
          label="Medicine"
          placeholder="Start typing, e.g. Thyronorm"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setMedicineId(null);
            setShowSuggest(true);
          }}
        />
        {showSuggest && results.length > 0 ? (
          <View style={[styles.suggest, { borderColor: theme.border }]}>
            {results.slice(0, 5).map((m) => (
              <Pressable key={m.id} accessibilityRole="button" onPress={() => pickMedicine(m)} style={styles.suggestRow}>
                <ThemedText type="smallBold">{m.brand_name}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {m.composition}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        ) : null}
        <Field label="How to take it" placeholder="e.g. 1 tablet before breakfast" value={dose} onChangeText={setDose} />
      </Card>

      <Card>
        <ThemedText type="smallBold">When</ThemedText>
        <View style={styles.chips}>
          {PRESETS.map((p) => (
            <Chip key={p.time} label={`${p.label} ${formatTime(p.time)}`} selected={times.includes(p.time)} onPress={() => toggleTime(p.time)} />
          ))}
          {times
            .filter((t) => !PRESETS.some((p) => p.time === t))
            .map((t) => (
              <Chip key={t} label={`${formatTime(t)} ×`} selected onPress={() => toggleTime(t)} />
            ))}
        </View>
        <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Other time" placeholder="HH:MM, e.g. 16:30" value={customTime} onChangeText={setCustomTime} keyboardType="numbers-and-punctuation" />
          </View>
          <Button
            title="Add"
            variant="secondary"
            onPress={() => {
              const t = validTime(customTime);
              if (!t) return setError('Enter the time as HH:MM, 24-hour.');
              if (times.length >= 6) return setError('Up to 6 times a day.');
              setError(null);
              if (!times.includes(t)) setTimes([...times, t].sort());
              setCustomTime('');
            }}
            style={{ minHeight: 48 }}
          />
        </View>
        <ThemedText type="smallBold">Days</ThemedText>
        <View style={styles.chips}>
          <Chip label="Every day" selected={weekdays.length === 0} onPress={() => setWeekdays([])} />
          {WEEKDAY_LABELS.map((d, i) => (
            <Chip
              key={d}
              label={d}
              selected={weekdays.includes(i + 1)}
              onPress={() =>
                setWeekdays((prev) => (prev.includes(i + 1) ? prev.filter((x) => x !== i + 1) : [...prev, i + 1].sort()))
              }
            />
          ))}
        </View>
      </Card>

      <Card>
        <ThemedText type="smallBold">Refill alert</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Tell us how many you have and we&apos;ll remind you 3 days before you run out.
        </ThemedText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Field label="Tablets left" placeholder="e.g. 30" keyboardType="number-pad" value={unitsLeft} onChangeText={setUnitsLeft} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Per dose" keyboardType="decimal-pad" value={perDose} onChangeText={setPerDose} />
          </View>
        </View>
      </Card>

      <ErrorText>{error}</ErrorText>
      <Button title={isNew ? 'Save reminder' : 'Save changes'} onPress={save} loading={busy} />
      {!isNew ? <Button title="Delete reminder" variant="danger" onPress={remove} disabled={busy} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  suggest: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  suggestRow: { paddingHorizontal: Spacing.three, paddingVertical: 10, gap: 2 },
});
