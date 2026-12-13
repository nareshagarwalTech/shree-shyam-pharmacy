'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format, formatDistanceToNowStrict, isSameDay } from 'date-fns';
import {
  Bell,
  BellOff,
  ImagePlus,
  IndianRupee,
  MessagesSquare,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import DashboardHeader from '@/components/DashboardHeader';
import PhoneLink from '@/components/PhoneLink';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import type { AppMessageThread, AppMessageWithPhotos, AppOrderStatus } from '@/lib/supabase';
import { chime } from '@/lib/useNewOrderAlerts';

const SOUND_KEY = 'onlineOrders.sound'; // shared with the Online Orders page
const POLL_MS = 10_000;

interface OrderLite {
  id: string;
  order_no: number;
  status: AppOrderStatus;
  payment_status: string;
  quoted_amount: number | null;
  discount_amount: number | null;
  delivery_fee: number | null;
  created_at: string;
}

const STATUS_LABEL: Record<AppOrderStatus, string> = {
  placed: 'New',
  quoted: 'Estimate sent',
  confirmed: 'To prepare',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const QUICK_REPLIES = [
  'Yes, it is in stock.',
  'Please send a photo of the prescription.',
  'We will call you in a few minutes.',
  'Your order is ready for pickup.',
];

function displayPhone(p: string) {
  const d = p.replace(/\D/g, '').slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : p;
}

function rupees(n: number) {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read the photo'));
    r.readAsDataURL(file);
  });
}

