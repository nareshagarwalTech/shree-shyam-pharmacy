import { File, Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

import { BRAND } from '@/config/brand';
import { signedPrescriptionUrls } from '@/lib/prescriptions';
import { supabase, type ShareLink } from '@/lib/supabase';

/** Secure share links for locker records (migration 032). */

export const SHARE_HOURS = [24, 168, 720] as const;
export type ShareHours = (typeof SHARE_HOURS)[number];

export function shareUrl(token: string): string {
  return `${BRAND.websiteUrl}/s/${token}`;
}

export type LinkState = 'active' | 'expired' | 'revoked';

export function linkState(l: Pick<ShareLink, 'expires_at' | 'revoked_at'>, now = Date.now()): LinkState {
  if (l.revoked_at) return 'revoked';
  return new Date(l.expires_at).getTime() <= now ? 'expired' : 'active';
}

/** A random 4-digit PIN the customer tells the recipient separately. */
export function randomPin(): string {
  return String(Math.floor(Math.random() * 10000)).padStart(4, '0');
}

export function useShareLinks() {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase.rpc('app_my_share_links');
    setLinks((data as ShareLink[] | null) ?? []);
    setLoading(false);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  return { links, loading, reload: load };
}

export async function createShareLink(recordIds: string[], hours: ShareHours, pin: string | null, label: string) {
  const { data, error } = await supabase.rpc('app_create_share_link', {
    p_record_ids: recordIds,
    p_hours: hours,
    p_pin: pin,
    p_label: label.trim() || null,
  });
  if (error) throw new Error(error.message);
  return data as { id: string; token: string; expires_at: string };
}

export async function revokeShareLink(id: string) {
  const { error } = await supabase.rpc('app_revoke_share_link', { p_id: id });
  if (error) throw new Error(error.message);
}

/** The phone's share sheet can send files (WhatsApp, email…). Not on web. */
export const canShareFiles = Platform.OS === 'ios' || Platform.OS === 'android';

/** Downloads one locker file to the cache and opens the share sheet with it. */
export async function shareRecordFile(path: string, title: string): Promise<void> {
  const [url] = await signedPrescriptionUrls([path]);
  if (!url) throw new Error('Could not load the file');
  const ext = path.split('.').pop()?.toLowerCase() ?? 'jpg';
  const safe = title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'record';
  const target = new File(Paths.cache, `${safe}-${Date.now()}.${ext}`);
  const file = await File.downloadFileAsync(url, target);
  await Sharing.shareAsync(file.uri, {
    mimeType: ext === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    dialogTitle: title,
  });
}
