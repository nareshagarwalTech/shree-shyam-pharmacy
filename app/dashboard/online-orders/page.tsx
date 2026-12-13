'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import {
  Bell,
  BellOff,
  Bike,
  CheckCircle,
  Clock,
  FileImage,
  IndianRupee,
  MapPin,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  Search,
  Settings,
  ShoppingBag,
  Store,
  Ticket,
  UserRound,
  Volume2,
  VolumeX,
  XCircle,
  Navigation,
} from 'lucide-react';

import DashboardHeader from '@/components/DashboardHeader';
import OrderEstimateEditor, { type EstimateMedicine, type EstimatePayload } from '@/components/OrderEstimateEditor';
import PhoneLink from '@/components/PhoneLink';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import type { AppOrderStatus, AppOrderWithFiles, AppPaymentStatus, AppSettings } from '@/lib/supabase';

/** Google Maps link: the exact pin when the customer set one, else a search for the typed address. */
function mapsLink(o: { delivery_address: string | null; delivery_lat?: number | null; delivery_lng?: number | null }) {
  const q = o.delivery_lat != null && o.delivery_lng != null
    ? `${o.delivery_lat},${o.delivery_lng}`
    : o.delivery_address ?? '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
import { useNewOrderAlerts } from '@/lib/useNewOrderAlerts';

const STATUS_STYLE: Record<AppOrderStatus, { label: string; cls: string }> = {
  placed: { label: 'New: needs estimate', cls: 'bg-amber-100 text-amber-800' },
  quoted: { label: 'Estimate sent', cls: 'bg-blue-100 text-blue-800' },
  confirmed: { label: 'Accepted: prepare', cls: 'bg-emerald-100 text-emerald-800' },
  ready: { label: 'Ready for pickup', cls: 'bg-emerald-100 text-emerald-800' },
  out_for_delivery: { label: 'Out for delivery', cls: 'bg-indigo-100 text-indigo-800' },
  completed: { label: 'Completed', cls: 'bg-gray-100 text-gray-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-100 text-red-700' },
};

const PAYMENT_STYLE: Record<AppPaymentStatus, { label: string; cls: string }> = {
  unpaid: { label: 'Unpaid', cls: 'text-gray-500' },
  claimed: { label: 'Customer says paid: verify', cls: 'text-amber-700 font-semibold' },
  paid: { label: 'Paid', cls: 'text-emerald-700 font-semibold' },
  refunded: { label: 'Refunded', cls: 'text-gray-500' },
};

type Tab = 'active' | 'new' | 'quoted' | 'verify' | 'prepare' | 'out' | 'completed' | 'cancelled';

const TABS: { id: Tab; label: string; match: (o: AppOrderWithFiles) => boolean; count: (c: Record<string, number>) => number }[] = [
  {
    id: 'active', label: 'All open',
    match: (o) => o.status !== 'completed' && o.status !== 'cancelled',
    count: (c) => (c.placed ?? 0) + (c.quoted ?? 0) + (c.confirmed ?? 0) + (c.ready ?? 0) + (c.out_for_delivery ?? 0),
  },
  { id: 'new', label: 'New', match: (o) => o.status === 'placed', count: (c) => c.placed ?? 0 },
  { id: 'quoted', label: 'Estimate sent', match: (o) => o.status === 'quoted', count: (c) => c.quoted ?? 0 },
  {
    id: 'verify', label: 'Verify payment',
    match: (o) => o.payment_status === 'claimed' && o.status !== 'cancelled', count: (c) => c.claimed ?? 0,
  },
  { id: 'prepare', label: 'To prepare', match: (o) => o.status === 'confirmed', count: (c) => c.confirmed ?? 0 },
  {
    id: 'out', label: 'Ready / out',
    match: (o) => o.status === 'ready' || o.status === 'out_for_delivery',
    count: (c) => (c.ready ?? 0) + (c.out_for_delivery ?? 0),
  },
  { id: 'completed', label: 'Completed', match: (o) => o.status === 'completed', count: (c) => c.completed ?? 0 },
  { id: 'cancelled', label: 'Cancelled', match: (o) => o.status === 'cancelled', count: (c) => c.cancelled ?? 0 },
];

type Patch = Partial<{
  status: AppOrderStatus;
  payment_status: AppPaymentStatus;
  cancel_reason: string | null;
}> | EstimatePayload;

const POLL_MS = 15_000;

function totalOf(o: AppOrderWithFiles): number | null {
  if (o.quoted_amount == null) return null;
  return Number(o.quoted_amount) - Number(o.discount_amount ?? 0) + Number(o.delivery_fee ?? 0);
}

function Money({ value, className }: { value: number; className?: string }) {
  return (
    <span className={`inline-flex items-center tabular-nums ${className ?? ''}`}>
      <IndianRupee className="w-3.5 h-3.5" />
      {value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
    </span>
  );
}

export default function OnlineOrdersPage() {
  const { token, logout } = useAuth();
  const [orders, setOrders] = useState<AppOrderWithFiles[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>('active');
  const [query, setQuery] = useState('');
  // ?order=<id> opens that order (links from App Messages).
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('order'),
  );
  const [showSettings, setShowSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const api = useCallback(
    async (method: 'GET' | 'PATCH', body?: unknown, qs = '') => {
      const res = await fetch(`/api/online-orders${qs}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        // Sessions from before this page existed have no token: log in again.
        logout();
        throw new Error('Please log in again');
      }
      if (!res.ok) throw new Error(json?.error || 'Request failed');
      return json;
    },
    [token, logout],
  );

  const load = useCallback(async () => {
    try {
      const json = await api('GET', undefined, '?view=all');
      setOrders(json.orders ?? []);
      setCounts(json.counts ?? {});
      setSettings(json.settings ?? null);
      setLoaded(true);
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not load orders', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const openOrder = useCallback((id: string) => {
    setTab('active');
    setSelectedId(id);
  }, []);
  const alerts = useNewOrderAlerts(orders, loaded, openOrder);

  const searchMedicines = useCallback(
    async (q: string): Promise<EstimateMedicine[]> => (await api('GET', undefined, `?medicines=${encodeURIComponent(q)}`)).medicines ?? [],
    [api],
  );

  const visible = useMemo(() => {
    const t = TABS.find((x) => x.id === tab)!;
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (!t.match(o)) return false;
      if (!q) return true;
      const hay = [
        `#${o.order_no}`, String(o.order_no), o.contact_name, o.contact_phone, o.items_text, o.coupon_code,
        ...(o.items ?? []).map((i) => i.name),
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [orders, tab, query]);

  // Oldest new order first in the "New" tab: serve in arrival order.
  const list = tab === 'new' ? [...visible].reverse() : visible;
  const selected = orders.find((o) => o.id === selectedId) ?? list[0] ?? null;

  const selectedKey = selected?.id;
  const { markSeen } = alerts;
  useEffect(() => {
    if (selectedKey) markSeen(selectedKey);
  }, [selectedKey, markSeen]);

  const update = async (id: string, patch: Patch, success: string): Promise<boolean> => {
    setBusy(true);
    try {
      const { order } = await api('PATCH', { id, ...patch });
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...order } : o)));
      setToast({ message: success, type: 'success' });
      load();
      return true;
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Update failed', type: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async (patch: Partial<AppSettings>) => {
    try {
      const json = await api('PATCH', { settings: patch });
      setSettings(json.settings);
      setToast({ message: 'Settings saved', type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save', type: 'error' });
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <DashboardHeader />
      <main className="max-w-7xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-emerald-600" /> Online Orders
            </h1>
            <p className="text-sm text-gray-500 flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              Live: checks for new app orders every 15 seconds while this page is open
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => alerts.setSound(!alerts.sound)}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white border hover:bg-gray-50 text-sm"
              title={alerts.sound ? 'Mute the new-order sound' : 'Play a sound for new orders'}
            >
              {alerts.sound ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              {alerts.sound ? 'Sound on' : 'Sound off'}
            </button>
            {alerts.notify === 'default' ? (
              <button
                onClick={alerts.askNotify}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-amber-500 text-white text-sm font-semibold"
              >
                <Bell className="w-4 h-4" /> Turn on desktop alerts
              </button>
            ) : alerts.notify === 'granted' ? (
              <span className="inline-flex items-center gap-1 px-3 py-2 text-sm text-emerald-700">
                <Bell className="w-4 h-4" /> Desktop alerts on
              </span>
            ) : alerts.notify === 'denied' ? (
              <span className="inline-flex items-center gap-1 px-3 py-2 text-sm text-gray-500" title="Allow notifications for this site in the browser settings">
                <BellOff className="w-4 h-4" /> Desktop alerts blocked
              </span>
            ) : null}
            <button onClick={load} className="p-2 rounded-lg bg-white border hover:bg-gray-50" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={() => setShowSettings((s) => !s)} className="p-2 rounded-lg bg-white border hover:bg-gray-50" title="App settings">
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {alerts.fresh.length > 0 ? (
          <button
            onClick={() => openOrder(alerts.fresh[0])}
            className="w-full flex items-center gap-2 rounded-xl bg-amber-500 text-white px-4 py-3 text-left font-semibold shadow animate-pulse"
          >
            <Bell className="w-5 h-5" />
            {alerts.fresh.length === 1 ? '1 new order just came in.' : `${alerts.fresh.length} new orders just came in.`} Open it
          </button>
        ) : null}

        {(showSettings || (settings && !settings.upi_id)) && settings ? (
          <SettingsCard settings={settings} onSave={saveSettings} />
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {TABS.map((t) => {
              const n = t.count(counts);
              const hot = (t.id === 'new' || t.id === 'verify') && n > 0;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    setTab(t.id);
                    setSelectedId(null);
                  }}
                  className={`px-3 py-1.5 rounded-full text-sm border ${
                    tab === t.id ? 'bg-gray-900 text-white border-gray-900' : 'bg-white hover:bg-gray-50'
                  }`}
                >
                  {t.label}
                  <span
                    className={`ml-1.5 text-xs px-1.5 rounded-full ${
                      hot ? 'bg-amber-500 text-white' : tab === t.id ? 'bg-white/20' : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {n}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="ml-auto relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" />
            <input
              value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Order no, name, phone, medicine"
              className="pl-8 pr-3 py-2 border rounded-lg text-sm w-64 bg-white"
            />
          </label>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="spinner" />
          </div>
        ) : list.length === 0 ? (
          <div className="bg-white rounded-xl border p-10 text-center text-gray-500">No orders here.</div>
        ) : (
          <div className="grid lg:grid-cols-[340px_1fr] gap-4 items-start">
            <ul className="bg-white rounded-xl border divide-y overflow-hidden lg:max-h-[calc(100vh-220px)] lg:overflow-y-auto">
              {list.map((o) => (
                <OrderRow
                  key={o.id} order={o} active={selected?.id === o.id} fresh={alerts.fresh.includes(o.id)}
                  onClick={() => setSelectedId(o.id)}
                />
              ))}
            </ul>
            {selected ? (
              <OrderDetail
                key={`${selected.id}-${selected.quoted_at ?? ''}`}
                order={selected} settings={settings} busy={busy}
                onUpdate={(patch, msg) => update(selected.id, patch, msg)}
                searchMedicines={searchMedicines}
              />
            ) : null}
          </div>
        )}
      </main>
      {toast ? <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} /> : null}
    </div>
  );
}

function OrderRow({ order, active, fresh, onClick }: { order: AppOrderWithFiles; active: boolean; fresh: boolean; onClick: () => void }) {
  const st = STATUS_STYLE[order.status];
  const total = totalOf(order);
  const rx = order.prescription_paths.length > 0 || order.items?.some((i) => i.rx_required);
  const lines = order.items?.length ? order.items.map((i) => `${i.qty} × ${i.name}`).join(', ') : order.items_text ?? 'Prescription only';
  return (
    <li>
      <button
        onClick={onClick}
        className={`w-full text-left px-3 py-2.5 space-y-1 ${active ? 'bg-emerald-50 border-l-4 border-emerald-500' : 'hover:bg-gray-50 border-l-4 border-transparent'}`}
      >
        <div className="flex items-center gap-2">
          <span className="font-bold text-gray-900">#{order.order_no}</span>
          {fresh ? <span className="text-[10px] px-1.5 rounded-full bg-amber-500 text-white font-bold">NEW</span> : null}
          <span className={`text-[11px] px-1.5 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
          <span className="ml-auto text-xs text-gray-500">
            {formatDistanceToNowStrict(new Date(order.created_at), { addSuffix: true })}
          </span>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="truncate">{order.contact_name || 'Customer'}</span>
          {order.fulfilment === 'delivery' ? <Bike className="w-3.5 h-3.5 text-gray-400" /> : <Store className="w-3.5 h-3.5 text-gray-400" />}
          {rx ? <span className="text-[10px] px-1 rounded bg-red-100 text-red-700 font-semibold">Rx</span> : null}
          {order.coupon_code ? <Ticket className="w-3.5 h-3.5 text-lime-600" /> : null}
          {order.payment_status === 'claimed' ? <span className="text-[10px] px-1 rounded bg-amber-100 text-amber-800 font-semibold">Verify UPI</span> : null}
          <span className="ml-auto font-semibold">{total != null ? <Money value={total} /> : <span className="text-gray-400 text-xs">no price yet</span>}</span>
        </div>
        <div className="text-xs text-gray-500 truncate">{lines}</div>
      </button>
    </li>
  );
}

function OrderDetail({
  order,
  settings,
  busy,
  onUpdate,
  searchMedicines,
}: {
  order: AppOrderWithFiles;
  settings: AppSettings | null;
  busy: boolean;
  onUpdate: (patch: Patch, success: string) => Promise<boolean>;
  searchMedicines: (q: string) => Promise<EstimateMedicine[]>;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState(order.status === 'placed');
  const st = STATUS_STYLE[order.status];
  const pay = PAYMENT_STYLE[order.payment_status];
  const total = totalOf(order);
  const closed = order.status === 'completed' || order.status === 'cancelled';
  const canQuote = order.status === 'placed' || order.status === 'quoted';
  const discount = Number(order.discount_amount ?? 0);
  const n = order.customer_orders;

  return (
    <section className="bg-white rounded-xl border shadow-sm p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-gray-900">Order #{order.order_no}</h2>
            <span className={`text-xs px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
          </div>
          <div className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> Placed {format(new Date(order.created_at), 'dd MMM yyyy, h:mm a')}</span>
            {order.quoted_at ? <span>Estimate {format(new Date(order.quoted_at), 'dd MMM, h:mm a')}</span> : null}
          </div>
        </div>
        <div className="text-sm text-right">
          <div className="inline-flex items-center gap-1">
            {order.fulfilment === 'delivery' ? <Bike className="w-4 h-4" /> : <Store className="w-4 h-4" />}
            {order.fulfilment === 'delivery' ? 'Home delivery' : 'Store pickup'} · {order.payment_method === 'upi' ? 'UPI' : 'Cash'}
          </div>
          <div className={`text-sm ${pay.cls}`}>
            {pay.label}
            {order.upi_ref ? ` · UTR ${order.upi_ref}` : ''}
          </div>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-1">
          <div className="flex items-center gap-2 font-semibold text-gray-900">
            <UserRound className="w-4 h-4" /> {order.contact_name || 'Customer'}
            {n != null ? (
              <span className={`text-[11px] px-1.5 rounded-full font-medium ${n <= 1 ? 'bg-lime-100 text-lime-900' : 'bg-gray-200 text-gray-700'}`}>
                {n <= 1 ? 'First order' : `${n} orders`}
              </span>
            ) : null}
          </div>
          {order.contact_phone ? <PhoneLink phone={order.contact_phone} /> : null}
          {order.user_id ? (
            <a href={`/dashboard/messages?user=${order.user_id}`} className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
              <MessagesSquare className="w-4 h-4" /> Chat in app
            </a>
          ) : null}
          {order.delivery_address ? (
            <div className="flex gap-1 text-gray-600">
              <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div>{order.delivery_address}</div>
                {order.delivery_landmark ? <div className="text-xs">Landmark: {order.delivery_landmark}</div> : null}
                <a
                  href={mapsLink(order)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  {order.delivery_lat != null ? 'Open pin in Google Maps' : 'Search in Google Maps'}
                </a>
              </div>
            </div>
          ) : null}
          {order.customer_note ? (
            <div className="flex gap-1 text-gray-600"><MessageSquare className="w-4 h-4 shrink-0 mt-0.5" /> {order.customer_note}</div>
          ) : null}
        </div>
        <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-1">
          <div className="font-semibold text-gray-900">Customer asked for</div>
          {order.items?.length ? (
            <ul className="space-y-0.5">
              {order.items.map((it, i) => (
                <li key={`${it.medicine_id ?? it.name}-${i}`} className="flex items-center gap-2">
                  <span>{it.qty} × {it.name}</span>
                  {it.rx_required ? <span className="text-[10px] px-1 rounded bg-red-100 text-red-700 font-semibold">Rx</span> : null}
                </li>
              ))}
            </ul>
          ) : null}
          {order.items_text ? <pre className="whitespace-pre-wrap font-sans text-gray-700">{order.items_text}</pre> : null}
          {!order.items?.length && !order.items_text ? <div className="text-gray-500">See the prescription.</div> : null}
          {order.coupon_code ? (
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-lime-100 text-lime-900 font-semibold text-xs mt-1">
              <Ticket className="w-3.5 h-3.5" /> {order.coupon_code}{order.offer ? ` · ${order.offer.title}` : ''}
            </div>
          ) : null}
        </div>
      </div>

      {order.prescription_urls.length > 0 ? (
        <div>
          <div className="text-sm font-semibold text-gray-900 mb-1.5">Prescription</div>
          <div className="flex flex-wrap gap-2">
            {order.prescription_urls.map((u, i) => (
              <a key={u} href={u} target="_blank" rel="noreferrer" className="block group" title={`Open prescription ${i + 1} full size`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt={`Prescription ${i + 1}`} className="w-36 h-48 object-cover rounded-lg border group-hover:ring-2 ring-emerald-400" />
              </a>
            ))}
          </div>
        </div>
      ) : order.prescription_paths.length > 0 ? (
        <div className="text-xs text-gray-500 flex items-center gap-1">
          <FileImage className="w-3 h-3" /> {order.prescription_paths.length} file(s): could not load preview
        </div>
      ) : null}

      {canQuote && editing ? (
        <OrderEstimateEditor
          order={order} settings={settings} busy={busy} searchMedicines={searchMedicines}
          onSend={(payload) => onUpdate(payload, `Estimate sent for #${order.order_no}`)}
        />
      ) : total != null ? (
        <div className="rounded-xl border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-gray-900">Estimate</h3>
            {canQuote ? (
              <button onClick={() => setEditing(true)} className="text-sm text-emerald-700 font-medium hover:underline">
                Change estimate
              </button>
            ) : null}
          </div>
          {order.estimate_items?.length ? (
            <ul className="text-sm space-y-1">
              {order.estimate_items.map((l, i) => (
                <li key={`${l.name}-${i}`} className={`flex gap-2 ${l.available ? '' : 'text-gray-400 line-through'}`}>
                  <span>{l.qty} × {l.name}</span>
                  {l.substitute_for ? <span className="text-xs text-blue-700 no-underline">(instead of {l.substitute_for})</span> : null}
                  {!l.available ? <span className="text-xs no-underline">not available</span> : null}
                  <span className="ml-auto tabular-nums">{(l.qty * l.unit_price).toFixed(2)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="text-sm border-t pt-2 space-y-0.5">
            <div className="flex justify-between"><span className="text-gray-600">Medicines</span><Money value={Number(order.quoted_amount)} /></div>
            {discount > 0 ? <div className="flex justify-between text-emerald-700"><span>Coupon {order.coupon_code}</span><span>− <Money value={discount} /></span></div> : null}
            {Number(order.delivery_fee ?? 0) > 0 ? <div className="flex justify-between"><span className="text-gray-600">Delivery</span><Money value={Number(order.delivery_fee)} /></div> : null}
            <div className="flex justify-between font-bold"><span>Customer pays</span><Money value={total} /></div>
          </div>
          {order.staff_note ? <p className="text-sm text-gray-600">Note sent: {order.staff_note}</p> : null}
        </div>
      ) : null}

      {order.cancel_reason && order.status === 'cancelled' ? (
        <p className="text-sm text-red-700">Cancelled: {order.cancel_reason}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-3 border-t">
        {order.payment_status !== 'paid' && total != null && !closed ? (
          <ActionButton busy={busy} onClick={() => onUpdate({ payment_status: 'paid' }, `#${order.order_no} marked paid`)}>
            <CheckCircle className="w-4 h-4" /> {order.payment_status === 'claimed' ? 'UTR checked: mark paid' : 'Mark paid'}
          </ActionButton>
        ) : null}
        {order.status === 'quoted' ? (
          <span className="text-sm text-gray-500">Waiting for the customer to accept the estimate.</span>
        ) : null}
        {order.status === 'confirmed' && order.fulfilment === 'pickup' ? (
          <ActionButton busy={busy} onClick={() => onUpdate({ status: 'ready' }, `#${order.order_no} ready for pickup`)}>
            <Store className="w-4 h-4" /> Ready for pickup
          </ActionButton>
        ) : null}
        {order.status === 'confirmed' && order.fulfilment === 'delivery' ? (
          <ActionButton busy={busy} onClick={() => onUpdate({ status: 'out_for_delivery' }, `#${order.order_no} out for delivery`)}>
            <Bike className="w-4 h-4" /> Out for delivery
          </ActionButton>
        ) : null}
        {order.status === 'ready' || order.status === 'out_for_delivery' ? (
          <ActionButton busy={busy} onClick={() => onUpdate({ status: 'completed' }, `#${order.order_no} completed`)}>
            <CheckCircle className="w-4 h-4" /> Completed
          </ActionButton>
        ) : null}
        <div className="flex-1" />
        {!closed && !cancelling ? (
          <button onClick={() => setCancelling(true)} className="text-sm text-red-600 px-2 py-1.5 hover:underline">
            Cancel order
          </button>
        ) : null}
      </div>
      {cancelling ? (
        <div className="flex flex-wrap gap-2 items-center">
          <input
            autoFocus placeholder="Reason shown to customer (e.g. medicine not available)" value={reason}
            onChange={(e) => setReason(e.target.value)} className="flex-1 min-w-[240px] border rounded-lg px-2 py-1.5 text-sm"
          />
          <ActionButton
            danger busy={busy}
            onClick={() => onUpdate({ status: 'cancelled', cancel_reason: reason || 'Cancelled by pharmacy' }, `#${order.order_no} cancelled`)}
          >
            <XCircle className="w-4 h-4" /> Confirm cancel
          </ActionButton>
          <button onClick={() => setCancelling(false)} className="text-sm text-gray-500 px-2">Keep order</button>
        </div>
      ) : null}
    </section>
  );
}

function ActionButton({ children, onClick, busy, danger }: { children: React.ReactNode; onClick: () => void; busy?: boolean; danger?: boolean }) {
  return (
    <button
      disabled={busy} onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold border disabled:opacity-50 ${
        danger ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'
      }`}
    >
      {children}
    </button>
  );
}

function SettingsCard({ settings, onSave }: { settings: AppSettings; onSave: (p: Partial<AppSettings>) => Promise<void> }) {
  const [upi, setUpi] = useState(settings.upi_id ?? '');
  const [payee, setPayee] = useState(settings.upi_payee_name ?? '');
  const [hours, setHours] = useState(settings.store_hours ?? '');
  const [fee, setFee] = useState(settings.delivery_fee != null ? String(settings.delivery_fee) : '');
  const [open, setOpen] = useState(settings.ordering_open);
  const [radius, setRadius] = useState(String(settings.delivery_radius_km ?? 25));
  const [shopPin, setShopPin] = useState(settings.store_lat != null ? `${settings.store_lat}, ${settings.store_lng}` : '');
  const [extra, setExtra] = useState((settings.delivery_extra_pincodes ?? []).join(', '));
  const hasArea = settings.delivery_radius_km != null;

  return (
    <div className="bg-white rounded-xl border border-emerald-200 p-4 space-y-3">
      <h2 className="font-semibold text-gray-900 flex items-center gap-2">
        <Settings className="w-4 h-4" /> Customer app settings
      </h2>
      {!settings.upi_id ? <p className="text-sm text-amber-700">Add the pharmacy&apos;s UPI ID so customers can pay from the app.</p> : null}
      <div className="grid sm:grid-cols-4 gap-2">
        <label className="text-xs text-gray-600">
          UPI ID
          <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okhdfcbank" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Payee name
          <input value={payee} onChange={(e) => setPayee(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Store hours (shown in app)
          <input value={hours} onChange={(e) => setHours(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Usual delivery fee
          <input type="number" min="0" value={fee} onChange={(e) => setFee(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
      </div>
      {hasArea ? (
        <div className="space-y-1">
          <div className="grid sm:grid-cols-3 gap-2">
            <label className="text-xs text-gray-600">
              Deliver within (km of the shop)
              <input type="number" min="1" max="100" value={radius} onChange={(e) => setRadius(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-gray-600">
              Shop location (latitude, longitude)
              <input value={shopPin} onChange={(e) => setShopPin(e.target.value)} placeholder="17.4374, 78.4487" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
            </label>
            <label className="text-xs text-gray-600">
              Extra pincodes to allow
              <input value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="501401, 502032" className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
            </label>
          </div>
          <p className="text-xs text-gray-500">
            Addresses with a map pin must be within this distance. Typed addresses without a pin are allowed if their pincode starts with
            {' '}{(settings.delivery_pincode_prefixes ?? ['500']).join(', ')} or is in the extra list.
          </p>
        </div>
      ) : null}
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          Accept new orders from the app
        </label>
        <button
          onClick={() => {
            const [lat, lng] = shopPin.split(',').map((x) => Number(x.trim()));
            onSave({
              upi_id: upi, upi_payee_name: payee, store_hours: hours, ordering_open: open, delivery_fee: fee === '' ? null : Number(fee),
              ...(hasArea
                ? {
                    delivery_radius_km: Number(radius),
                    store_lat: lat,
                    store_lng: lng,
                    delivery_extra_pincodes: extra.split(/[\s,]+/).filter(Boolean),
                  }
                : {}),
            });
          }}
          className="bg-emerald-600 text-white rounded-lg px-4 py-2 text-sm font-semibold"
        >
          Save
        </button>
      </div>
    </div>
  );
}
