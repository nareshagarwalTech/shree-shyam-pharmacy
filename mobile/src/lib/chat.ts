import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { translate } from '@/lib/i18n';
import { signedPrescriptionUrls, uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { supabase, type ChatMessage } from '@/lib/supabase';

const POLL_MS = 8000;

/**
 * The customer's conversation with the pharmacy (migration 038). Refreshes
 * every few seconds while the screen is open, and marks the pharmacy's
 * replies as read.
 */
export function useChat(active: boolean) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const known = useRef<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('app_messages')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(300);
    setLoading(false);
    if (error || !data) return;
    const rows = data as ChatMessage[];
    setMessages(rows);
    const missing = rows.flatMap((m) => m.photo_paths).filter((p) => !known.current[p]);
    if (missing.length > 0) {
      const urls = await signedPrescriptionUrls(missing);
      missing.forEach((p, i) => urls[i] && (known.current[p] = urls[i]));
      setPhotoUrls({ ...known.current });
    }
    if (rows.some((m) => m.sender === 'staff' && !m.read_at)) await supabase.rpc('app_mark_messages_read');
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      load();
      const id = setInterval(() => {
        if (AppState.currentState === 'active') load();
      }, POLL_MS);
      return () => clearInterval(id);
    }, [active, load]),
  );

  return { messages, setMessages, photoUrls, loading, reload: load };
}

/** Sends text and/or photos. Throws a translated message on failure. */
export async function sendChatMessage(userId: string, body: string, photos: PickedImage[], orderId?: string | null) {
  let paths: string[] = [];
  if (photos.length > 0) {
    try {
      paths = await uploadPrescriptions(userId, photos, 'chat');
    } catch {
      throw new Error(translate('chat.errPhoto'));
    }
  }
  const { data, error } = await supabase
    .rpc('app_send_message', { p_body: body, p_photo_paths: paths, p_order_id: orderId ?? null })
    .single();
  if (error) {
    const code = /chat:([a-z_]+)/.exec(error.message)?.[1];
    throw new Error(code === 'slow_down' ? translate('chat.errSlow') : translate('chat.errSend'));
  }
  return data as ChatMessage;
}

/** Number of pharmacy replies the customer hasn't opened yet, for a badge. */
export function useUnreadReplies() {
  const [unread, setUnread] = useState(0);
  const load = useCallback(async () => {
    const { count } = await supabase
      .from('app_messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender', 'staff')
      .is('read_at', null);
    setUnread(count ?? 0);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, [load]);
  return unread;
}
