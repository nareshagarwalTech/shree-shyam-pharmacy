import { router } from 'expo-router';
import { Platform, StyleSheet, Switch, View } from 'react-native';
import { useEffect, useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Appear, Badge, Button, Card, EmptyState, ErrorText, Heading, Icon, Screen, SectionTitle, type IconName } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { fetchMedicine } from '@/lib/medicines';
import { ensureNotificationPermission } from '@/lib/notifications';
import { daysLeft, dosesFor, formatTime, needsRefill, useReminders, weekdayLabel } from '@/lib/reminders';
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
                    <ThemedText style={{ color: past ? theme.textSecondary : theme.text }}>{d.reminder.medicine_name}</ThemedText>
                    {d.reminder.dose ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {d.reminder.dose}
                      </ThemedText>
                    ) : null}
                  </View>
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
                {left != null ? (
                  <Badge label={t('ref.aboutLeft', { days: t('days', { count: left }) })} tone={left <= r.refill_alert_days ? 'warn' : 'ok'} />
                ) : null}
              </View>
              <Switch
                accessibilityLabel={t('ref.remindersFor', { name: r.medicine_name })}
                value={r.active}
                onValueChange={(v) => toggle(r, v)}
                trackColor={{ true: theme.primary, false: theme.borderStrong }}
                thumbColor={r.active ? theme.onPrimary : theme.textSecondary}
              />
            </View>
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

const styles = StyleSheet.create({
  dose: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 2, paddingVertical: 6 },
  doseIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  warnIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
