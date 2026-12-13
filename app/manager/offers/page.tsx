'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  Coins,
  Gift,
  IndianRupee,
  Pause,
  Pencil,
  Percent,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Users,
  X,
} from 'lucide-react';

import Toast from '@/components/Toast';
import { useManagerAuth } from '@/components/ManagerAuthProvider';
import { COUPON_CODE_RE, couponDiscount } from '@/lib/offers';
import type { AppDiscountType, AppOfferWithStats, AppPointsSummary, AppReferralSummary } from '@/lib/supabase';

interface Group {
  id: string;
  name: string;
}

type Phase = 'live' | 'scheduled' | 'ended' | 'paused';

function phaseOf(o: AppOfferWithStats, now: number): Phase {
  if (!o.is_active) return 'paused';
  if (new Date(o.valid_from).getTime() > now) return 'scheduled';
  if (o.valid_to && new Date(o.valid_to).getTime() <= now) return 'ended';
  if (o.total_limit != null && (o.points_cost != null ? o.swapped : o.uses) >= o.total_limit) return 'ended';
  return 'live';
}

const PHASE_STYLE: Record<Phase, { label: string; cls: string }> = {
  live: { label: 'Live', cls: 'bg-lime-100 text-lime-900' },
  scheduled: { label: 'Scheduled', cls: 'bg-blue-100 text-blue-800' },
  ended: { label: 'Ended', cls: 'bg-gray-100 text-gray-600' },
  paused: { label: 'Paused', cls: 'bg-amber-100 text-amber-800' },
};

/** Form state: strings for inputs, converted on save. */
interface Draft {
  id?: string;
  title: string;
  message: string;
  image_url: string;
  code: string;
  discount_type: AppDiscountType;
  discount_value: string;
  max_discount: string;
  min_order: string;
  valid_from: string; // yyyy-MM-ddTHH:mm (local)
  valid_to: string;
  per_customer_limit: string;
  total_limit: string;
  first_order_only: boolean;
  audience_group_id: string;
  push_enabled: boolean;
  /** Already pushed: the box is shown ticked and locked. */
  pushed: boolean;
  /** A loyalty reward: bought with points, no shared code. */
  reward: boolean;
  points_cost: string;
}

interface PointsSettings {
  points_enabled: boolean;
  points_per_rupee: number;
  points_expiry_days: number;
  points_counter_bills: boolean;
}

const toLocalInput = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : '');

function emptyDraft(): Draft {
  return {
    title: '',
    message: '',
    image_url: '',
    code: '',
    discount_type: 'percent',
    discount_value: '10',
    max_discount: '',
    min_order: '0',
    valid_from: toLocalInput(new Date().toISOString()),
    valid_to: '',
    per_customer_limit: '1',
    total_limit: '',
    first_order_only: false,
    audience_group_id: '',
    push_enabled: true,
    pushed: false,
    reward: false,
    points_cost: '500',
  };
}

function draftFrom(o: AppOfferWithStats): Draft {
  return {
    id: o.id,
    title: o.title,
    message: o.message ?? '',
    image_url: o.image_url ?? '',
    code: o.code ?? '',
    discount_type: o.discount_type,
    discount_value: String(o.discount_value),
    max_discount: o.max_discount != null ? String(o.max_discount) : '',
    min_order: String(o.min_order),
    valid_from: toLocalInput(o.valid_from),
    valid_to: toLocalInput(o.valid_to),
    per_customer_limit: String(o.per_customer_limit),
    total_limit: o.total_limit != null ? String(o.total_limit) : '',
    first_order_only: o.first_order_only,
    audience_group_id: o.audience_group_id ?? '',
    push_enabled: o.push_enabled,
    pushed: o.pushed_at != null,
    reward: o.points_cost != null,
    points_cost: o.points_cost != null ? String(o.points_cost) : '500',
  };
}

