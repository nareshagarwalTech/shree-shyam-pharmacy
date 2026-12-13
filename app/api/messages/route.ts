import { NextResponse } from 'next/server';

import { pushChatReply } from '@/lib/push';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { staffTierFromRequest } from '@/lib/staff-token';
import type { AppMessage } from '@/lib/supabase';

/**
 * Staff side of customer-app chat (migration 038).
 *
 * GET  /api/messages                 -> { threads, unread }  (one row per customer, newest first)
 * GET  /api/messages?user=<id>       -> { thread, messages, orders }  and marks the customer's messages read
 * POST /api/messages { user_id, body?, photo? }  -> { message }  staff reply; pushes to the customer.
 *   photo is a data URL (jpeg/png/webp, at most 4 MB).
 *
 * Requires the Bearer token issued by /api/login (staff or manager tier).
 */

const BUCKET = 'prescriptions';
const UUID = /^[0-9a-f-]{36}$/i;

function unauthorized() {
  return NextResponse.json({ error: 'Please log in again' }, { status: 401 });
}
function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

async function signed(db: ReturnType<typeof getSupabaseAdmin>, rows: AppMessage[]) {
  const paths = rows.flatMap((m) => m.photo_paths ?? []);
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
    (data ?? []).forEach((d) => d.path && d.signedUrl && urls.set(d.path, d.signedUrl));
  }
  return rows.map((m) => ({ ...m, photo_urls: (m.photo_paths ?? []).map((p) => urls.get(p)).filter(Boolean) as string[] }));
}

export async function GET(req: Request) {
  if (!staffTierFromRequest(req)) return unauthorized();
  const db = getSupabaseAdmin();
  const user = new URL(req.url).searchParams.get('user');

  if (!user) {
    const { data, error } = await db.from('app_message_threads').select('*').order('last_at', { ascending: false }).limit(200);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const unread = (data ?? []).reduce((s, t) => s + Number(t.unread ?? 0), 0);
    return NextResponse.json({ threads: data ?? [], unread });
  }

  if (!UUID.test(user)) return bad('Unknown customer');
  const [thread, messages, orders] = await Promise.all([
    db.from('app_message_threads').select('*').eq('user_id', user).maybeSingle(),
    db.from('app_messages').select('*').eq('user_id', user).order('created_at', { ascending: true }).limit(300),
    db.from('app_orders')
      .select('id, order_no, status, payment_status, quoted_amount, discount_amount, delivery_fee, created_at')
      .eq('user_id', user).order('created_at', { ascending: false }).limit(10),
  ]);
  if (messages.error) return NextResponse.json({ error: messages.error.message }, { status: 500 });
  await db.from('app_messages').update({ read_at: new Date().toISOString() })
    .eq('user_id', user).eq('sender', 'customer').is('read_at', null);
  return NextResponse.json({
    thread: thread.data ?? null,
    messages: await signed(db, (messages.data ?? []) as AppMessage[]),
    orders: orders.data ?? [],
  });
}

export async function POST(req: Request) {
  if (!staffTierFromRequest(req)) return unauthorized();
  const db = getSupabaseAdmin();
  const input = (await req.json().catch(() => null)) as { user_id?: string; body?: string; photo?: string; order_id?: string } | null;
  if (!input?.user_id || !UUID.test(input.user_id)) return bad('Unknown customer');
  const body = (input.body ?? '').trim().slice(0, 2000) || null;

  const photoPaths: string[] = [];
  if (input.photo) {
    const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(input.photo);
    if (!m) return bad('Photos must be JPEG, PNG or WebP');
    const bytes = Buffer.from(m[3], 'base64');
    if (bytes.length > 4 * 1024 * 1024) return bad('Photo is over 4 MB');
    const path = `${input.user_id}/chat/staff-${Date.now()}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`;
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: m[1] });
    if (error) return NextResponse.json({ error: `Could not upload photo: ${error.message}` }, { status: 500 });
    photoPaths.push(path);
  }
  if (!body && photoPaths.length === 0) return bad('Type a message or add a photo');

  const { data, error } = await db
    .from('app_messages')
    .insert({ user_id: input.user_id, sender: 'staff', body, photo_paths: photoPaths, order_id: input.order_id && UUID.test(input.order_id) ? input.order_id : null })
    .select('*')
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Answering means the customer's earlier messages have been read.
  await db.from('app_messages').update({ read_at: new Date().toISOString() })
    .eq('user_id', input.user_id).eq('sender', 'customer').is('read_at', null);
  await pushChatReply(db, input.user_id, body);
  const [message] = await signed(db, [data as AppMessage]);
  return NextResponse.json({ message });
}
