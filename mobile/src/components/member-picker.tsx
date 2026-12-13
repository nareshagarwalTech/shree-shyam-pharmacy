import { ScrollView } from 'react-native';

import { Chip } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useT } from '@/lib/i18n';
import type { FamilyMember } from '@/lib/supabase';

/**
 * "Me / Amma / Ravi…" chips. With `all`, an extra "Everyone" chip whose
 * value is 'all'. Renders nothing when there are no family members.
 */
export function MemberPicker<T extends string | null>({
  members,
  value,
  onChange,
  all,
}: {
  members: FamilyMember[];
  value: T | 'all';
  onChange: (v: string | null | 'all') => void;
  all?: boolean;
}) {
  const t = useT();
  if (members.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.two }}>
      {all ? <Chip label={t('fam.everyone')} icon="people-outline" selected={value === 'all'} onPress={() => onChange('all')} /> : null}
      <Chip label={t('fam.me')} icon="person-outline" selected={value === null} onPress={() => onChange(null)} />
      {members.map((m) => (
        <Chip key={m.id} label={m.name.split(' ')[0]} selected={value === m.id} onPress={() => onChange(m.id)} />
      ))}
    </ScrollView>
  );
}