function Money({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center">
      <IndianRupee className="w-3 h-3" />
      {value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
    </span>
  );
}

export default function OffersPage() {
  const { token, logout } = useManagerAuth();
  const [offers, setOffers] = useState<AppOfferWithStats[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [cap, setCap] = useState(20);
  const [capDraft, setCapDraft] = useState('20');
  const [points, setPoints] = useState<PointsSettings>({ points_enabled: true, points_per_rupee: 1, points_expiry_days: 365, points_counter_bills: true });
  const [pointsSummary, setPointsSummary] = useState<AppPointsSummary | null>(null);
  const [referral, setReferral] = useState<ReferralSettings | null>(null);
  const [referralSummary, setReferralSummary] = useState<AppReferralSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const api = useCallback(
    async (method: 'GET' | 'POST' | 'PATCH', body?: unknown) => {
      const res = await fetch('/api/offers', {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? ''}` },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        // Manager sessions from before this page have no token: log in again.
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
      const json = await api('GET');
      setOffers(json.offers ?? []);
      setGroups(json.groups ?? []);
      const c = Number(json.settings?.max_discount_percent ?? 20);
      setCap(c);
      setCapDraft(String(c));
      if (json.settings?.points_per_rupee != null) {
        setPoints({
          points_enabled: json.settings.points_enabled !== false,
          points_per_rupee: Number(json.settings.points_per_rupee),
          points_expiry_days: Number(json.settings.points_expiry_days),
          points_counter_bills: json.settings.points_counter_bills !== false,
        });
      }
      setPointsSummary(json.points ?? null);
      setReferral(referralFrom(json.settings));
      setReferralSummary(json.referrals ?? null);
      setNow(Date.now());
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not load offers', type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const groupName = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);

  const save = async () => {
    if (!draft) return;
    const code = draft.reward ? '' : draft.code.trim().toUpperCase();
    if (!draft.title.trim()) return setToast({ message: 'Give the offer a title', type: 'error' });
    if (draft.reward && !(Number(draft.points_cost) >= 1)) {
      return setToast({ message: 'Set how many points the reward costs', type: 'error' });
    }
    if (code && !COUPON_CODE_RE.test(code)) {
      return setToast({ message: 'Code must be 3–20 letters or digits, no spaces', type: 'error' });
    }
    const body = {
      ...(draft.id ? { id: draft.id } : {}),
      title: draft.title,
      message: draft.message,
      image_url: draft.image_url,
      code,
      discount_type: draft.discount_type,
      discount_value: code || draft.reward ? draft.discount_value : 0,
      points_cost: draft.reward ? draft.points_cost : null,
      max_discount: draft.discount_type === 'percent' ? draft.max_discount : '',
      min_order: draft.min_order,
      valid_from: draft.valid_from ? new Date(draft.valid_from).toISOString() : '',
      valid_to: draft.valid_to ? new Date(draft.valid_to).toISOString() : null,
      per_customer_limit: draft.per_customer_limit,
      total_limit: draft.total_limit,
      first_order_only: draft.first_order_only,
      audience_group_id: draft.audience_group_id || null,
      ...(draft.pushed ? {} : { push_enabled: draft.push_enabled }),
    };
    setSaving(true);
    try {
      const res = await api(draft.id ? 'PATCH' : 'POST', body);
      const sent = typeof res.pushed === 'number' ? ` · notification sent to ${res.pushed} phone${res.pushed === 1 ? '' : 's'}` : '';
      setToast({ message: `${draft.id ? 'Offer updated' : 'Offer created'}${sent}`, type: 'success' });
      setDraft(null);
      await load();
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (o: AppOfferWithStats) => {
    try {
      await api('PATCH', { id: o.id, is_active: !o.is_active });
      setToast({ message: o.is_active ? 'Offer paused' : 'Offer resumed', type: 'success' });
      await load();
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not update', type: 'error' });
    }
  };

  const saveCap = async () => {
    try {
      const json = await api('PATCH', { settings: { max_discount_percent: capDraft } });
      setCap(Number(json.settings.max_discount_percent));
      setToast({ message: 'Discount cap saved', type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save cap', type: 'error' });
    }
  };

  const saveReferral = async (changes: Partial<ReferralSettings>) => {
    try {
      const json = await api('PATCH', { settings: changes });
      setReferral(referralFrom(json.settings));
      setToast({ message: 'Referral settings saved', type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save referral settings', type: 'error' });
    }
  };

  const savePoints = async (changes: Partial<PointsSettings>) => {
    try {
      const json = await api('PATCH', { settings: changes });
      setPoints({
        points_enabled: json.settings.points_enabled !== false,
        points_per_rupee: Number(json.settings.points_per_rupee),
        points_expiry_days: Number(json.settings.points_expiry_days),
        points_counter_bills: json.settings.points_counter_bills !== false,
      });
      setToast({ message: 'Points settings saved', type: 'success' });
    } catch (e) {
      setToast({ message: e instanceof Error ? e.message : 'Could not save points settings', type: 'error' });
    }
  };

  const sorted = useMemo(() => {
    const order: Record<Phase, number> = { live: 0, scheduled: 1, paused: 2, ended: 3 };
    return [...offers].sort((a, b) => order[phaseOf(a, now)] - order[phaseOf(b, now)]);
  }, [offers, now]);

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
              <Ticket className="w-5 h-5 text-lime-600" /> Offers &amp; coupons
            </h1>
          </div>
          <button onClick={load} className="p-2 rounded-lg hover:bg-gray-100 text-gray-600" aria-label="Refresh">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => setDraft(emptyDraft())}
            className="inline-flex items-center gap-1.5 bg-gray-900 text-white rounded-lg px-3 py-2 text-sm font-semibold"
          >
            <Plus className="w-4 h-4" /> New offer
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="bg-white rounded-xl border p-4 flex flex-wrap items-center gap-3 text-sm">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          <div className="flex-1 min-w-[220px]">
            <div className="font-semibold text-gray-900">Store-wide discount cap</div>
            <div className="text-gray-500">No coupon can take off more than this share of an order, whatever the offer says.</div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number" min="0" max="100" value={capDraft} onChange={(e) => setCapDraft(e.target.value)}
              className="w-20 border rounded-lg px-2 py-1.5" aria-label="Cap percent"
            />
            <span>%</span>
            <button
              onClick={saveCap} disabled={capDraft === String(cap)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>

        <PointsCard key={`${points.points_per_rupee}-${points.points_expiry_days}`} settings={points} summary={pointsSummary} onSave={savePoints} />

        {referral ? (
          <ReferralCard
            key={`${referral.referral_points}-${referral.referral_min_order}-${referral.referral_daily_cap}-${referral.referral_max_per_customer}`}
            settings={referral}
            pointsOn={points.points_enabled}
            summary={referralSummary}
            onSave={saveReferral}
          />
        ) : null}

        {loading ? (
          <div className="text-center text-gray-500 py-12">Loading…</div>
        ) : sorted.length === 0 ? (
          <div className="bg-white rounded-xl border p-10 text-center text-gray-500">
            <Ticket className="w-8 h-8 mx-auto mb-2 text-gray-300" />
            No offers yet. Create one and it shows on the app&apos;s Home and Offers screens.
          </div>
        ) : (
          <ul className="space-y-3">
            {sorted.map((o) => {
              const phase = PHASE_STYLE[phaseOf(o, now)];
              return (
                <li key={o.id} className="bg-white rounded-xl border p-4 flex flex-wrap gap-4 items-start">
                  <div className="flex-1 min-w-[240px] space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${phase.cls}`}>{phase.label}</span>
                      <span className="font-semibold text-gray-900">{o.title}</span>
                      {o.code ? (
                        <span className="font-mono text-xs px-2 py-0.5 rounded bg-gray-900 text-lime-300 tracking-wider">{o.code}</span>
                      ) : null}
                      {o.points_cost != null ? (
                        <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                          <Gift className="w-3 h-3" /> {o.points_cost.toLocaleString('en-IN')} points
                        </span>
                      ) : null}
                    </div>
                    {o.message ? <p className="text-sm text-gray-600">{o.message}</p> : null}
                    <div className="text-xs text-gray-500 flex flex-wrap gap-x-3 gap-y-1">
                      {o.code || o.points_cost != null ? (
                        <span className="inline-flex items-center gap-1">
                          {o.discount_type === 'percent' ? <Percent className="w-3 h-3" /> : <IndianRupee className="w-3 h-3" />}
                          {o.discount_type === 'percent' ? `${Number(o.discount_value)}% off` : `${Number(o.discount_value)} off`}
                          {o.max_discount != null ? <> · up to <Money value={Number(o.max_discount)} /></> : null}
                          {Number(o.min_order) > 0 ? <> · min order <Money value={Number(o.min_order)} /></> : null}
                        </span>
                      ) : (
                        <span>Announcement only (no code)</span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <CalendarClock className="w-3 h-3" />
                        {format(new Date(o.valid_from), 'dd MMM yyyy, h:mm a')}
                        {o.valid_to ? ` → ${format(new Date(o.valid_to), 'dd MMM yyyy, h:mm a')}` : ' → no end'}
                      </span>
                      {o.push_enabled ? (
                        <span className="inline-flex items-center gap-1">
                          <Bell className="w-3 h-3" />
                          {o.pushed_at
                            ? `Notified ${o.pushed_count ?? 0} phone${o.pushed_count === 1 ? '' : 's'}, ${format(new Date(o.pushed_at), 'dd MMM, h:mm a')}`
                            : 'Notification when live'}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {o.audience_group_id ? groupName.get(o.audience_group_id) ?? 'Group' : 'All app customers'}
                        {o.first_order_only ? ' · first order only' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="text-right text-sm space-y-1">
                    {o.points_cost != null ? (
                      <div>
                        <span className="font-semibold">{o.swapped}</span>
                        {o.total_limit != null ? ` / ${o.total_limit}` : ''} swapped · {o.uses} used
                      </div>
                    ) : (
                      <div>
                        <span className="font-semibold">{o.uses}</span>
                        {o.total_limit != null ? ` / ${o.total_limit}` : ''} uses
                      </div>
                    )}
                    <div className="text-gray-500 text-xs">
                      <Money value={o.discount_given} /> given
                    </div>
                    <div className="flex gap-1 justify-end pt-1">
                      <button onClick={() => setDraft(draftFrom(o))} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Edit">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => toggle(o)} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label={o.is_active ? 'Pause' : 'Resume'}>
                        {o.is_active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {draft ? (
        <OfferForm
          draft={draft}
          setDraft={setDraft}
          groups={groups}
          cap={cap}
          perRupee={points.points_per_rupee}
          saving={saving}
          onSave={save}
          onClose={() => setDraft(null)}
        />
      ) : null}

      {toast ? <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} /> : null}
    </div>
  );
}

function OfferForm({
  draft,
  setDraft,
  groups,
  cap,
  perRupee,
  saving,
  onSave,
  onClose,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  groups: Group[];
  cap: number;
  perRupee: number;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
}) {
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft({ ...draft, [k]: v });
  const hasCode = draft.reward || draft.code.trim() !== '';
  const cost = Number(draft.points_cost || 0);
  // Spend needed to earn the reward, and the share of it given back.
  const spendForReward = perRupee > 0 && cost > 0 ? cost / perRupee : null;
  const rewardValue = draft.discount_type === 'flat' ? Number(draft.discount_value || 0) : null;
  const backPercent = spendForReward && rewardValue != null ? (rewardValue / spendForReward) * 100 : null;
  const sample = 500;
  const sampleOff = couponDiscount(
    {
      discount_type: draft.discount_type,
      discount_value: Number(draft.discount_value || 0),
      max_discount: draft.discount_type === 'percent' && draft.max_discount ? Number(draft.max_discount) : null,
      min_order: Number(draft.min_order || 0),
    },
    sample,
    cap,
  );
  const input = 'mt-1 w-full border rounded-lg px-2.5 py-2 text-sm';
  const label = 'block text-xs font-medium text-gray-600';

  return (
    <div className="fixed inset-0 z-20 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-white border-b px-5 py-3 flex items-center">
          <h2 className="font-semibold flex-1">{draft.id ? 'Edit offer' : 'New offer'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <section className="space-y-3">
            <label className={label}>
              Title (shown in the app)
              <input className={input} maxLength={80} value={draft.title} onChange={(e) => set('title', e.target.value)}
                placeholder="Diwali week: 10% off" />
            </label>
            <label className={label}>
              Message
              <textarea className={input} rows={2} maxLength={500} value={draft.message}
                onChange={(e) => set('message', e.target.value)} placeholder="On all orders above 300. Valid till Sunday." />
            </label>
            <label className={label}>
              Image link (optional, https://…)
              <input className={input} value={draft.image_url} onChange={(e) => set('image_url', e.target.value)} />
            </label>
          </section>

          <section className="space-y-3 border-t pt-4">
            <div className="flex gap-2 text-sm" role="radiogroup" aria-label="How customers get it">
              {[
                { reward: false, label: 'Coupon code or announcement', icon: <Ticket className="w-4 h-4" /> },
                { reward: true, label: 'Reward for points', icon: <Gift className="w-4 h-4" /> },
              ].map((opt) => (
                <button
                  key={opt.label} type="button" role="radio" aria-checked={draft.reward === opt.reward}
                  onClick={() => setDraft({ ...draft, reward: opt.reward, ...(opt.reward ? { code: '' } : {}) })}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-medium ${
                    draft.reward === opt.reward ? 'border-gray-900 bg-gray-900 text-white' : 'hover:bg-gray-50'
                  }`}
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {draft.reward ? (
                <label className={label}>
                  Points it costs
                  <input className={input} type="number" min="1" value={draft.points_cost}
                    onChange={(e) => set('points_cost', e.target.value)} />
                </label>
              ) : (
              <label className={label}>
                Coupon code (leave empty for an announcement)
                <input className={`${input} font-mono uppercase tracking-wider`} maxLength={20} value={draft.code}
                  onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="DIWALI10" />
              </label>
              )}
              {hasCode ? (
                <div className={label}>
                  Discount
                  <div className="mt-1 flex gap-2">
                    <select className="border rounded-lg px-2 py-2 text-sm" value={draft.discount_type}
                      onChange={(e) => set('discount_type', e.target.value as AppDiscountType)}>
                      <option value="percent">% off</option>
                      <option value="flat">Flat off</option>
                    </select>
                    <input className="flex-1 border rounded-lg px-2.5 py-2 text-sm" type="number" min="0"
                      max={draft.discount_type === 'percent' ? 100 : undefined}
                      value={draft.discount_value} onChange={(e) => set('discount_value', e.target.value)} />
                  </div>
                </div>
              ) : null}
            </div>
            {hasCode ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {draft.discount_type === 'percent' ? (
                    <label className={label}>
                      Max discount (optional)
                      <input className={input} type="number" min="0" value={draft.max_discount}
                        onChange={(e) => set('max_discount', e.target.value)} placeholder="No limit" />
                    </label>
                  ) : null}
                  <label className={label}>
                    Minimum order
                    <input className={input} type="number" min="0" value={draft.min_order}
                      onChange={(e) => set('min_order', e.target.value)} />
                  </label>
                  <label className={label}>
                    Uses per customer
                    <input className={input} type="number" min="1" max="100" value={draft.per_customer_limit}
                      onChange={(e) => set('per_customer_limit', e.target.value)} />
                  </label>
                  <label className={label}>
                    Total uses (optional)
                    <input className={input} type="number" min="1" value={draft.total_limit}
                      onChange={(e) => set('total_limit', e.target.value)} placeholder="No limit" />
                  </label>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={draft.first_order_only} onChange={(e) => set('first_order_only', e.target.checked)} />
                  First order only
                </label>
                {draft.reward && spendForReward ? (
                  <p className="text-xs text-amber-900 bg-amber-50 rounded-lg p-2.5">
                    A customer earns {cost.toLocaleString('en-IN')} points by spending <Money value={spendForReward} />.
                    {backPercent != null ? (
                      <> This reward gives back <strong>{backPercent.toFixed(1)}%</strong> of that spend.</>
                    ) : null}{' '}
                    Customers swap points for a personal one-time code in the app; &quot;uses per customer&quot; limits how often each can swap.
                  </p>
                ) : null}
                <p className="text-xs text-gray-500 bg-gray-50 rounded-lg p-2.5">
                  On a <Money value={sample} /> order this takes off <strong><Money value={sampleOff} /></strong>.
                  The store cap of {cap}% always applies; the pharmacist sees the discount when pricing the order.
                </p>
              </>
            ) : null}
          </section>

          <section className="space-y-3 border-t pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className={label}>
                Show from
                <input className={input} type="datetime-local" value={draft.valid_from}
                  onChange={(e) => set('valid_from', e.target.value)} />
              </label>
              <label className={label}>
                Ends (optional)
                <input className={input} type="datetime-local" value={draft.valid_to}
                  onChange={(e) => set('valid_to', e.target.value)} />
              </label>
            </div>
            <label className={label}>
              Who sees it
              <select className={input} value={draft.audience_group_id} onChange={(e) => set('audience_group_id', e.target.value)}>
                <option value="">All app customers</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>Customer group: {g.name}</option>
                ))}
              </select>
            </label>
            {draft.audience_group_id ? (
              <p className="text-xs text-gray-500">
                Only app customers linked to a store customer in this group will see it.
              </p>
            ) : null}
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={draft.push_enabled || draft.pushed} disabled={draft.pushed}
                onChange={(e) => set('push_enabled', e.target.checked)} />
              <span>
                <span className="font-medium inline-flex items-center gap-1"><Bell className="w-3.5 h-3.5" /> Send a notification</span>
                <span className="block text-xs text-gray-500">
                  {draft.pushed
                    ? 'Already sent. Each offer is sent once.'
                    : 'Goes to customers who turned on offer notifications, as soon as the offer is live (now, or at the start time).'}
                </span>
              </span>
            </label>
          </section>
        </div>

        <div className="sticky bottom-0 bg-white border-t px-5 py-3 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm hover:bg-gray-100">Cancel</button>
          <button onClick={onSave} disabled={saving}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-gray-900 text-white disabled:opacity-50">
            {saving ? 'Saving…' : draft.id ? 'Save changes' : 'Create offer'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PointsCard({
  settings,
  summary,
  onSave,
}: {
  settings: PointsSettings;
  summary: AppPointsSummary | null;
  onSave: (changes: Partial<PointsSettings>) => void;
}) {
  const [rate, setRate] = useState(String(settings.points_per_rupee));
  const [days, setDays] = useState(String(settings.points_expiry_days));
  const dirty = rate !== String(settings.points_per_rupee) || days !== String(settings.points_expiry_days);
  const stat = (n: number | undefined) => Number(n ?? 0).toLocaleString('en-IN');

  return (
    <div className="bg-white rounded-xl border p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Coins className="w-5 h-5 text-amber-600" />
        <div className="flex-1 min-w-[220px]">
          <div className="font-semibold text-gray-900">Loyalty points</div>
          <div className="text-gray-500">
            Customers earn points on what they pay for app orders (not the delivery fee)
            {settings.points_counter_bills ? ' and on shop-counter bills, matched to their app account by phone number,' : ''} and swap them for rewards.
          </div>
        </div>
        <label className="flex items-center gap-2" title="Bills from the billing software earn for the app customer with the same phone number, from the day they joined the app">
          <input type="checkbox" checked={settings.points_counter_bills} disabled={!settings.points_enabled}
            onChange={(e) => onSave({ points_counter_bills: e.target.checked })} />
          Counter bills earn too
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={settings.points_enabled}
            onChange={(e) => onSave({ points_enabled: e.target.checked })} />
          On
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-gray-600">
          Points per rupee
          <input type="number" min="0" max="100" step="0.1" value={rate} onChange={(e) => setRate(e.target.value)}
            className="mt-1 block w-24 border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <label className="text-xs font-medium text-gray-600">
          Points last (days)
          <input type="number" min="30" max="3650" value={days} onChange={(e) => setDays(e.target.value)}
            className="mt-1 block w-24 border rounded-lg px-2 py-1.5 text-sm" />
        </label>
        <button
          onClick={() => onSave({ points_per_rupee: Number(rate), points_expiry_days: Number(days) })} disabled={!dirty}
          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40"
        >
          Save
        </button>
        {summary ? (
          <div className="ml-auto flex gap-4 text-xs text-gray-500">
            <span><strong className="text-gray-900 text-sm">{stat(summary.members)}</strong> customers earning</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.issued)}</strong> issued</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.redeemed)}</strong> swapped</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.outstanding)}</strong> unspent</span>
            <Link href="/manager/points" className="font-semibold text-lime-700 hover:underline">Points tracker →</Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface ReferralSettings {
  referral_enabled: boolean;
  referral_points: number;
  referral_min_order: number;
  referral_daily_cap: number;
  referral_max_per_customer: number;
}

/** Null until migration 040 adds the columns. */
function referralFrom(s: Record<string, unknown> | undefined): ReferralSettings | null {
  if (!s || s.referral_points == null) return null;
  return {
    referral_enabled: s.referral_enabled !== false,
    referral_points: Number(s.referral_points),
    referral_min_order: Number(s.referral_min_order),
    referral_daily_cap: Number(s.referral_daily_cap),
    referral_max_per_customer: Number(s.referral_max_per_customer),
  };
}

function ReferralCard({
  settings,
  pointsOn,
  summary,
  onSave,
}: {
  settings: ReferralSettings;
  pointsOn: boolean;
  summary: AppReferralSummary | null;
  onSave: (changes: Partial<ReferralSettings>) => void;
}) {
  const [pts, setPts] = useState(String(settings.referral_points));
  const [min, setMin] = useState(String(settings.referral_min_order));
  const [perDay, setPerDay] = useState(String(settings.referral_daily_cap));
  const [max, setMax] = useState(String(settings.referral_max_per_customer));
  const dirty =
    pts !== String(settings.referral_points) ||
    min !== String(settings.referral_min_order) ||
    perDay !== String(settings.referral_daily_cap) ||
    max !== String(settings.referral_max_per_customer);
  const stat = (n: number | undefined) => Number(n ?? 0).toLocaleString('en-IN');
  const field = (label: string, value: string, set: (v: string) => void, extra: Record<string, string> = {}) => (
    <label className="text-xs font-medium text-gray-600">
      {label}
      <input type="number" value={value} onChange={(e) => set(e.target.value)} {...extra}
        className="mt-1 block w-28 border rounded-lg px-2 py-1.5 text-sm" />
    </label>
  );

  return (
    <div className="bg-white rounded-xl border p-4 space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Gift className="w-5 h-5 text-emerald-600" />
        <div className="flex-1 min-w-[220px]">
          <div className="font-semibold text-gray-900">Refer a friend</div>
          <div className="text-gray-500">
            Each customer shares a link. When a new friend joins with it and makes a paid purchase of at least the
            minimum (app order or counter bill) within 60 days, both get the points. Refunds take them back.
            {!pointsOn ? ' Turn loyalty points on for this to work.' : ''}
          </div>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={settings.referral_enabled} onChange={(e) => onSave({ referral_enabled: e.target.checked })} />
          On
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {field('Points each', pts, setPts, { min: '0', max: '100000' })}
        {field('Minimum purchase (Rs)', min, setMin, { min: '0', step: '50' })}
        {field('New friends per customer per day', perDay, setPerDay, { min: '1', max: '100' })}
        {field('Rewards per customer in total', max, setMax, { min: '1', max: '1000' })}
        <button
          onClick={() =>
            onSave({
              referral_points: Number(pts),
              referral_min_order: Number(min),
              referral_daily_cap: Number(perDay),
              referral_max_per_customer: Number(max),
            })
          }
          disabled={!dirty}
          className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-40"
        >
          Save
        </button>
        {summary ? (
          <div className="ml-auto flex flex-wrap gap-4 text-xs text-gray-500">
            <span><strong className="text-gray-900 text-sm">{stat(summary.total)}</strong> friends joined</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.rewarded)}</strong> rewarded</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.pending)}</strong> waiting for a purchase</span>
            <span><strong className="text-gray-900 text-sm">{stat(summary.points_given)}</strong> points given</span>
            <span><strong className="text-gray-900 text-sm">Rs {stat(summary.first_order_value)}</strong> first purchases</span>
          </div>
        ) : null}
      </div>
      <p className="text-xs text-gray-500">
        Guards: no self-referral, one referral per phone number ever, the friend must be new (no earlier app purchase or
        shop bill on their number), the person sharing must have bought once, and 10 wrong code tries per day.
      </p>
    </div>
  );
}
