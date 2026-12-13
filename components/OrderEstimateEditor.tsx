'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Coins, IndianRupee, MessageCircle, Plus, Send, Trash2 } from 'lucide-react';

import { couponDiscount } from '@/lib/offers';
import type { AppEstimateItem, AppOrderWithFiles, AppSettings } from '@/lib/supabase';
import { generateWhatsAppUrl } from '@/lib/whatsapp';

export interface EstimateMedicine {
  id: string;
  brand_name: string;
  composition: string;
  pack_size: string | null;
  mrp: number | null;
  selling_price: number | null;
  in_stock: boolean;
  rx_required: boolean;
}

/** Editable line: prices and quantities as strings while typing. */
interface Line {
  key: string;
  name: string;
  qty: string;
  price: string;
  available: boolean;
  medicine_id: string | null;
  pack_size: string | null;
  substitute_for: string | null;
  showSub: boolean;
}

export interface EstimatePayload {
  estimate_items: AppEstimateItem[];
  delivery_fee: number;
  staff_note: string | null;
  discount_amount?: number;
  status: 'quoted';
}

let keySeq = 0;
const newKey = () => `l${++keySeq}`;

function linesFrom(order: AppOrderWithFiles): Line[] {
  if (order.estimate_items?.length) {
    return order.estimate_items.map((l) => ({
      key: newKey(),
      name: l.name,
      qty: String(l.qty),
      price: String(l.unit_price),
      available: l.available,
      medicine_id: l.medicine_id,
      pack_size: l.pack_size,
      substitute_for: l.substitute_for,
      showSub: !!l.substitute_for,
    }));
  }
  const fromItems = (order.items ?? []).map((it) => ({
    key: newKey(),
    name: it.name,
    qty: String(it.qty),
    price: it.unit_price != null ? String(it.unit_price) : '',
    available: true,
    medicine_id: it.medicine_id,
    pack_size: it.pack_size ?? null,
    substitute_for: null,
    showSub: false,
  }));
  // Prescription or typed list only: start with one empty line to fill in.
  return fromItems.length > 0 ? fromItems : [blankLine()];
}

function blankLine(): Line {
  return { key: newKey(), name: '', qty: '1', price: '', available: true, medicine_id: null, pack_size: null, substitute_for: null, showSub: false };
}

const rupees = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Money({ value, className }: { value: number; className?: string }) {
  return (
    <span className={`inline-flex items-center tabular-nums ${className ?? ''}`}>
      <IndianRupee className="w-3.5 h-3.5" />
      {rupees(value)}
    </span>
  );
}

/**
 * Line-by-line estimate for an app order: medicines (with directory search),
 * quantities, prices, out-of-stock and substitute marks, the coupon discount,
 * delivery fee and the points the customer will earn.
 */
