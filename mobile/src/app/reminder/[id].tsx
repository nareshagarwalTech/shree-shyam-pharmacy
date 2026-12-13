import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Card, Chip, ErrorText, Field, MainAction, Screen, SectionTitle, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useMedicineSearch } from '@/lib/medicines';
import { ensureNotificationPermission } from '@/lib/notifications';
import { formatTime, localIsoDate, weekdayLabel } from '@/lib/reminders';
import { formatDate } from '@/lib/records';
import { useFamily } from '@/lib/family';
import { MemberPicker } from '@/components/member-picker';
import { type TKey } from '@/lib/i18n';
import { supabase, type Medicine, type Reminder } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

const PRESETS: { label: TKey; time: string; icon: IconName }[] = [
  { label: 'rem.morning', time: '08:00', icon: 'sunny-outline' },
  { label: 'rem.afternoon', time: '14:00', icon: 'partly-sunny-outline' },
  { label: 'rem.evening', time: '19:00', icon: 'cloudy-night-outline' },
  { label: 'rem.night', time: '21:30', icon: 'moon-outline' },
];

const COURSES: (number | null)[] = [null, 3, 5, 7, 10, 14, 30];

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return localIsoDate(d);
}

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
  const t = useT();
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
  const [startDate, setStartDate] = useState(() => localIsoDate(new Date()));
  // Course length in days from the start date; null = ongoing.
  const [courseDays, setCourseDays] = useState<number | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const { members } = useFamily();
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
          setStartDate(r.start_date);
          setMemberId(r.member_id);
          setCourseDays(
            r.end_date
              ? Math.round((new Date(`${r.end_date}T00:00:00`).getTime() - new Date(`${r.start_date}T00:00:00`).getTime()) / 86_400_000) + 1
              : null,
          );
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
    if (!name.trim()) return setError(t('rem.errName'));
    if (times.length === 0) return setError(t('rem.errTime'));
    const left = unitsLeft.trim() ? Number(unitsLeft) : null;
    const per = Number(perDose);
    if (left != null && (!Number.isFinite(left) || left < 0)) return setError(t('rem.errLeft'));
    if (!Number.isFinite(per) || per <= 0) return setError(t('rem.errPer'));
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
      member_id: memberId,
      start_date: startDate,
      end_date: courseDays ? addDays(startDate, courseDays - 1) : null,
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
          label={t('rem.medicine')}
          placeholder={t('rem.medicinePh')}
          value={name}
          onChangeText={(text) => {
            setName(text);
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
        <Field label={t('rem.how')} placeholder={t('rem.howPh')} value={dose} onChangeText={setDose} />
        {members.length > 0 ? (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {t('fam.forWhom')}
            </ThemedText>
            <MemberPicker members={members} value={memberId} onChange={(v) => setMemberId(v === 'all' ? null : v)} />
          </>
        ) : null}
      </Card>

      <Card>
        <SectionTitle icon="time" title={t('rem.when')} />
        <View style={styles.chips}>
          {PRESETS.map((p) => (
            <Chip key={p.time} icon={p.icon} label={`${t(p.label)} ${formatTime(p.time)}`} selected={times.includes(p.time)} onPress={() => toggleTime(p.time)} />
          ))}
          {times
              .filter((x) => !PRESETS.some((p) => p.time === x))
            .map((x) => (
              <Chip key={x} label={`${formatTime(x)} ×`} selected onPress={() => toggleTime(x)} />
            ))}
        </View>
        <View style={{ flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label={t('rem.otherTime')} placeholder={t('rem.otherTimePh')} value={customTime} onChangeText={setCustomTime} keyboardType="numbers-and-punctuation" />
          </View>
          <Button
            title={t('add')}
            icon="add"
            variant="secondary"
            onPress={() => {
              const parsed = validTime(customTime);
              if (!parsed) return setError(t('rem.errFormat'));
              if (times.length >= 6) return setError(t('rem.errMax'));
              setError(null);
              if (!times.includes(parsed)) setTimes([...times, parsed].sort());
              setCustomTime('');
            }}
            style={{ minHeight: 48 }}
          />
        </View>
        <SectionTitle icon="calendar" title={t('rem.days')} />
        <View style={styles.chips}>
          <Chip label={t('ref.everyDay')} selected={weekdays.length === 0} onPress={() => setWeekdays([])} />
          {[1, 2, 3, 4, 5, 6, 7].map((d, i) => (
            <Chip
              key={d}
              label={weekdayLabel(d)}
              selected={weekdays.includes(i + 1)}
              onPress={() =>
                setWeekdays((prev) => (prev.includes(i + 1) ? prev.filter((x) => x !== i + 1) : [...prev, i + 1].sort()))
              }
            />
          ))}
        </View>
      </Card>

      <Card>
        <SectionTitle icon="hourglass" title={t('rem.course')} />
        <View style={styles.chips}>
          {COURSES.map((d) => (
            <Chip
              key={String(d)}
              label={d == null ? t('rem.ongoing') : t('days', { count: d })}
              selected={courseDays === d}
              onPress={() => setCourseDays(d)}
            />
          ))}
          {courseDays != null && !COURSES.includes(courseDays) ? <Chip label={t('days', { count: courseDays })} selected /> : null}
        </View>
        {courseDays ? (
          <ThemedText type="small" themeColor="textSecondary">
            {t('rem.courseEnds', { date: formatDate(addDays(startDate, courseDays - 1)) })}
          </ThemedText>
        ) : null}
      </Card>

      <Card>
        <SectionTitle icon="notifications" title={t('rem.refillAlert')} />
        <ThemedText type="small" themeColor="textSecondary">
          {t('rem.refillHint')}
        </ThemedText>
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Field label={t('rem.left')} placeholder={t('rem.leftPh')} keyboardType="number-pad" value={unitsLeft} onChangeText={setUnitsLeft} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={t('rem.perDose')} keyboardType="decimal-pad" value={perDose} onChangeText={setPerDose} />
          </View>
        </View>
      </Card>

      <ErrorText>{error}</ErrorText>
      <MainAction title={t(isNew ? 'rem.save' : 'rem.saveChanges')} onPress={save} loading={busy} />
      {!isNew ? <Button title={t('rem.delete')} icon="trash-outline" variant="danger" onPress={remove} disabled={busy} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  suggest: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  suggestRow: { paddingHorizontal: Spacing.three, paddingVertical: 10, gap: 2 },
});