export default function AppMessagesPage() {
  const { token, logout } = useAuth();
  const [threads, setThreads] = useState<AppMessageThread[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  // ?user=<id> opens that customer's chat (links from Online Orders).
  const [selected, setSelected] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('user'),
  );
  const [messages, setMessages] = useState<AppMessageWithPhotos[]>([]);
  const [orders, setOrders] = useState<OrderLite[]>([]);
  const [draft, setDraft] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sound, setSound] = useState(() => typeof window === 'undefined' || localStorage.getItem(SOUND_KEY) !== 'off');
  const [notify, setNotify] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const lastUnread = useRef<number | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const api = useCallback(
    async (method: 'GET' | 'POST', qs = '', body?: unknown) => {
      const res = await fetch(`/api/messages${qs}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        logout();
        throw new Error('Please log in again');
      }
      if (!res.ok) throw new Error(json?.error || 'Request failed');
      return json;
    },
    [token, logout],
  );

  const loadThreads = useCallback(async () => {
    const json = await api('GET');
    const list = (json.threads ?? []) as AppMessageThread[];
    setThreads(list);
    setLoaded(true);
    const unread = Number(json.unread ?? 0);
    if (lastUnread.current != null && unread > lastUnread.current) {
      if (localStorage.getItem(SOUND_KEY) !== 'off') chime();
      const newest = list.find((t) => t.unread > 0 && t.last_sender === 'customer');
      if (newest && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
        const n = new Notification(`Message from ${newest.name ?? displayPhone(newest.phone)}`, {
          body: newest.last_body ?? 'Sent a photo',
          tag: `chat-${newest.user_id}`,
        });
        n.onclick = () => {
          window.focus();
          setSelected(newest.user_id);
        };
      }
    }
    lastUnread.current = unread;
    document.title = unread > 0 ? `(${unread}) Messages · Shree Shyam` : 'App Messages · Shree Shyam';
  }, [api]);

  const loadChat = useCallback(
    async (userId: string) => {
      const json = await api('GET', `?user=${userId}`);
      setMessages(json.messages ?? []);
      setOrders(json.orders ?? []);
      setThreads((ts) => ts.map((t) => (t.user_id === userId ? { ...t, unread: 0 } : t)));
    },
    [api],
  );

  useEffect(() => {
    let alive = true;
    const tick = () =>
      loadThreads().catch((e) => alive && setToast({ message: e instanceof Error ? e.message : 'Could not load', type: 'error' }));
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [loadThreads]);

  // Open chat: load now and refresh while it's open.
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    const tick = () => loadChat(selected).catch(() => undefined);
    tick();
    const id = setInterval(() => alive && tick(), POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [selected, loadChat]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, selected]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) => (t.name ?? '').toLowerCase().includes(q) || t.phone.includes(q.replace(/\D/g, '') || q) || (t.last_body ?? '').toLowerCase().includes(q),
    );
  }, [threads, query]);

  const current = threads.find((t) => t.user_id === selected) ?? null;
  const unreadTotal = threads.reduce((s, t) => s + t.unread, 0);

  async function send() {
    if (!selected || (!draft.trim() && !photo)) return;
    setSending(true);
    try {
      const { message } = await api('POST', '', { user_id: selected, body: draft, photo });
      setMessages((ms) => [...ms, message]);
      setDraft('');
      setPhoto(null);
      loadThreads().catch(() => undefined);
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not send', type: 'error' });
    } finally {
      setSending(false);
    }
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) return setToast({ message: 'Photo is over 4 MB', type: 'error' });
    setPhoto(await readFile(file));
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <DashboardHeader />
      <main className="max-w-7xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[240px]">
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <MessagesSquare className="w-6 h-6 text-emerald-600" /> App Messages
              {unreadTotal > 0 ? (
                <span className="text-sm font-semibold bg-amber-500 text-white rounded-full px-2 py-0.5">{unreadTotal} unread</span>
              ) : null}
            </h1>
            <p className="text-sm text-gray-500">Questions from customers in the app. Replies reach their phone as a notification.</p>
          </div>
          <button
            onClick={() => {
              const next = !sound;
              setSound(next);
              localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-white text-sm"
          >
            {sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />} Sound {sound ? 'on' : 'off'}
          </button>
          {notify === 'default' ? (
            <button
              onClick={() => Notification.requestPermission().then(setNotify)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-white text-sm"
            >
              <Bell className="w-4 h-4" /> Turn on desktop alerts
            </button>
          ) : notify === 'denied' ? (
            <span className="flex items-center gap-1.5 text-sm text-gray-400">
              <BellOff className="w-4 h-4" /> Desktop alerts blocked
            </span>
          ) : null}
          <button onClick={() => loadThreads().catch(() => undefined)} className="p-2 rounded-lg border bg-white" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 items-start">
          {/* Inbox */}
          <div className="bg-white rounded-xl border overflow-hidden">
            <div className="p-3 border-b">
              <div className="flex items-center gap-2 border rounded-lg px-2 py-1.5">
                <Search className="w-4 h-4 text-gray-400" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, phone or text" className="flex-1 text-sm outline-none" />
              </div>
            </div>
            {!loaded ? (
              <p className="p-4 text-sm text-gray-500">Loading…</p>
            ) : shown.length === 0 ? (
              <p className="p-4 text-sm text-gray-500">{threads.length === 0 ? 'No messages yet.' : 'No chats match.'}</p>
            ) : (
              <ul className="divide-y max-h-[70vh] overflow-y-auto">
                {shown.map((t) => (
                  <li key={t.user_id}>
                    <button
                      onClick={() => setSelected(t.user_id)}
                      className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${selected === t.user_id ? 'bg-emerald-50 border-l-4 border-emerald-500' : ''}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`flex-1 truncate ${t.unread > 0 ? 'font-bold text-gray-900' : 'font-medium text-gray-800'}`}>
                          {t.name ?? displayPhone(t.phone)}
                        </span>
                        <span className="text-xs text-gray-400 whitespace-nowrap">{formatDistanceToNowStrict(new Date(t.last_at), { addSuffix: true })}</span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className={`flex-1 truncate text-sm ${t.unread > 0 ? 'text-gray-900' : 'text-gray-500'}`}>
                          {t.last_sender === 'staff' ? 'You: ' : ''}
                          {t.last_body ?? (t.last_photos > 0 ? 'Photo' : '')}
                        </span>
                        {t.unread > 0 ? (
                          <span className="min-w-[20px] text-center text-xs font-bold bg-emerald-600 text-white rounded-full px-1.5">{t.unread}</span>
                        ) : null}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Conversation */}
          {!current ? (
            <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
              <MessagesSquare className="w-10 h-10 mx-auto text-gray-300 mb-2" />
              Pick a chat on the left.
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[1fr_260px] gap-4 items-start">
              <div className="bg-white rounded-xl border flex flex-col h-[72vh]">
                <div className="px-4 py-3 border-b flex items-center gap-3">
                  <UserRound className="w-5 h-5 text-gray-500" />
                  <div className="flex-1">
                    <div className="font-semibold text-gray-900">{current.name ?? 'Customer'}</div>
                    <PhoneLink phone={current.phone} />
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 bg-gray-50">
                  {messages.map((m, i) => {
                    const mine = m.sender === 'staff';
                    const at = new Date(m.created_at);
                    const newDay = i === 0 || !isSameDay(at, new Date(messages[i - 1].created_at));
                    const order = m.order_id ? orders.find((o) => o.id === m.order_id) : null;
                    return (
                      <div key={m.id}>
                        {newDay ? <div className="text-center text-xs text-gray-400 my-2">{format(at, 'dd MMM yyyy')}</div> : null}
                        <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? 'bg-emerald-600 text-white rounded-br-sm' : 'bg-white text-gray-900 rounded-bl-sm border'}`}>
                            {order ? (
                              <div className={`text-xs mb-1 ${mine ? 'text-emerald-100' : 'text-emerald-700'}`}>About order #{order.order_no}</div>
                            ) : null}
                            {m.photo_urls.length > 0 ? (
                              <div className="flex flex-wrap gap-1 mb-1">
                                {m.photo_urls.map((u) => (
                                  <a key={u} href={u} target="_blank" rel="noreferrer">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={u} alt="Photo from chat" className="w-40 h-40 object-cover rounded-lg" />
                                  </a>
                                ))}
                              </div>
                            ) : null}
                            {m.body ? <p className="whitespace-pre-wrap break-words">{m.body}</p> : null}
                            <div className={`text-[10px] mt-0.5 text-right ${mine ? 'text-emerald-100' : 'text-gray-400'}`}>
                              {format(at, 'h:mm a')}
                              {mine ? (m.read_at ? ' · Seen' : ' · Sent') : ''}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={bottom} />
                </div>
                <div className="border-t p-3 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REPLIES.map((q) => (
                      <button key={q} onClick={() => setDraft(q)} className="text-xs px-2 py-1 rounded-full border text-gray-600 hover:bg-gray-50">
                        {q}
                      </button>
                    ))}
                  </div>
                  {photo ? (
                    <div className="relative inline-block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo} alt="Photo to send" className="h-20 rounded-lg border" />
                      <button onClick={() => setPhoto(null)} className="absolute -top-2 -right-2 bg-white border rounded-full p-0.5" aria-label="Remove photo">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : null}
                  <div className="flex items-end gap-2">
                    <label className="p-2 rounded-lg border cursor-pointer text-gray-600 hover:bg-gray-50" title="Add a photo">
                      <ImagePlus className="w-5 h-5" />
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
                    </label>
                    <textarea
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          send();
                        }
                      }}
                      rows={2}
                      maxLength={2000}
                      placeholder="Type a reply. Enter sends, Shift+Enter for a new line."
                      className="flex-1 border rounded-lg px-3 py-2 text-sm resize-none"
                    />
                    <button
                      onClick={send}
                      disabled={sending || (!draft.trim() && !photo)}
                      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40"
                    >
                      <Send className="w-4 h-4" /> Send
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border p-4 space-y-3 text-sm">
                <div className="font-semibold text-gray-900 flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-600" /> Their orders
                </div>
                {orders.length === 0 ? (
                  <p className="text-gray-500">No app orders yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {orders.map((o) => {
                      const total = o.quoted_amount != null ? Number(o.quoted_amount) - Number(o.discount_amount ?? 0) + Number(o.delivery_fee ?? 0) : null;
                      return (
                        <li key={o.id}>
                          <Link href={`/dashboard/online-orders?order=${o.id}`} className="block rounded-lg border px-3 py-2 hover:bg-gray-50">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">#{o.order_no}</span>
                              <span className="text-xs text-gray-500">{format(new Date(o.created_at), 'dd MMM')}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs text-gray-600">
                              <span>{STATUS_LABEL[o.status]}</span>
                              {total != null ? (
                                <span className="flex items-center font-medium text-gray-900">
                                  <IndianRupee className="w-3 h-3" />
                                  {rupees(total)}
                                </span>
                              ) : (
                                <span>no price yet</span>
                              )}
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
      {toast ? <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} /> : null}
    </div>
  );
}
