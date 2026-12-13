import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { translate, type TKey } from '@/lib/i18n';
import { supabase, type FamilyMember, type Relation } from '@/lib/supabase';

/** Family members (migration 033), up to 6 per account. */

export const MAX_FAMILY = 6;
export const RELATIONS: Relation[] = [
  'spouse', 'father', 'mother', 'son', 'daughter', 'brother', 'sister', 'grandparent', 'grandchild', 'other',
];

export function relationLabel(r: Relation | null): string {
  return r ? translate(`rel.${r}` as TKey) : '';
}

export function useFamily() {
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.from('app_family_members').select('*').order('created_at');
    setMembers((data as FamilyMember[] | null) ?? []);
    setLoading(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { members, loading, reload: load };
}

/** "Me" for null, otherwise the member's first name. */
export function whoLabel(memberId: string | null, members: FamilyMember[]): string {
  if (!memberId) return translate('fam.me');
  return members.find((m) => m.id === memberId)?.name.split(' ')[0] ?? translate('fam.me');
}
