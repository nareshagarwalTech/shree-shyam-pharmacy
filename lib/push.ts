// Server-only: sends customer-app push notifications through Expo's push
// service (which forwards to Firebase for Android and Apple for iOS).
// Needs no key of our own unless "enhanced push security" is turned on in
// the Expo project, in which case set EXPO_ACCESS_TOKEN.

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AppOffer, AppOrderStatus } from '@/lib/supabase';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH = 100; // Expo's limit per request

type Lang = 'en' | 'hi' | 'te';

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  channelId?: string;
}

interface Ticket {
  status: 'ok' | 'error';
  details?: { error?: string };
}

/** Sends messages; removes tokens Expo says are no longer registered. Returns how many were accepted. */
export async function sendPush(db: SupabaseClient, messages: PushMessage[]): Promise<number> {
  let accepted = 0;
  const dead: string[] = [];
  for (let i = 0; i < messages.length; i += BATCH) {
    const chunk = messages.slice(i, i + BATCH).map((m) => ({ sound: 'default', priority: 'high', ...m }));
    const res = await fetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) {
      console.error('Expo push failed', res.status, await res.text().catch(() => ''));
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as { data?: Ticket[] };
    (json.data ?? []).forEach((t, j) => {
      if (t.status === 'ok') accepted += 1;
      else if (t.details?.error === 'DeviceNotRegistered') dead.push(chunk[j].to);
    });
  }
  if (dead.length > 0) await db.from('app_push_tokens').delete().in('token', dead);
  return accepted;
}

/** Sends an offer to everyone in its audience who turned on offer notifications. */
export async function pushOffer(db: SupabaseClient, offer: Pick<AppOffer, 'id' | 'title' | 'message' | 'code'>): Promise<number> {
  const { data, error } = await db.rpc('app_offer_push_tokens', { p_offer_id: offer.id });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { token: string; lang: Lang }[];
  const sent = await sendPush(
    db,
    rows.map((r) => ({
      to: r.token,
      title: offer.title,
      body: offer.message || (offer.code ? `${CODE_LINE[r.lang]} ${offer.code}` : ''),
      data: { kind: 'offer', offerId: offer.id },
      channelId: 'offers',
    })),
  );
  await db.from('app_offers').update({ pushed_at: new Date().toISOString(), pushed_count: sent }).eq('id', offer.id);
  return sent;
}

const CODE_LINE: Record<Lang, string> = { en: 'Use code', hi: 'कोड लगाएँ', te: 'కోడ్ వాడండి' };

// Order-update text in each app language. Keep in step with the app's
// status words in mobile/src/lib/strings.ts.
const ORDER_TEXT: Partial<Record<AppOrderStatus, Record<Lang, { title: string; body: string }>>> = {
  quoted: {
    en: { title: 'Your price is ready', body: 'Order #{no}: {amount}. Tap to confirm.' },
    hi: { title: 'आपकी कीमत तैयार है', body: 'ऑर्डर #{no}: {amount}। पुष्टि के लिए टैप करें।' },
    te: { title: 'మీ ధర సిద్ధంగా ఉంది', body: 'ఆర్డర్ #{no}: {amount}. నిర్ధారించడానికి నొక్కండి.' },
  },
  ready: {
    en: { title: 'Ready for pickup', body: 'Order #{no} is packed and waiting at the store.' },
    hi: { title: 'पिकअप के लिए तैयार', body: 'ऑर्डर #{no} पैक है और स्टोर पर तैयार है।' },
    te: { title: 'పికప్‌కు సిద్ధం', body: 'ఆర్డర్ #{no} ప్యాక్ అయి స్టోర్‌లో సిద్ధంగా ఉంది.' },
  },
  out_for_delivery: {
    en: { title: 'Out for delivery', body: 'Order #{no} is on its way.' },
    hi: { title: 'डिलीवरी के लिए निकला', body: 'ऑर्डर #{no} रास्ते में है।' },
    te: { title: 'డెలివరీకి బయలుదేరింది', body: 'ఆర్డర్ #{no} దారిలో ఉంది.' },
  },
  completed: {
    en: { title: 'Order complete', body: 'Order #{no} is done. Thank you!' },
    hi: { title: 'ऑर्डर पूरा हुआ', body: 'ऑर्डर #{no} पूरा हो गया। धन्यवाद!' },
    te: { title: 'ఆర్డర్ పూర్తయింది', body: 'ఆర్డర్ #{no} పూర్తయింది. ధన్యవాదాలు!' },
  },
  cancelled: {
    en: { title: 'Order cancelled', body: 'Order #{no} was cancelled. Tap to see why.' },
    hi: { title: 'ऑर्डर रद्द हुआ', body: 'ऑर्डर #{no} रद्द कर दिया गया। कारण देखने के लिए टैप करें।' },
    te: { title: 'ఆర్డర్ రద్దయింది', body: 'ఆర్డర్ #{no} రద్దయింది. కారణం చూడటానికి నొక్కండి.' },
  },
};

