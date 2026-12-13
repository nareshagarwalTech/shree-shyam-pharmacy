'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Check,
  Receipt,
  Coins,
  Gift,
  History,
  IndianRupee,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Ticket,
  Undo2,
  UserCog,
  Users,
  X,
} from 'lucide-react';

import Toast from '@/components/Toast';
import { useManagerAuth } from '@/components/ManagerAuthProvider';
import type {
  AppPointsCustomer,
  AppPointsHistoryRow,
  AppPointsRedemption,
  AppPointsSummary,
  AppReceiptClaim,
} from '@/lib/supabase';

type Tab = 'receipts' | 'customers' | 'redemptions' | 'adjustments';

interface ReceiptSettings {
  receipts_enabled: boolean;
  receipt_max_age_days: number;
  points_per_rupee: number;
}

interface OrderRef {
  id: string;
  order_no: number;
  status: string;
  created_at: string;
}

interface Detail {
  customer: AppPointsCustomer;
  history: AppPointsHistoryRow[];
  redemptions: AppPointsRedemption[];
  orders: OrderRef[];
}

const NAME_KEY = 'manager.pointsAdjustedBy';
const DATE_TIME = 'dd MMM yyyy, h:mm a';

const KIND_STYLE: Record<AppPointsHistoryRow['kind'], { label: string; cls: string }> = {
  earn: { label: 'Earned', cls: 'bg-lime-100 text-lime-900' },
  referral: { label: 'Invite', cls: 'bg-violet-100 text-violet-800' },
  redeem: { label: 'Swapped', cls: 'bg-blue-100 text-blue-800' },
  reverse: { label: 'Taken back', cls: 'bg-gray-100 text-gray-700' },
  adjust: { label: 'Manual', cls: 'bg-amber-100 text-amber-900' },
};

const REDEEM_STYLE: Record<AppPointsRedemption['status'], string> = {
  unused: 'bg-lime-100 text-lime-900',
  used: 'bg-blue-100 text-blue-800',
  expired: 'bg-gray-100 text-gray-600',
  refunded: 'bg-amber-100 text-amber-900',
};

const pts = (n: number) => n.toLocaleString('en-IN');
const who = (c: { name: string | null; phone: string }) => c.name || `+${c.phone}`;

function describe(h: AppPointsHistoryRow): string {
  if (h.kind === 'referral') return h.note === 'welcome' ? 'Welcome bonus (joined with an invite)' : `Invited ${h.note || 'a friend'}`;
  if (h.kind === 'reverse' && h.note === 'referral') return 'Invite bonus taken back';
  if (h.bill_no) return h.points > 0 ? `Shop bill ${h.bill_no}` : `Shop bill ${h.bill_no} changed`;
  if (h.kind === 'earn') return `Order #${h.order_no ?? ''}`;
  if (h.kind === 'redeem') return `${h.note ?? 'Reward'}${h.reward_code ? ` · ${h.reward_code}` : ''}`;
  if (h.kind === 'reverse') return `Order #${h.order_no ?? ''} returned or cancelled`;
  if (h.reward_code) return `Refund of ${h.reward_code}: ${h.admin_reason ?? ''}`;
  return h.admin_reason ?? 'Manual change';
}

function Stat({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Coins }) {
  return (
    <div className="bg-white rounded-xl border p-4">
      <div className="flex items-center gap-2 text-xs text-gray-500"><Icon className="w-4 h-4" />{label}</div>
      <div className="text-2xl font-bold text-gray-900 mt-1">{value}</div>
    </div>
  );
}

