import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useEffect, useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, ErrorText, Heading, Icon, Screen, SectionTitle, type IconName } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { fetchMedicine } from '@/lib/medicines';
import { ensureNotificationPermission } from '@/lib/notifications';
import { daysLeft, dosesFor, formatTime, localIsoDate, needsRefill, useReminders, weekdayLabel } from '@/lib/reminders';
import { adherence, doseKey, doseMoment, logDose, useDoseLogs, type Adherence, type DoseStatus } from '@/lib/doses';
import { useFamily, whoLabel } from '@/lib/family';
import { formatDate } from '@/lib/records';
import { supabase, type Reminder } from '@/lib/supabase';
import { useT } from '@/lib/i18n';

function timeIcon(hhmm: string): IconName {
  const h = Number(hhmm.slice(0, 2));
  if (h < 12) return 'sunny';
  if (h < 17) return 'partly-sunny';
  if (h < 20) return 'cloudy-night';
  return 'moon';
}

export default function RemindersScreen() {
  const theme = useTheme();
  const t = useT();
  const { reminders, loading, error, reload } = useReminders();
  const { add } = useCart();
  const { logs, setLogs } = useDoseLogs(7);
  const { members } = useFamily();
  const [logError, setLogError] = useState<string | null>(null);

  async function mark(r: Reminder, time: string, status: DoseStatus) {
    const at = doseMoment(new Date(), time);
    const key = doseKey(r.id, at);
    setLogError(null);
    setLogs((prev) => new Map(prev).set(key, status));
    try {
      await logDose(r.id, at, status);
      reload();
    } catch (e) {
      setLogs((prev) => {
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
      setLogError(e instanceof Error ? e.message : t('somethingWrong'));
    }
  }
  const [notifOk, setNotifOk] = useState<boolean | null>(null);
  const now = new Date();
  const doses = dosesFor(reminders, now);
  const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const refills = reminders.filter((r) => needsRefill(r, now));

  useEffect(() => {
    if (Platform.OS === 'web') return;
    ensureNotificationPermission().then(setNotifOk);
  }, []);

  async function toggle(r: Reminder, active: boolean) {
    await supabase.from('app_reminders').update({ active }).eq('id', r.id);
    reload();
  }

  async function reorder(r: Reminder) {
    const med = r.medicine_id ? await fetchMedicine(r.medicine_id) : null;
    add(med, r.medicine_name);
    router.navigate('/');
  }

  return (
    <Screen onRefresh={reload} refreshing={loading && reminders.length > 0}>
      <Heading
        kicker={t('ref.kicker')}
        title={t('tab.refills')}
        right={
          <Button
            title={t('add')}
            icon="add"
            onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: 'new' } })}
            style={{ minHeight: 44 }}
          />
        }
      />

      {notifOk === false ? (
        <Card tone="warn">
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Icon name="notifications-off" size={18} color={theme.warning} />
            <ThemedText type="smallBold">{t('ref.notifOff')}</ThemedText>
          </View>
          <ThemedText type="small" themeColor="textSecondary">
            {t('ref.notifOffHint')}
          </ThemedText>
        </Card>
      ) : null}

      {refills.map((r, i) => (
        <Appear key={`refill-${r.id}`} index={i}>
        <Card tone="warn" style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <View style={[styles.warnIcon, { backgroundColor: theme.warning }]}>
            <Icon name="alert" size={20} color={theme.onPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <ThemedText type="label" themeColor="warning">
              {t('home.runningLow')}
            </ThemedText>
            <ThemedText type="subtitle">{r.medicine_name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {t('ref.runsOut', { days: t('days', { count: daysLeft(r, now) ?? 0 }) })}
            </ThemedText>
          </View>
          <Button title={t('reorder')} icon="cart" onPress={() => reorder(r)} />
        </Card>
        </Appear>
      ))}

      <ErrorText>{error}</ErrorText>
      <ErrorText>{logError}</ErrorText>

      {reminders.length > 0 ? (
        <Card>
          <SectionTitle icon="today" title={t('ref.today')} />
          {doses.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              {t('ref.nothingToday')}
            </ThemedText>
          ) : (
            doses.map((d) => {
              const past = d.time < nowHHMM;
              const status = logs.get(doseKey(d.reminder.id, doseMoment(now, d.time)));
              // Allow logging from an hour before the dose.
              const dueSoon = doseMoment(now, d.time).getTime() - now.getTime() <= 60 * 60 * 1000;
              return (
                <View key={`${d.reminder.id}-${d.time}`} style={styles.dose}>
                  <View style={[styles.doseIcon, { backgroundColor: past ? theme.backgroundSelected : theme.primarySoft }]}>
                    <Icon name={timeIcon(d.time)} size={16} color={past ? theme.textSecondary : theme.primary} />
                  </View>
                  <ThemedText
                    style={{ width: 80, fontFamily: Type.display, fontSize: 17, color: past ? theme.textSecondary : theme.primary }}>
                    {formatTime(d.time)}
                  </ThemedText>
                  <View style={{ flex: 1 }}>
                    <ThemedText numberOfLines={1} style={{ color: past && !status ? theme.textSecondary : theme.text }}>{d.reminder.medicine_name}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                      {[members.length > 0 ? whoLabel(d.reminder.member_id, members) : null, d.reminder.dose].filter(Boolean).join(' · ')}
                    </ThemedText>
                    {!status && dueSoon ? (
                      <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                        <Button title={t('dose.taken')} icon="checkmark" onPress={() => mark(d.reminder, d.time, 'taken')} style={styles.doseBtn} />
                        <Button title={t('dose.skip')} variant="ghost" onPress={() => mark(d.reminder, d.time, 'skipped')} style={styles.doseBtn} />
                      </View>
                    ) : null}
                  </View>
                  {status ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('dose.undo')}
                      onPress={() => mark(d.reminder, d.time, status === 'taken' ? 'skipped' : 'taken')}>
                      <Badge label={status === 'taken' ? t('dose.tookIt') : t('dose.skipped')} tone={status === 'taken' ? 'ok' : 'muted'} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })
          )}
        </Card>
      ) : null}

      {!loading && reminders.length === 0 ? (
        <EmptyState
          icon="alarm"
          title={t('ref.neverMiss')}
          body={t('ref.neverMissHint')}
          action={
            <Button
              title={t('ref.addReminder')}
              icon="add"
              onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: 'new' } })}
            />
          }
        />
      ) : null}

      {reminders.map((r, i) => {
        const left = daysLeft(r, now);
        const adh = adherence(r, logs, 7, now);
        const ended = !!r.end_date && r.end_date < localIsoDate(now);
        return (
          <Appear key={r.id} index={i}>
          <Card>
            <View style={styles.row}>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText type="subtitle" style={{ fontSize: 18 }}>
                  {r.medicine_name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {r.times.map(formatTime).join(', ')} ·{' '}
                  {r.weekdays?.length ? r.weekdays.map(weekdayLabel).join(' ') : t('ref.everyDay')}
                </ThemedText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two }}>
                  {members.length > 0 ? <Badge label={whoLabel(r.member_id, members)} tone="ok" /> : null}
                  {left != null ? (
                    <Badge label={t('ref.aboutLeft', { days: t('days', { count: left }) })} tone={left <= r.refill_alert_days ? 'warn' : 'ok'} />
                  ) : null}
                  {r.end_date ? (
                    <Badge label={ended ? t('rem.courseDone') : t('rem.courseTill', { date: formatDate(r.end_date) })} tone="muted" />
                  ) : null}
                </View>
              </View>
              <Switch
                accessibilityLabel={t('ref.remindersFor', { name: r.medicine_name })}
                value={r.active}
                onValueChange={(v) => toggle(r, v)}
                trackColor={{ true: theme.primary, false: theme.borderStrong }}
                thumbColor={r.active ? theme.onPrimary : theme.textSecondary}
              />
            </View>
            {adh.expected > 0 ? <AdherenceStrip adh={adh} /> : null}
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button
                title={t('edit')}
                icon="create-outline"
                variant="secondary"
                onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: r.id } })}
                style={{ flex: 1, minHeight: 40 }}
              />
              <Button
                title={t('reorder')}
                icon="cart-outline"
                variant="secondary"
                onPress={() => reorder(r)}
                style={{ flex: 1, minHeight: 40 }}
              />
            </View>
          </Card>
          </Appear>
        );
      })}
    </Screen>
  );
}

function AdherenceStrip({ adh }: { adh: Adherence }) {
  const theme = useTheme();
  const t = useT();
  const color = {
    taken: theme.primary,
    partial: theme.primaryBorder,
    skipped: theme.borderStrong,
    missed: theme.warning,
    none: 'transparent',
    later: theme.backgroundSelected,
  } as const;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {adh.daily.map((d, i) => (
          <View
            key={i}
            style={[styles.adhDot, { backgroundColor: color[d], borderColor: d === 'none' ? theme.border : color[d] }]}
          />
        ))}
      </View>
      <ThemedText type="small" themeColor="textSecondary">
        {t('dose.week', { taken: adh.taken, expected: adh.expected })}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  doseBtn: { minHeight: 34, paddingHorizontal: 10 },
  adhDot: { flex: 1, height: 8, borderRadius: 4, borderWidth: 1 },
  dose: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 2, paddingVertical: 6 },
  doseIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  warnIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
