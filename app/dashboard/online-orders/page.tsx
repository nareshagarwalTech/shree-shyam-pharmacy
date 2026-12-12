'use client';

import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import {
  Bike,
  CheckCircle,
  Clock,
  FileImage,
  IndianRupee,
  RefreshCw,
  Send,
  Settings,
  ShoppingBag,
  Ticket,
  Store,
  XCircle,
} from 'lucide-react';

import DashboardHeader from '@/components/DashboardHeader';
import PhoneLink from '@/components/PhoneLink';
import Toast from '@/components/Toast';
import { useAuth } from '@/components/AuthProvider';
import { couponDiscount } from '@/lib/offers';
import type { AppOrderStatus, AppOrderWithFiles, AppPaymentStatus, AppSettings } from '@/lib/supabase';

const STATUS_STYLE: Record<AppOrderStatus, { label: string; cls: string }> = {
  placed: { label: 'New — needs price', cls: 'bg-amber-100 text-amber-800' },
  quoted: { label: 'Price sent', cls: 'bg-blue-100 text-blue-800' },
  confirmed: { label: 'Confirmed', cls: 'bg-emerald-100 text-emerald-800' },
  ready: { label: 'Ready', cls: 'bg-emerald-100 text-emerald-800' },
  out_for_delivery: { label: 'Out for delivery', cls: 'bg-indigo-100 text-indigo-800' },
  completed: { label: 'Completed', cls: 'bg-gray-100 text-gray-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-100 text-red-700' },
};

const PAYMENT_STYLE: Record<AppPaymentStatus, { label: string; cls: string }> = {
  unpaid: { label: 'Unpaid', cls: 'text-gray-500' },
  claimed: { label: 'Customer says paid — verify', cls: 'text-amber-700 font-semibold' },
  paid: { label: 'Paid', cls: 'text-emerald-700 font-semibold' },
  refunded: { label: 'Refunded', cls: 'text-gray-500' },
};

type Patch = Partial<{
  status: AppOrderStatus;
  payment_status: AppPaymentStatus;
  quoted_amount: number | string | null;
  delivery_fee: number | string | null;
  staff_note: string | null;
  cancel_reason: string | null;
  discount_amount: number | string | null;
}>;

export default function OnlineOrdersPage() {
  const { token, logout } = useAuth();
  const [view, setView] = useState<'open' | 'all'>('open');
  const [orders, setOrders] = useState<AppOrderWithFiles[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const api = useCallback(
    async (method: 'GET' | 'PATCH', body?: unknown, query = '') => {
      const res = await fetch(`/api/online-orders${query}`, {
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
      const json = await api('GET', undefined, `?view=${view}`);
      setOrders(json.orders ?? []);
      setSettings(json.settings ?? null);
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not load orders', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [api, view]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const update = async (id: string, patch: Patch, success: string) => {
    try {
      const { order } = await api('PATCH', { id, ...patch });
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...order } : o)));
      setToast({ message: success, type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Update failed', type: 'error' });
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

  const newCount = orders.filter((o) => o.status === 'placed').length;
  const verifyCount = orders.filter((o) => o.payment_status === 'claimed').length;

  return (
    <div className="min-h-screen bg-gray-50">
      <DashboardHeader />
      <main className="max-w-5xl mx-auto px-4 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-emerald-600" /> Online Orders
            </h1>
            <p className="text-sm text-gray-500">
              Orders from the customer app. {newCount} need a price · {verifyCount} payments to verify
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-gray-200 p-0.5 text-sm">
              {(['open', 'all'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    setLoading(true);
                    setView(v);
                  }}
                  className={`px-3 py-1.5 rounded-md ${view === v ? 'bg-white shadow font-semibold' : 'text-gray-600'}`}>
                  {v === 'open' ? 'Open' : 'All'}
                </button>
              ))}
            </div>
            <button onClick={load} className="p-2 rounded-lg bg-white border hover:bg-gray-50" title="Refresh">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowSettings((s) => !s)}
              className="p-2 rounded-lg bg-white border hover:bg-gray-50"
              title="App settings">
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(showSettings || (settings && !settings.upi_id)) && settings ? (
          <SettingsCard settings={settings} onSave={saveSettings} />
        ) : null}

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="spinner" />
          </div>
        ) : orders.length === 0 ? (
          <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
            No {view === 'open' ? 'open ' : ''}online orders yet.
          </div>
        ) : (
          orders.map((o) => (
            <OrderCard key={o.id} order={o} onUpdate={update} discountCap={Number(settings?.max_discount_percent ?? 20)} />
          ))
        )}
      </main>
      {toast ? <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} /> : null}
    </div>
  );
}