export default function PointsTrackerPage() {
  const { token, logout } = useManagerAuth();
  const [tab, setTab] = useState<Tab>('customers');
  const [summary, setSummary] = useState<AppPointsSummary | null>(null);
  const [customers, setCustomers] = useState<AppPointsCustomer[]>([]);
  const [redemptions, setRedemptions] = useState<AppPointsRedemption[]>([]);
  const [adjustments, setAdjustments] = useState<AppPointsHistoryRow[]>([]);
  const [receipts, setReceipts] = useState<AppReceiptClaim[]>([]);
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings | null>(null);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [redeemFilter, setRedeemFilter] = useState<'all' | AppPointsRedemption['status']>('all');
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const api = useCallback(
    async (method: 'GET' | 'POST', params = '', body?: unknown) => {
      const res = await fetch(`/api/points${params}`, {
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

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (query.trim()) p.set('q', query.trim());
      if (showAll) p.set('all', '1');
      const json = await api('GET', p.toString() ? `?${p}` : '');
      setSummary(json.summary ?? null);
      setCustomers(json.customers ?? []);
      setRedemptions(json.redemptions ?? []);
      setAdjustments(json.adjustments ?? []);
      setReceipts(json.receipts ?? []);
      setReceiptSettings(json.receipt_settings ?? null);
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not load points', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [api, query, showAll]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const openCustomer = useCallback(
    async (userId: string) => {
      try {
        setDetail(await api('GET', `?user=${userId}`));
      } catch (e) {
        setToast({ message: e instanceof Error ? e.message : 'Could not load customer', type: 'error' });
      }
    },
    [api],
  );

  const afterChange = useCallback(
    async (message: string, userId?: string) => {
      setToast({ message, type: 'success' });
      await load();
      if (userId) await openCustomer(userId);
    },
    [load, openCustomer],
  );

  const pendingReceipts = receipts.filter((r) => r.status === 'pending').length;

  const saveReceiptSettings = async (patch: Partial<ReceiptSettings>) => {
    try {
      const json = await api('POST', '', { action: 'settings', ...patch });
      setReceiptSettings(json.receipt_settings ?? null);
      setToast({ message: 'Saved', type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save', type: 'error' });
    }
  };

  const shownRedemptions = redemptions.filter((r) => redeemFilter === 'all' || r.status === redeemFilter);

  return (
    <div className="min-h-screen bg-gradient-to-br from-lime-50/50 via-white to-emerald-50/40">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center gap-3">
          <Link href="/manager" className="p-2 -ml-2 rounded-lg hover:bg-gray-100 text-gray-600" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="flex-1">
            <div className="text-xs uppercase tracking-wider text-lime-700 font-semibold">Manager · Kit app</div>
            <h1 className="font-display font-bold text-gray-900 flex items-center gap-2">
              <Coins className="w-5 h-5 text-lime-600" /> Points tracker
            </h1>
          </div>
          <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat icon={Users} label="Members" value={summary ? pts(summary.members) : '–'} />
          <Stat icon={Coins} label="Points given" value={summary ? pts(summary.issued) : '–'} />
          <Stat icon={Ticket} label="Points swapped" value={summary ? pts(summary.redeemed) : '–'} />
          <Stat icon={Gift} label="Unspent now" value={summary ? pts(summary.outstanding) : '–'} />
        </div>

        <div className="flex gap-1 bg-white border rounded-xl p-1 w-fit text-sm">
          {([
            ['receipts', `Receipts${pendingReceipts ? ` (${pendingReceipts} to check)` : ''}`],
            ['customers', 'Customers'],
            ['redemptions', `Redemptions (${redemptions.length})`],
            ['adjustments', `Manual changes (${adjustments.length})`],
          ] as [Tab, string][]).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`px-3 py-1.5 rounded-lg font-semibold ${tab === k ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'receipts' && (
          <ReceiptsTab
            rows={receipts}
            settings={receiptSettings}
            onSettings={saveReceiptSettings}
            api={api}
            onCustomer={openCustomer}
            onDone={(m) => afterChange(m)}
            onError={(m) => setToast({ message: m, type: 'error' })}
          />
        )}

        {tab === 'customers' && (
          <div className="bg-white rounded-xl border">
            <div className="p-3 border-b flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[220px] border rounded-lg px-3 py-2">
                <Search className="w-4 h-4 text-gray-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or phone"
                  className="flex-1 outline-none text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-600">
                <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
                Include customers with no points yet
              </label>
            </div>
            {loading ? (
              <div className="p-6 text-sm text-gray-500">Loading…</div>
            ) : customers.length === 0 ? (
              <div className="p-6 text-sm text-gray-500">No customers found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs text-gray-500 bg-gray-50">
                    <tr>
                      <th className="text-left font-medium px-3 py-2">Customer</th>
                      <th className="text-right font-medium px-3 py-2">Balance</th>
                      <th className="text-right font-medium px-3 py-2">Earned</th>
                      <th className="text-right font-medium px-3 py-2">Invites</th>
                      <th className="text-right font-medium px-3 py-2">Swapped</th>
                      <th className="text-right font-medium px-3 py-2">Manual</th>
                      <th className="text-left font-medium px-3 py-2">Last activity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => (
                      <tr
                        key={c.user_id}
                        onClick={() => openCustomer(c.user_id)}
                        className="border-t hover:bg-lime-50/50 cursor-pointer"
                      >
                        <td className="px-3 py-2">
                          <div className="font-semibold text-gray-900">{c.name || '—'}</div>
                          <div className="text-xs text-gray-500">+{c.phone}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-bold">
                          {pts(c.balance)}
                          {c.expiring_soon > 0 && (
                            <div className="text-[11px] font-normal text-amber-700">{pts(c.expiring_soon)} expire in 30 days</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">{pts(c.earned)}</td>
                        <td className="px-3 py-2 text-right">{pts(c.referral)}</td>
                        <td className="px-3 py-2 text-right">{pts(c.redeemed)}</td>
                        <td className={`px-3 py-2 text-right ${c.adjusted ? 'text-amber-800' : 'text-gray-400'}`}>
                          {c.adjusted > 0 ? '+' : ''}{pts(c.adjusted)}
                        </td>
                        <td className="px-3 py-2 text-gray-500">
                          {c.last_activity ? format(new Date(c.last_activity), 'dd MMM yyyy') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'redemptions' && (
          <div className="bg-white rounded-xl border">
            <div className="p-3 border-b flex flex-wrap gap-2 text-sm">
              {(['all', 'unused', 'used', 'expired', 'refunded'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setRedeemFilter(s)}
                  className={`px-3 py-1 rounded-full border capitalize ${redeemFilter === s ? 'bg-gray-900 text-white border-gray-900' : 'text-gray-600'}`}
                >
                  {s}
                </button>
              ))}
            </div>
            <RedemptionTable
              rows={shownRedemptions}
              onCustomer={openCustomer}
              onRefunded={(m, uid) => afterChange(m, uid)}
              api={api}
              onError={(m) => setToast({ message: m, type: 'error' })}
              showCustomer
            />
          </div>
        )}

        {tab === 'adjustments' && (
          <div className="bg-white rounded-xl border">
            {adjustments.length === 0 ? (
              <div className="p-6 text-sm text-gray-500">No manual changes yet.</div>
            ) : (
              <ul className="divide-y">
                {adjustments.map((a) => (
                  <li key={a.id} className="p-3 flex items-start gap-3 text-sm">
                    <span className={`font-bold w-20 text-right ${a.points > 0 ? 'text-lime-700' : 'text-red-700'}`}>
                      {a.points > 0 ? '+' : ''}{pts(a.points)}
                    </span>
                    <div className="flex-1">
                      <button onClick={() => openCustomer(a.user_id)} className="font-semibold text-gray-900 hover:underline">
                        {who(a)}
                      </button>
                      <div className="text-gray-700">{a.admin_reason}</div>
                      {a.note && <div className="text-xs text-gray-500">Customer sees: “{a.note}”</div>}
                    </div>
                    <div className="text-right text-xs text-gray-500">
                      <div className="font-medium text-gray-700">{a.adjusted_by}</div>
                      {format(new Date(a.created_at), DATE_TIME)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </main>

      {detail && (
        <CustomerPanel
          detail={detail}
          api={api}
          onClose={() => setDetail(null)}
          onChanged={(m) => afterChange(m, detail.customer.user_id)}
          onCustomer={openCustomer}
          onError={(m) => setToast({ message: m, type: 'error' })}
        />
      )}

      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}

type Api = (method: 'GET' | 'POST', params?: string, body?: unknown) => Promise<any>;

/** The name the manager typed last time, so they don't retype it for every change. */
function useAdjusterName(): [string, (v: string) => void] {
  const [name, setName] = useState('');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from localStorage after mount
    setName(localStorage.getItem(NAME_KEY) ?? '');
  }, []);
  return [
    name,
    (v: string) => {
      setName(v);
      localStorage.setItem(NAME_KEY, v);
    },
  ];
}

function RedemptionTable({
  rows,
  showCustomer,
  onCustomer,
  onRefunded,
  onError,
  api,
}: {
  rows: AppPointsRedemption[];
  showCustomer?: boolean;
  onCustomer: (id: string) => void;
  onRefunded: (message: string, userId: string) => void;
  onError: (message: string) => void;
  api: Api;
}) {
  const [refunding, setRefunding] = useState<AppPointsRedemption | null>(null);
  if (rows.length === 0) return <div className="p-6 text-sm text-gray-500">No reward swaps yet.</div>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-gray-500 bg-gray-50">
            <tr>
              {showCustomer && <th className="text-left font-medium px-3 py-2">Customer</th>}
              <th className="text-left font-medium px-3 py-2">Reward</th>
              <th className="text-right font-medium px-3 py-2">Points</th>
              <th className="text-left font-medium px-3 py-2">Status</th>
              <th className="text-left font-medium px-3 py-2">Swapped on</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t align-top">
                {showCustomer && (
                  <td className="px-3 py-2">
                    <button onClick={() => onCustomer(r.user_id)} className="font-semibold text-gray-900 hover:underline text-left">
                      {who(r)}
                    </button>
                    <div className="text-xs text-gray-500">+{r.phone}</div>
                  </td>
                )}
                <td className="px-3 py-2">
                  <div className="font-medium">{r.reward_title ?? 'Reward'}</div>
                  <div className="text-xs font-mono text-gray-500">{r.code}</div>
                </td>
                <td className="px-3 py-2 text-right font-semibold">{pts(r.points_spent)}</td>
                <td className="px-3 py-2">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${REDEEM_STYLE[r.status]}`}>{r.status}</span>
                  <div className="text-xs text-gray-500 mt-1">
                    {r.status === 'used' && r.order_no ? `Order #${r.order_no}` : null}
                    {r.status === 'unused' ? `Until ${format(new Date(r.expires_at), 'dd MMM yyyy')}` : null}
                    {r.status === 'refunded' && r.refunded_at ? `By ${r.refunded_by}, ${format(new Date(r.refunded_at), 'dd MMM')}` : null}
                  </div>
                </td>
                <td className="px-3 py-2 text-gray-500">{format(new Date(r.created_at), 'dd MMM yyyy')}</td>
                <td className="px-3 py-2 text-right">
                  {(r.status === 'unused' || r.status === 'expired') && (
                    <button
                      onClick={() => setRefunding(r)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 border border-amber-300 rounded-lg px-2 py-1 hover:bg-amber-50"
                    >
                      <Undo2 className="w-3.5 h-3.5" /> Refund points
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {refunding && (
        <RefundDialog
          row={refunding}
          api={api}
          onClose={() => setRefunding(null)}
          onDone={(m) => {
            const uid = refunding.user_id;
            setRefunding(null);
            onRefunded(m, uid);
          }}
          onError={onError}
        />
      )}
    </>
  );
}

function RefundDialog({
  row,
  api,
  onClose,
  onDone,
  onError,
}: {
  row: AppPointsRedemption;
  api: Api;
  onClose: () => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [by, setBy] = useAdjusterName();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await api('POST', '', { action: 'refund', code_id: row.id, reason, by });
      onDone(`${pts(row.points_spent)} points given back to ${who(row)}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not refund');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title="Refund reward points" onClose={onClose}>
      <p className="text-sm text-gray-600">
        Code <span className="font-mono">{row.code}</span> ({row.reward_title}) stops working and{' '}
        <b>{pts(row.points_spent)} points</b> go back to {who(row)}.
      </p>
      <Field label="Reason (kept in the log)">
        <input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full border rounded-lg px-3 py-2"
          placeholder="e.g. Code did not apply at checkout" />
      </Field>
      <Field label="Your name">
        <input value={by} onChange={(e) => setBy(e.target.value)} className="w-full border rounded-lg px-3 py-2" />
      </Field>
      <div className="flex justify-end gap-2 pt-2">
        <button onClick={onClose} className="px-3 py-2 rounded-lg text-sm text-gray-600">Cancel</button>
        <button
          onClick={save}
          disabled={saving || reason.trim().length < 3 || !by.trim()}
          className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm font-semibold disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Refund points'}
        </button>
      </div>
    </Modal>
  );
}

function CustomerPanel({
  detail,
  api,
  onClose,
  onChanged,
  onCustomer,
  onError,
}: {
  detail: Detail;
  api: Api;
  onClose: () => void;
  onChanged: (message: string) => void;
  onCustomer: (id: string) => void;
  onError: (message: string) => void;
}) {
  const c = detail.customer;
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [orderId, setOrderId] = useState('');
  const [by, setBy] = useAdjusterName();
  const [saving, setSaving] = useState(false);

  const n = Math.floor(Number(amount));
  const valid = n > 0 && reason.trim().length >= 3 && by.trim() !== '' && (mode === 'add' || n <= c.balance);

  const save = async () => {
    setSaving(true);
    try {
      await api('POST', '', {
        action: 'adjust',
        user_id: c.user_id,
        points: mode === 'add' ? n : -n,
        reason,
        by,
        note: note || null,
        order_id: orderId || null,
      });
      setAmount('');
      setReason('');
      setNote('');
      setOrderId('');
      onChanged(`${mode === 'add' ? 'Added' : 'Took away'} ${pts(n)} points for ${who(c)}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div className="w-full max-w-xl bg-white h-full overflow-y-auto shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b px-5 py-3 flex items-center gap-3">
          <div className="flex-1">
            <div className="font-bold text-gray-900">{c.name || 'No name yet'}</div>
            <div className="text-xs text-gray-500">+{c.phone} · joined {format(new Date(c.joined_at), 'dd MMM yyyy')}</div>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 space-y-5">
          <div className="rounded-xl bg-gray-900 text-white p-4 flex items-end justify-between">
            <div>
              <div className="text-xs text-lime-300 uppercase tracking-wider">Balance</div>
              <div className="text-3xl font-bold">{pts(c.balance)}</div>
              {c.expiring_soon > 0 && <div className="text-xs text-amber-300">{pts(c.expiring_soon)} expire in the next 30 days</div>}
            </div>
            <div className="text-xs text-gray-300 text-right space-y-0.5">
              <div>Earned {pts(c.earned)}</div>
              <div>Invites {pts(c.referral)}</div>
              <div>Swapped {pts(c.redeemed)}</div>
              <div>Manual {c.adjusted > 0 ? '+' : ''}{pts(c.adjusted)}</div>
              {c.expired > 0 && <div>Expired {pts(c.expired)}</div>}
            </div>
          </div>

          <section className="border rounded-xl p-4 space-y-3">
            <div className="font-semibold text-gray-900 flex items-center gap-2"><UserCog className="w-4 h-4" /> Fix points by hand</div>
            <div className="flex gap-2">
              <button
                onClick={() => setMode('add')}
                className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-sm font-semibold ${mode === 'add' ? 'bg-lime-100 border-lime-400 text-lime-900' : 'text-gray-600'}`}
              >
                <Plus className="w-4 h-4" /> Add points
              </button>
              <button
                onClick={() => setMode('remove')}
                className={`flex-1 inline-flex items-center justify-center gap-1 rounded-lg border px-3 py-2 text-sm font-semibold ${mode === 'remove' ? 'bg-red-50 border-red-300 text-red-800' : 'text-gray-600'}`}
              >
                <Minus className="w-4 h-4" /> Take away
              </button>
            </div>
            <Field label="Points">
              <input
                type="number" min="1" step="1" value={amount} onChange={(e) => setAmount(e.target.value)}
                className="w-full border rounded-lg px-3 py-2"
              />
              {mode === 'remove' && n > c.balance && (
                <div className="text-xs text-red-700 mt-1">They only have {pts(c.balance)} points.</div>
              )}
            </Field>
            <Field label="Reason (kept in the log, not shown to the customer)">
              <input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full border rounded-lg px-3 py-2"
                placeholder="e.g. Points missing for bill 4411" />
            </Field>
            <Field label="Line the customer sees in the app (optional)">
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120}
                className="w-full border rounded-lg px-3 py-2" placeholder="e.g. Sorry for the trouble" />
            </Field>
            {detail.orders.length > 0 && (
              <Field label="About an order (optional)">
                <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className="w-full border rounded-lg px-3 py-2">
                  <option value="">None</option>
                  {detail.orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      #{o.order_no} · {o.status.replace(/_/g, ' ')} · {format(new Date(o.created_at), 'dd MMM')}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Your name">
              <input value={by} onChange={(e) => setBy(e.target.value)} className="w-full border rounded-lg px-3 py-2" />
            </Field>
            <button
              onClick={save}
              disabled={!valid || saving}
              className="w-full rounded-lg bg-gray-900 text-white py-2.5 text-sm font-semibold disabled:opacity-40"
            >
              {saving ? 'Saving…' : mode === 'add' ? `Add ${n > 0 ? pts(n) : ''} points` : `Take away ${n > 0 ? pts(n) : ''} points`}
            </button>
            <p className="text-xs text-gray-500">
              Added points expire like earned points. Taking away uses the points that expire first. Every change is
              logged with your name and the time and can&apos;t be edited; to undo one, make the opposite change.
            </p>
          </section>

          <section>
            <div className="font-semibold text-gray-900 mb-2 flex items-center gap-2"><Ticket className="w-4 h-4" /> Reward swaps</div>
            <div className="border rounded-xl">
              <RedemptionTable
                rows={detail.redemptions}
                api={api}
                onCustomer={onCustomer}
                onRefunded={(m) => onChanged(m)}
                onError={onError}
              />
            </div>
          </section>

          <section>
            <div className="font-semibold text-gray-900 mb-2 flex items-center gap-2"><History className="w-4 h-4" /> History</div>
            {detail.history.length === 0 ? (
              <div className="text-sm text-gray-500">No points yet.</div>
            ) : (
              <ul className="border rounded-xl divide-y">
                {detail.history.map((h) => (
                  <li key={h.id} className="p-3 flex items-start gap-3 text-sm">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${KIND_STYLE[h.kind].cls}`}>{KIND_STYLE[h.kind].label}</span>
                    <div className="flex-1">
                      <div className="text-gray-900">{describe(h)}</div>
                      {h.kind === 'adjust' && (
                        <div className="text-xs text-gray-500">
                          By {h.adjusted_by}{h.order_no ? ` · order #${h.order_no}` : ''}{h.note ? ` · customer sees “${h.note}”` : ''}
                        </div>
                      )}
                      <div className="text-xs text-gray-400">{format(new Date(h.created_at), DATE_TIME)}</div>
                    </div>
                    <span className={`font-bold ${h.points > 0 ? 'text-lime-700' : 'text-gray-600'}`}>
                      {h.points > 0 ? '+' : ''}{pts(h.points)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-gray-600">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-gray-900">{title}</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-gray-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ReceiptsTab({
  rows,
  settings,
  onSettings,
  api,
  onCustomer,
  onDone,
  onError,
}: {
  rows: AppReceiptClaim[];
  settings: ReceiptSettings | null;
  onSettings: (patch: Partial<ReceiptSettings>) => void;
  api: Api;
  onCustomer: (id: string) => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [show, setShow] = useState<'pending' | 'done'>('pending');
  const shown = rows.filter((r) => (show === 'pending' ? r.status === 'pending' : r.status !== 'pending'));
  if (!settings) {
    return <div className="bg-white rounded-xl border p-6 text-sm text-gray-500">Receipts need database update 042 first.</div>;
  }
  return (
    <div className="space-y-3">
      <div className="bg-white rounded-xl border p-4 flex flex-wrap items-center gap-3 text-sm">
        <Receipt className="w-5 h-5 text-amber-600" />
        <div className="flex-1 min-w-[240px]">
          <div className="font-semibold text-gray-900">Shop receipts</div>
          <div className="text-gray-500">
            Customers upload a photo of a shop bill that didn&apos;t earn points. Check it against the bill, then approve or reject.
            {' '}{`Bills older than ${settings.receipt_max_age_days} days can't be sent.`}
          </div>
        </div>
        <label className="flex items-center gap-2">
          Oldest bill (days)
          <input
            type="number" min="1" max="365" defaultValue={settings.receipt_max_age_days}
            onBlur={(e) => Number(e.target.value) !== settings.receipt_max_age_days && onSettings({ receipt_max_age_days: Number(e.target.value) })}
            className="w-20 border rounded-lg px-2 py-1.5"
          />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={settings.receipts_enabled} onChange={(e) => onSettings({ receipts_enabled: e.target.checked })} />
          On
        </label>
      </div>
      <div className="flex gap-2 text-sm">
        {(['pending', 'done'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setShow(k)}
            className={`px-3 py-1 rounded-full border ${show === k ? 'bg-gray-900 text-white border-gray-900' : 'text-gray-600 bg-white'}`}
          >
            {k === 'pending' ? 'To check' : 'Checked'}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="bg-white rounded-xl border p-6 text-sm text-gray-500">
          {show === 'pending' ? 'No receipts waiting.' : 'No checked receipts yet.'}
        </div>
      ) : (
        shown.map((r) => (
          <ReceiptCard key={r.id} r={r} rate={settings.points_per_rupee} api={api} onCustomer={onCustomer} onDone={onDone} onError={onError} />
        ))
      )}
    </div>
  );
}

function ReceiptCard({
  r,
  rate,
  api,
  onCustomer,
  onDone,
  onError,
}: {
  r: AppReceiptClaim;
  rate: number;
  api: Api;
  onCustomer: (id: string) => void;
  onDone: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [by, setBy] = useAdjusterName();
  const [mode, setMode] = useState<'idle' | 'reject'>('idle');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(String(r.amount));
  const [saving, setSaving] = useState(false);
  const pending = r.status === 'pending';
  const matchTaken = r.match_points_owner != null && r.match_points_owner !== r.user_id;
  const canLink = pending && r.match_sale_id != null && !matchTaken;
  const amountDiffers = r.match_amount != null && Math.abs(Number(r.match_amount) - Number(r.amount)) > 2;

  const review = async (approve: boolean, link: boolean) => {
    setSaving(true);
    try {
      const json = await api('POST', '', {
        action: 'review',
        receipt_id: r.id,
        approve,
        by,
        reason: approve ? null : reason,
        sale_id: approve && link ? r.match_sale_id : null,
        amount: approve && !link ? Number(amount) : null,
      });
      const pts = json?.receipt?.points;
      onDone(approve ? `Approved: ${pts != null ? `${Number(pts).toLocaleString('en-IN')} points` : 'points'} for ${who(r)}` : `Rejected receipt ${r.bill_no}`);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border p-4 flex flex-col sm:flex-row gap-4 text-sm">
      <div className="flex gap-2 sm:w-48 shrink-0">
        {r.photo_urls.length === 0 ? (
          <div className="w-full h-40 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-xs">No photo</div>
        ) : (
          r.photo_urls.map((u, i) => (
            <a key={i} href={u} target="_blank" rel="noreferrer" className="block flex-1">
              {/* eslint-disable-next-line @next/next/no-img-element -- signed storage URL */}
              <img src={u} alt={`Receipt ${r.bill_no}`} className="w-full h-40 object-cover rounded-lg border" />
            </a>
          ))
        )}
      </div>
      <div className="flex-1 space-y-2">
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex-1">
            <button onClick={() => onCustomer(r.user_id)} className="font-semibold text-gray-900 hover:underline">{who(r)}</button>
            <div className="text-xs text-gray-500">+{r.phone} · sent {format(new Date(r.created_at), DATE_TIME)}</div>
          </div>
          {!pending && (
            <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${r.status === 'approved' ? 'bg-lime-100 text-lime-900' : 'bg-red-50 text-red-800'}`}>
              {r.status === 'approved' ? `Approved · +${Number(r.points ?? 0).toLocaleString('en-IN')}` : 'Rejected'}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div><div className="text-xs text-gray-500">Bill no.</div><div className="font-mono font-semibold">{r.bill_no}</div></div>
          <div><div className="text-xs text-gray-500">Date</div><div className="font-semibold">{format(new Date(r.bill_date), 'dd MMM yyyy')}</div></div>
          <div>
            <div className="text-xs text-gray-500">Amount</div>
            <div className="font-semibold inline-flex items-center"><IndianRupee className="w-3 h-3" />{Number(r.amount).toLocaleString('en-IN')}</div>
          </div>
        </div>

        {pending && (
          r.match_sale_id ? (
            <div className={`rounded-lg p-2 text-xs ${matchTaken ? 'bg-red-50 text-red-800' : amountDiffers ? 'bg-amber-50 text-amber-900' : 'bg-lime-50 text-lime-900'}`}>
              {r.match_by_number ? 'Shop bill found' : 'Possible shop bill (same day and amount)'}:{' '}
              <b>{r.match_bill_no}</b> · {r.match_date ? format(new Date(r.match_date), 'dd MMM yyyy') : ''} ·{' '}
              <span className="inline-flex items-center"><IndianRupee className="w-3 h-3" />{Number(r.match_amount).toLocaleString('en-IN')}</span>
              {r.match_phone ? ` · phone on bill ${r.match_phone}` : ''}
              {matchTaken && ' · already gave points to another customer'}
              {!matchTaken && amountDiffers && ' · amount differs from the receipt'}
            </div>
          ) : (
            <div className="rounded-lg p-2 text-xs bg-gray-50 text-gray-600">
              No shop bill with this number in the billing data yet. Check the photo, then approve with the amount you confirm.
            </div>
          )
        )}
        {r.status === 'rejected' && <div className="text-xs text-red-800">Reason: {r.reject_reason}</div>}
        {!pending && r.reviewed_by && (
          <div className="text-xs text-gray-500">By {r.reviewed_by}, {r.reviewed_at ? format(new Date(r.reviewed_at), DATE_TIME) : ''}</div>
        )}

        {pending && (
          <div className="space-y-2 pt-1">
            {mode === 'reject' ? (
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? The customer sees this"
                className="w-full border rounded-lg px-3 py-2" />
            ) : !canLink ? (
              <label className="flex items-center gap-2 text-xs text-gray-600">
                Amount to give points on
                <input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-28 border rounded-lg px-2 py-1.5 text-sm" />
                <span>= {Math.floor(Number(amount || 0) * rate).toLocaleString('en-IN')} points</span>
              </label>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <input value={by} onChange={(e) => setBy(e.target.value)} placeholder="Your name" className="w-36 border rounded-lg px-3 py-1.5" />
              {mode === 'reject' ? (
                <>
                  <button onClick={() => setMode('idle')} className="px-3 py-1.5 rounded-lg text-gray-600">Back</button>
                  <button
                    onClick={() => review(false, false)} disabled={saving || reason.trim().length < 3 || !by.trim()}
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold disabled:opacity-40"
                  >
                    Reject
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => review(true, canLink)} disabled={saving || !by.trim() || (!canLink && !(Number(amount) > 0))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-900 text-white font-semibold disabled:opacity-40"
                  >
                    <Check className="w-4 h-4" /> {canLink ? `Approve with bill ${r.match_bill_no}` : 'Approve'}
                  </button>
                  <button onClick={() => setMode('reject')} className="px-3 py-1.5 rounded-lg border text-red-700 font-semibold">Reject</button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