export default function OrderEstimateEditor({
  order,
  settings,
  searchMedicines,
  onSend,
  busy,
}: {
  order: AppOrderWithFiles;
  settings: AppSettings | null;
  searchMedicines: (q: string) => Promise<EstimateMedicine[]>;
  onSend: (payload: EstimatePayload) => Promise<boolean>;
  busy: boolean;
}) {
  const [lines, setLines] = useState<Line[]>(() => linesFrom(order));
  const defaultFee =
    order.quoted_amount != null
      ? Number(order.delivery_fee ?? 0)
      : order.fulfilment === 'delivery'
        ? Number(settings?.delivery_fee ?? 0)
        : 0;
  const [fee, setFee] = useState(String(defaultFee));
  const [note, setNote] = useState(order.staff_note ?? '');
  // Empty = the full coupon discount for the subtotal.
  const [discount, setDiscount] = useState(
    order.coupon_code && order.quoted_amount != null ? String(Number(order.discount_amount ?? 0)) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const subtotal = lines
    .filter((l) => l.available)
    .reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0);
  const cap = Number(settings?.max_discount_percent ?? 20);
  const maxDiscount = order.offer ? couponDiscount(order.offer, subtotal, cap) : 0;
  const discountNow = order.coupon_code ? Math.min(discount === '' ? maxDiscount : Number(discount) || 0, maxDiscount) : 0;
  const feeNow = Number(fee) || 0;
  const freeAbove = settings?.free_delivery_above != null ? Number(settings.free_delivery_above) : null;
  const total = Math.max(0, subtotal - discountNow) + feeNow;
  const perRupee = settings?.points_enabled === false ? 0 : Number(settings?.points_per_rupee ?? 0);
  const points = Math.floor(Math.max(0, subtotal - discountNow) * perRupee);

  function validate(): AppEstimateItem[] | null {
    const out: AppEstimateItem[] = [];
    for (const l of lines) {
      if (!l.name.trim() && !l.price) continue; // ignore untouched blank rows
      if (!l.name.trim()) return fail('Every line needs a medicine name');
      const qty = Number(l.qty);
      if (!Number.isInteger(qty) || qty < 1) return fail(`Quantity for ${l.name} must be a whole number`);
      if (l.price === '' || !(Number(l.price) >= 0)) return fail(`Enter a price for ${l.name}`);
      out.push({
        name: l.name.trim(),
        qty,
        unit_price: Math.round(Number(l.price) * 100) / 100,
        available: l.available,
        medicine_id: l.medicine_id,
        pack_size: l.pack_size,
        substitute_for: l.showSub && l.substitute_for?.trim() ? l.substitute_for.trim() : null,
        note: null,
      });
    }
    if (!out.some((l) => l.available)) return fail('Add at least one medicine that is in stock');
    return out;
  }
  function fail(msg: string): null {
    setError(msg);
    return null;
  }

  async function send() {
    setError(null);
    const items = validate();
    if (!items) return;
    const ok = await onSend({
      status: 'quoted',
      estimate_items: items,
      delivery_fee: feeNow,
      staff_note: note.trim() || null,
      ...(order.coupon_code && discount !== '' ? { discount_amount: Number(discount) || 0 } : {}),
    });
    if (ok) setSent(true);
  }

  const waText = [
    `Shree Shyam Pharmacy: estimate for your order #${order.order_no}`,
    ...lines
      .filter((l) => l.name.trim())
      .map((l) =>
        l.available
          ? `${l.qty} × ${l.name}${l.showSub && l.substitute_for ? ` (instead of ${l.substitute_for})` : ''}: Rs ${rupees((Number(l.qty) || 0) * (Number(l.price) || 0))}`
          : `${l.name}: not available`,
      ),
    discountNow > 0 ? `Coupon ${order.coupon_code}: -Rs ${rupees(discountNow)}` : null,
    feeNow > 0 ? `Delivery: Rs ${rupees(feeNow)}` : null,
    `Total: Rs ${rupees(total)}`,
    note.trim() ? note.trim() : null,
    'Open the app to accept and pay.',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">Estimate</h3>
        <span className="text-xs text-gray-500">Prices filled from the medicine list; change any of them.</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="font-medium pb-1">Medicine</th>
              <th className="font-medium pb-1 w-16">Qty</th>
              <th className="font-medium pb-1 w-24">Price each</th>
              <th className="font-medium pb-1 w-24 text-right">Amount</th>
              <th className="font-medium pb-1 w-20 text-center">In stock</th>
              <th className="w-16" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <LineRow
                key={l.key}
                line={l}
                set={(patch) => set(l.key, patch)}
                remove={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blankLine()]))}
                searchMedicines={searchMedicines}
              />
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        onClick={() => setLines((ls) => [...ls, blankLine()])}
        className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:underline"
      >
        <Plus className="w-4 h-4" /> Add medicine
      </button>

      <div className="grid sm:grid-cols-[1fr_260px] gap-3 items-start">
        <label className="text-xs text-gray-600">
          Note to customer (optional)
          <textarea
            rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000}
            placeholder="e.g. Pan 40 out of stock, gave Pantop 40: same salt and strength."
            className="mt-1 w-full border rounded-lg px-2 py-1.5 text-sm bg-white"
          />
        </label>
        <div className="bg-white rounded-lg border p-3 space-y-1.5 text-sm">
          <Row label="Medicines"><Money value={subtotal} /></Row>
          {order.coupon_code ? (
            <Row label={<>Coupon <span className="font-mono text-xs">{order.coupon_code}</span></>}>
              <span className="inline-flex items-center gap-1">
                −
                <input
                  type="number" min="0" step="0.01" value={discount} placeholder={rupees(maxDiscount)}
                  onChange={(e) => setDiscount(e.target.value)} aria-label="Coupon discount"
                  className="w-24 border rounded px-1.5 py-0.5 text-right text-sm"
                />
              </span>
            </Row>
          ) : null}
          {order.coupon_code ? (
            <div className="text-[11px] text-gray-500 text-right">
              {discount === '' ? 'Full coupon applied' : 'Up to'} <Money value={maxDiscount} />
              {discount === '' ? '; type a smaller amount to give less' : ' for this order'}
            </div>
          ) : null}
          <Row label={order.fulfilment === 'delivery' ? 'Delivery fee' : 'Pickup (no fee)'}>
            <input
              type="number" min="0" step="1" value={fee} onChange={(e) => setFee(e.target.value)} aria-label="Delivery fee"
              className="w-24 border rounded px-1.5 py-0.5 text-right text-sm"
            />
          </Row>
          {freeAbove != null && order.fulfilment === 'delivery' && subtotal >= freeAbove && feeNow > 0 ? (
            <button type="button" onClick={() => setFee('0')} className="text-[11px] text-emerald-700 hover:underline w-full flex justify-end items-center gap-1 whitespace-nowrap">
              Over <Money value={freeAbove} />, delivery is free: set fee to 0
            </button>
          ) : null}
          <div className="border-t pt-1.5">
            <Row label={<span className="font-semibold text-gray-900">Customer pays</span>}>
              <Money value={total} className="font-bold text-gray-900" />
            </Row>
          </div>
          {points > 0 ? (
            <div className="flex items-center gap-1 text-xs text-amber-800">
              <Coins className="w-3.5 h-3.5" /> Earns {points.toLocaleString('en-IN')} points when paid
            </div>
          ) : null}
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2 justify-end">
        {sent && order.contact_phone ? (
          <a
            href={generateWhatsAppUrl(order.contact_phone, waText)} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 text-emerald-800 px-3 py-2 text-sm font-semibold hover:bg-emerald-50"
          >
            <MessageCircle className="w-4 h-4" /> Also send on WhatsApp
          </a>
        ) : null}
        <button
          type="button" disabled={busy} onClick={send}
          className="inline-flex items-center gap-1.5 bg-emerald-600 text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          <Send className="w-4 h-4" /> {order.status === 'quoted' ? 'Send updated estimate' : 'Send estimate'}
        </button>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-gray-600">{label}</span>
      {children}
    </div>
  );
}