const PAID_TEXT: Record<Lang, { title: string; body: string }> = {
  en: { title: 'Payment received', body: 'We got your payment for order #{no}.' },
  hi: { title: 'भुगतान मिल गया', body: 'ऑर्डर #{no} का भुगतान हमें मिल गया।' },
  te: { title: 'చెల్లింపు అందింది', body: 'ఆర్డర్ #{no} చెల్లింపు మాకు అందింది.' },
};

/**
 * Tells the customer their order changed, if they keep order updates on.
 * `event` is the new status, or 'paid'. Never throws: a failed push must not
 * fail the staff action that caused it.
 */
export async function pushOrderUpdate(
  db: SupabaseClient,
  order: { id: string; order_no: number; user_id: string; quoted_amount: number | null; discount_amount?: number | null; delivery_fee: number | null },
  event: AppOrderStatus | 'paid',
): Promise<void> {
  try {
    const texts = event === 'paid' ? PAID_TEXT : ORDER_TEXT[event];
    if (!texts) return;
    const { data: customer } = await db.from('app_customers').select('notify_orders').eq('id', order.user_id).maybeSingle();
    if (!customer?.notify_orders) return;
    const { data: tokens } = await db.from('app_push_tokens').select('token, lang').eq('user_id', order.user_id);
    if (!tokens?.length) return;
    const total =
      order.quoted_amount != null
        ? Number(order.quoted_amount) - Number(order.discount_amount ?? 0) + Number(order.delivery_fee ?? 0)
        : null;
    const amount = total != null ? `₹${total.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '';
    await sendPush(
      db,
      tokens.map((t) => {
        const tx = texts[(t.lang as Lang) ?? 'en'] ?? texts.en;
        const fill = (s: string) => s.replace('{no}', String(order.order_no)).replace('{amount}', amount);
        return {
          to: t.token,
          title: fill(tx.title),
          body: fill(tx.body),
          data: { kind: 'order', orderId: order.id },
          channelId: 'orders',
        };
      }),
    );
  } catch (e) {
    console.error('Order push failed', e);
  }
}

const CHAT_TITLE: Record<Lang, string> = {
  en: 'Reply from the pharmacy',
  hi: 'फ़ार्मेसी का जवाब',
  te: 'ఫార్మసీ నుండి జవాబు',
};
const CHAT_PHOTO: Record<Lang, string> = { en: 'Sent a photo', hi: 'फ़ोटो भेजी', te: 'ఫోటో పంపారు' };

/** Tells the customer the pharmacy replied in chat (if order updates are on). Never throws. */
export async function pushChatReply(db: SupabaseClient, userId: string, body: string | null): Promise<void> {
  try {
    const { data: customer } = await db.from('app_customers').select('notify_orders').eq('id', userId).maybeSingle();
    if (!customer?.notify_orders) return;
    const { data: tokens } = await db.from('app_push_tokens').select('token, lang').eq('user_id', userId);
    if (!tokens?.length) return;
    await sendPush(
      db,
      tokens.map((t) => {
        const lang = ((t.lang as Lang) ?? 'en') in CHAT_TITLE ? ((t.lang as Lang) ?? 'en') : 'en';
        const text = body ? (body.length > 140 ? `${body.slice(0, 137)}…` : body) : CHAT_PHOTO[lang];
        return { to: t.token, title: CHAT_TITLE[lang], body: text, data: { kind: 'chat' }, channelId: 'orders' };
      }),
    );
  } catch (e) {
    console.error('Chat push failed', e);
  }
}
