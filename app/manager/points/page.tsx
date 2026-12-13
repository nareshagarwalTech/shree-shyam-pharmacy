'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Coins,
  Gift,
  History,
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
} from '@/lib/supabase';

type Tab = 'customers' | 'redemptions' | 'adjustments';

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

type Api = (method: 'GET' | 'POST', params?: string, body?: unknown) => Promise<{ entry?: unknown }>;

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