function LineRow({
  line,
  set,
  remove,
  searchMedicines,
}: {
  line: Line;
  set: (patch: Partial<Line>) => void;
  remove: () => void;
  searchMedicines: (q: string) => Promise<EstimateMedicine[]>;
}) {
  const amount = (Number(line.qty) || 0) * (Number(line.price) || 0);
  const muted = !line.available;
  return (
    <>
      <tr className={`align-top ${muted ? 'opacity-50' : ''}`}>
        <td className="pr-2 py-1">
          <MedicineInput
            value={line.name}
            onChange={(name) => set({ name, medicine_id: null })}
            onPick={(m) =>
              set({
                name: m.brand_name,
                medicine_id: m.id,
                pack_size: m.pack_size,
                price: String(m.selling_price ?? m.mrp ?? ''),
                available: m.in_stock,
              })
            }
            search={searchMedicines}
          />
          {line.pack_size ? <div className="text-[11px] text-gray-500 mt-0.5">{line.pack_size}</div> : null}
        </td>
        <td className="pr-2 py-1">
          <input
            type="number" min="1" step="1" value={line.qty} onChange={(e) => set({ qty: e.target.value })} aria-label="Quantity"
            className="w-full border rounded px-1.5 py-1 bg-white"
          />
        </td>
        <td className="pr-2 py-1">
          <input
            type="number" min="0" step="0.01" value={line.price} onChange={(e) => set({ price: e.target.value })} aria-label="Price each"
            className="w-full border rounded px-1.5 py-1 bg-white"
          />
        </td>
        <td className={`py-1.5 text-right tabular-nums ${muted ? 'line-through' : ''}`}>{rupees(amount)}</td>
        <td className="py-1.5 text-center">
          <input type="checkbox" checked={line.available} onChange={(e) => set({ available: e.target.checked })} aria-label="In stock" />
        </td>
        <td className="py-1 text-right whitespace-nowrap">
          <button
            type="button" title="Mark as a substitute" onClick={() => set({ showSub: !line.showSub })}
            className={`p-1 rounded hover:bg-gray-100 ${line.showSub ? 'text-emerald-700' : 'text-gray-400'}`}
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>
          <button type="button" title="Remove line" onClick={remove} className="p-1 rounded hover:bg-gray-100 text-gray-400">
            <Trash2 className="w-4 h-4" />
          </button>
        </td>
      </tr>
      {line.showSub ? (
        <tr>
          <td colSpan={6} className="pb-1.5">
            <label className="flex items-center gap-2 text-xs text-gray-600 pl-1">
              Instead of
              <input
                value={line.substitute_for ?? ''} onChange={(e) => set({ substitute_for: e.target.value })}
                placeholder="the medicine the customer asked for"
                className="flex-1 border rounded px-1.5 py-0.5 text-sm bg-white"
              />
            </label>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** Text input with suggestions from the medicine list (debounced). */
function MedicineInput({
  value,
  onChange,
  onPick,
  search,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (m: EstimateMedicine) => void;
  search: (q: string) => Promise<EstimateMedicine[]>;
}) {
  const [results, setResults] = useState<EstimateMedicine[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typed = useRef(false);

  useEffect(() => {
    if (!typed.current) return;
    if (timer.current) clearTimeout(timer.current);
    if (value.trim().length < 2) return;
    timer.current = setTimeout(async () => {
      const r = await search(value.trim()).catch(() => []);
      setResults(r);
      setOpen(r.length > 0);
    }, 250);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, search]);

  return (
    <div className="relative">
      <input
        value={value}
        onChange={(e) => {
          typed.current = true;
          onChange(e.target.value);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onFocus={() => results.length > 0 && setOpen(true)}
        placeholder="Search or type a medicine"
        className="w-full border rounded px-1.5 py-1 bg-white"
      />
      {open ? (
        <ul className="absolute z-20 left-0 right-0 mt-1 bg-white border rounded-lg shadow-lg max-h-64 overflow-auto text-sm">
          {results.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  typed.current = false;
                  onPick(m);
                  setOpen(false);
                }}
                className="w-full text-left px-2 py-1.5 hover:bg-emerald-50"
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium">{m.brand_name}</span>
                  {m.rx_required ? <span className="text-[10px] px-1 rounded bg-red-100 text-red-700 font-semibold">Rx</span> : null}
                  {!m.in_stock ? <span className="text-[10px] px-1 rounded bg-gray-100 text-gray-600">Out of stock</span> : null}
                  <span className="ml-auto tabular-nums text-gray-700">{rupees(Number(m.selling_price ?? m.mrp ?? 0))}</span>
                </div>
                <div className="text-[11px] text-gray-500">
                  {m.composition}
                  {m.pack_size ? ` · ${m.pack_size}` : ''}
                </div>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
