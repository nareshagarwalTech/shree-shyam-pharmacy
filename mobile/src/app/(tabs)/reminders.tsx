import { router } from 'expo-router';
import { Platform, StyleSheet, Switch, View } from 'react-native';
import { useEffect, useState } from 'react';

import { ThemedText } from '@/components/themed-text';
import { Badge, Button, Card, ErrorText, Heading, Screen } from '@/components/ui';
import { Spacing, Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCart } from '@/lib/cart';
import { fetchMedicine } from '@/lib/medicines';
import { ensureNotificationPermission } from '@/lib/notifications';
import { daysLeft, dosesFor, formatTime, needsRefill, useReminders, WEEKDAY_LABELS } from '@/lib/reminders';
import { supabase, type Reminder } from '@/lib/supabase';

export default function RemindersScreen() {
  const theme = useTheme();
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
        kicker="Doses and refills"
        title="Refills"
        right={
          <Button
            title="Add"
            icon="add"
            onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: 'new' } })}
            style={{ minHeight: 44 }}
          />
        }
      />

      {notifOk === false ? (
        <Card tone="warn">
          <ThemedText type="smallBold">Notifications are off</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Turn on notifications for this app in your phone&apos;s Settings so we can remind you.
          </ThemedText>
        </Card>
      ) : null}

      {refills.map((r) => (
        <Card key={`refill-${r.id}`} tone="warn" style={{ flexDirection: 'row', alignItems: 'center', gap: Spacing.three }}>
          <View style={{ flex: 1 }}>
            <ThemedText type="label" themeColor="warning">
              Running low
            </ThemedText>
            <ThemedText type="subtitle">{r.medicine_name}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Runs out in {daysLeft(r, now)} day{daysLeft(r, now) === 1 ? '' : 's'}
            </ThemedText>
          </View>
          <Button title="Reorder" onPress={() => reorder(r)} />
        </Card>
      ))}

      <ErrorText>{error}</ErrorText>

      {reminders.length > 0 ? (
        <Card>
          <ThemedText type="subtitle">Today</ThemedText>
          {doses.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              Nothing scheduled today.
            </ThemedText>
          ) : (
            doses.map((d) => {
              const past = d.time < nowHHMM;
              return (
                <View key={`${d.reminder.id}-${d.time}`} style={styles.dose}>
                  <ThemedText
                    style={{ width: 84, fontFamily: Type.display, fontSize: 17, color: past ? theme.textSecondary : theme.primary }}>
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
        <Card>
          <ThemedText type="smallBold">Never miss a dose</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Add your medicines and we&apos;ll remind you at the right time, and tell you before you run out.
          </ThemedText>
          <Button
            title="Add a reminder"
            variant="secondary"
            onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: 'new' } })}
          />
        </Card>
      ) : null}

      {reminders.map((r) => {
        const left = daysLeft(r, now);
        return (
          <Card key={r.id}>
            <View style={styles.row}>
              <View style={{ flex: 1, gap: 2 }}>
                <ThemedText type="subtitle" style={{ fontSize: 18 }}>
                  {r.medicine_name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {r.times.map(formatTime).join(', ')} ·{' '}
                  {r.weekdays?.length ? r.weekdays.map((d) => WEEKDAY_LABELS[d - 1]).join(' ') : 'Every day'}
                </ThemedText>
                {left != null ? (
                  <Badge label={`About ${left} day${left === 1 ? '' : 's'} left`} tone={left <= r.refill_alert_days ? 'warn' : 'ok'} />
                ) : null}
              </View>
              <Switch
                accessibilityLabel={`Reminders for ${r.medicine_name}`}
                value={r.active}
                onValueChange={(v) => toggle(r, v)}
                trackColor={{ true: theme.primary, false: theme.borderStrong }}
                thumbColor={r.active ? theme.onPrimary : theme.textSecondary}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: Spacing.two }}>
              <Button
                title="Edit"
                variant="secondary"
                onPress={() => router.push({ pathname: '/reminder/[id]', params: { id: r.id } })}
                style={{ flex: 1, minHeight: 40 }}
              />
              <Button title="Reorder" variant="secondary" onPress={() => reorder(r)} style={{ flex: 1, minHeight: 40 }} />
            </View>
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dose: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
});