function OrderCard({
  order,
  onUpdate,
  discountCap,
}: {
  order: AppOrderWithFiles;
  onUpdate: (id: string, patch: Patch, success: string) => Promise<void>;
  discountCap: number;
}) {
  const [amount, setAmount] = useState(order.quoted_amount?.toString() ?? '');
  const [fee, setFee] = useState(order.delivery_fee?.toString() ?? '0');
  const [note, setNote] = useState(order.staff_note ?? '');
  // Empty = give the full coupon discount for the amount entered.
  const [discount, setDiscount] = useState(
    order.coupon_code && order.quoted_amount != null ? Number(order.discount_amount ?? 0).toString() : '',
  );
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (patch: Patch, success: string) => {
    setBusy(true);
    await onUpdate(order.id, patch, success);
    setBusy(false);
  };

  const st = STATUS_STYLE[order.status];
  const pay = PAYMENT_STYLE[order.payment_status];
  const discountGiven = Number(order.discount_amount ?? 0);
  const total = order.quoted_amount != null
    ? Number(order.quoted_amount) - discountGiven + Number(order.delivery_fee ?? 0)
    : null;
  const maxDiscount = order.offer && amount !== '' ? couponDiscount(order.offer, Number(amount), discountCap) : 0;
  const closed = order.status === 'completed' || order.status === 'cancelled';
  const canQuote = order.status === 'placed' || order.status === 'quoted';

  return (
    <div className="bg-white rounded-xl border shadow-sm p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-gray-900">#{order.order_no}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
          </div>
          <div className="text-sm text-gray-700 mt-1">
            {order.contact_name || 'Customer'} ·{' '}
            {order.contact_phone ? <PhoneLink phone={order.contact_phone} compact /> : null}
          </div>
        </div>
        <div className="text-right text-xs text-gray-500 space-y-1">
          <div className="flex items-center gap-1 justify-end">
            <Clock className="w-3 h-3" /> {format(new Date(order.created_at), 'dd MMM yyyy, h:mm a')}
          </div>
          <div className="flex items-center gap-1 justify-end">
            {order.fulfilment === 'delivery' ? <Bike className="w-3 h-3" /> : <Store className="w-3 h-3" />}
            {order.fulfilment === 'delivery' ? 'Home delivery' : 'Store pickup'} · {order.payment_method === 'upi' ? 'UPI' : 'Cash'}
          </div>
        </div>
      </div>

      {order.items?.length ? (
        <ul className="text-sm bg-gray-50 rounded-lg p-3 space-y-1">
          {order.items.map((it, i) => (
            <li key={`${it.medicine_id ?? it.name}-${i}`} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{it.qty} × {it.name}</span>
              {it.pack_size ? <span className="text-gray-500">({it.pack_size})</span> : null}
              {it.rx_required ? (
                <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-semibold">Rx</span>
              ) : null}
              {it.unit_price != null ? (
                <span className="ml-auto inline-flex items-center text-gray-600">
                  <IndianRupee className="w-3 h-3" />
                  {(Number(it.unit_price) * it.qty).toFixed(2)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {order.items_text ? (
        <pre className="whitespace-pre-wrap font-sans text-sm bg-gray-50 rounded-lg p-3">{order.items_text}</pre>
      ) : null}
      {order.prescription_urls.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {order.prescription_urls.map((u, i) => (
            <a key={u} href={u} target="_blank" rel="noreferrer" className="block" title={`Prescription ${i + 1}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={`Prescription ${i + 1}`} className="w-24 h-32 object-cover rounded-lg border" />
            </a>
          ))}
        </div>
      ) : order.prescription_paths.length > 0 ? (
        <div className="text-xs text-gray-500 flex items-center gap-1">
          <FileImage className="w-3 h-3" /> {order.prescription_paths.length} file(s) — could not load preview
        </div>
      ) : null}
      {order.customer_note ? <p className="text-sm text-gray-600">Customer note: {order.customer_note}</p> : null}
      {order.delivery_address ? <p className="text-sm text-gray-600">Deliver to: {order.delivery_address}</p> : null}
      {order.coupon_code ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-lime-100 text-lime-900 font-semibold">
            <Ticket className="w-3.5 h-3.5" /> {order.coupon_code}
          </span>
          {order.offer ? <span className="text-gray-600">{order.offer.title}</span> : null}
          {discountGiven > 0 ? (
            <span className="inline-flex items-center text-emerald-700 font-semibold">
              − <IndianRupee className="w-3 h-3" />{discountGiven.toFixed(2)} discount
            </span>
          ) : null}
        </div>
      ) : null}

      {canQuote ? (
        <div className={`grid grid-cols-1 gap-2 items-end ${order.coupon_code ? 'sm:grid-cols-[1fr_1fr_1fr_2fr_auto]' : 'sm:grid-cols-[1fr_1fr_2fr_auto]'}`}>
          <label className="text-xs text-gray-600">
            Medicines amount
            <input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
          </label>
          {order.coupon_code ? (
            <label className="text-xs text-gray-600">
              Coupon discount {amount !== '' ? <span className="text-gray-400">(max {maxDiscount.toFixed(2)})</span> : null}
              <input type="number" min="0" step="0.01" value={discount} placeholder={amount !== '' ? maxDiscount.toFixed(2) : 'auto'}
                onChange={(e) => setDiscount(e.target.value)}
                className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
            </label>
          ) : null}
          <label className="text-xs text-gray-600">
            Delivery fee
            <input type="number" min="0" step="1" value={fee} onChange={(e) => setFee(e.target.value)}
              className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs text-gray-600">
            Note to customer (substitutions, out of stock…)
            <input value={note} onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
          </label>
          <button
            disabled={busy || amount === ''}
            onClick={() =>
              run(
                {
                  status: 'quoted',
                  quoted_amount: amount,
                  delivery_fee: fee || 0,
                  staff_note: note || null,
                  ...(order.coupon_code && discount !== '' ? { discount_amount: discount } : {}),
                },
                `Price sent for #${order.order_no}`,
              )
            }
            className="inline-flex items-center justify-center gap-1 bg-emerald-600 text-white rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50">
            <Send className="w-4 h-4" /> {order.status === 'quoted' ? 'Update price' : 'Send price'}
          </button>
        </div>
      ) : total != null ? (
        <div className="flex items-center gap-1 text-sm font-semibold">
          <IndianRupee className="w-4 h-4" /> {total.toFixed(2)}
          {order.staff_note ? <span className="font-normal text-gray-500 ml-2">· {order.staff_note}</span> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
        <span className={`text-sm ${pay.cls}`}>
          {pay.label}
          {order.upi_ref ? ` · UTR ${order.upi_ref}` : ''}
        </span>
        <div className="flex-1" />
        {order.payment_status !== 'paid' && total != null && !closed ? (
          <ActionButton busy={busy} onClick={() => run({ payment_status: 'paid' }, `#${order.order_no} marked paid`)}>
            <CheckCircle className="w-4 h-4" /> {order.payment_status === 'claimed' ? 'Verified — mark paid' : 'Mark paid'}
          </ActionButton>
        ) : null}
        {order.status === 'confirmed' && order.fulfilment === 'pickup' ? (
          <ActionButton busy={busy} onClick={() => run({ status: 'ready' }, `#${order.order_no} ready for pickup`)}>
            <Store className="w-4 h-4" /> Ready for pickup
          </ActionButton>
        ) : null}
        {order.status === 'confirmed' && order.fulfilment === 'delivery' ? (
          <ActionButton busy={busy} onClick={() => run({ status: 'out_for_delivery' }, `#${order.order_no} out for delivery`)}>
            <Bike className="w-4 h-4" /> Out for delivery
          </ActionButton>
        ) : null}
        {order.status === 'ready' || order.status === 'out_for_delivery' ? (
          <ActionButton busy={busy} onClick={() => run({ status: 'completed' }, `#${order.order_no} completed`)}>
            <CheckCircle className="w-4 h-4" /> Completed
          </ActionButton>
        ) : null}
        {!closed && !cancelling ? (
          <button onClick={() => setCancelling(true)} className="text-sm text-red-600 px-2 py-1.5 hover:underline">
            Cancel order
          </button>
        ) : null}
      </div>
      {cancelling ? (
        <div className="flex flex-wrap gap-2 items-center">
          <input
            autoFocus
            placeholder="Reason shown to customer (e.g. medicine not available)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="flex-1 min-w-[240px] border rounded-lg px-2 py-1.5 text-sm"
          />
          <ActionButton
            danger
            busy={busy}
            onClick={() => run({ status: 'cancelled', cancel_reason: reason || 'Cancelled by pharmacy' }, `#${order.order_no} cancelled`)}>
            <XCircle className="w-4 h-4" /> Confirm cancel
          </ActionButton>
          <button onClick={() => setCancelling(false)} className="text-sm text-gray-500 px-2">
            Keep order
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ActionButton({
  children,
  onClick,
  busy,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      disabled={busy}
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm font-semibold border disabled:opacity-50 ${
        danger ? 'border-red-300 text-red-700 hover:bg-red-50' : 'border-emerald-300 text-emerald-800 hover:bg-emerald-50'
      }`}>
      {children}
    </button>
  );
}

function SettingsCard({ settings, onSave }: { settings: AppSettings; onSave: (p: Partial<AppSettings>) => Promise<void> }) {
  const [upi, setUpi] = useState(settings.upi_id ?? '');
  const [payee, setPayee] = useState(settings.upi_payee_name ?? '');
  const [hours, setHours] = useState(settings.store_hours ?? '');
  const [open, setOpen] = useState(settings.ordering_open);

  return (
    <div className="bg-white rounded-xl border border-emerald-200 p-4 space-y-3">
      <h2 className="font-semibold text-gray-900 flex items-center gap-2">
        <Settings className="w-4 h-4" /> Customer app settings
      </h2>
      {!settings.upi_id ? (
        <p className="text-sm text-amber-700">Add the pharmacy&apos;s UPI ID so customers can pay from the app.</p>
      ) : null}
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="text-xs text-gray-600">
          UPI ID
          <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="name@okhdfcbank"
            className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Payee name
          <input value={payee} onChange={(e) => setPayee(e.target.value)}
            className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-gray-600">
          Store hours (shown in app)
          <input value={hours} onChange={(e) => setHours(e.target.value)}
            className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm" />
        </label>
      </div>
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
          Accept new orders from the app
        </label>
        <button
          onClick={() => onSave({ upi_id: upi, upi_payee_name: payee, store_hours: hours, ordering_open: open })}
          className="bg-emerald-600 text-white rounded-lg px-4 py-2 text-sm font-semibold">
          Save
        </button>
      </div>
    </div>
  );
}
