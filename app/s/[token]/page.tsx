'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { format } from 'date-fns';
import { Clock, FileText, KeyRound, Lock, ShieldCheck, Stethoscope } from 'lucide-react';

import { PHARMACY_INFO } from '@/lib/constants';

/**
 * Public view of a customer's shared health records (migration 032).
 * Read-only; files come as signed links that stop working after 10 minutes.
 */

interface SharedFile {
  url: string;
  pdf: boolean;
}
interface SharedRecord {
  id: string;
  kind: string;
  title: string;
  provider: string | null;
  record_date: string | null;
  note: string | null;
  files: SharedFile[];
}
type Result =
  | { status: 'ok'; shared_by: string | null; label: string | null; expires_at: string; records: SharedRecord[] }
  | { status: 'pin_needed' | 'bad_pin' | 'expired' | 'revoked' | 'not_found' | 'error' }
  | { status: 'locked'; until: string };

const KIND_LABEL: Record<string, string> = {
  prescription: 'Prescription',
  lab_report: 'Lab report',
  scan: 'Scan / X-ray',
  discharge: 'Discharge summary',
  bill: 'Bill',
  vaccination: 'Vaccination',
  insurance: 'Insurance',
  other: 'Document',
};

const DEAD_END: Record<string, { title: string; body: string }> = {
  expired: { title: 'This link has expired', body: 'Ask the person who shared it to send a new link.' },
  revoked: { title: 'This link was turned off', body: 'The person who shared it has stopped sharing.' },
  not_found: { title: 'Link not found', body: 'Check that the whole link was copied.' },
  error: { title: 'Something went wrong', body: 'Please try again in a minute.' },
};

export default function SharedRecordsPage() {
  const { token } = useParams<{ token: string }>();
  const [result, setResult] = useState<Result | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);

  const open = useCallback(
    async (withPin?: string) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/share/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(withPin ? { pin: withPin } : {}),
        });
        setResult((await res.json()) as Result);
      } catch {
        setResult({ status: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [token],
  );

  useEffect(() => {
    open();
  }, [open]);

  return (
    <div className="min-h-screen bg-[#0F1012] text-[#F3F4F1]">
      <header className="max-w-3xl mx-auto px-5 pt-8 pb-4 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-[#C6F432] text-[#0F1012] flex items-center justify-center">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <div className="text-xs uppercase tracking-wider text-[#C6F432] font-semibold">Shared health records</div>
          <div className="text-sm text-[#A3A6AD]">via {PHARMACY_INFO.name}</div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 pb-16 space-y-4">
        {!result ? (
          <div className="py-20 text-center text-[#A3A6AD]">Opening…</div>
        ) : result.status === 'ok' ? (
          <Records result={result} />
        ) : result.status === 'pin_needed' || result.status === 'bad_pin' ? (
          <form
            className="bg-[#18191C] border border-[#2A2C30] rounded-2xl p-6 space-y-4 max-w-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (pin.length === 4) open(pin);
            }}
          >
            <div className="flex items-center gap-2 font-semibold">
              <KeyRound className="w-5 h-5 text-[#C6F432]" /> Enter the 4-digit PIN
            </div>
            <p className="text-sm text-[#A3A6AD]">The person who shared these records will have told you the PIN.</p>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              className="w-full text-center text-3xl tracking-[0.6em] bg-[#0F1012] border border-[#3A3C41] rounded-xl py-3 focus:outline-none focus:border-[#C6F432]"
              aria-label="PIN"
              autoFocus
            />
            {result.status === 'bad_pin' ? <p className="text-sm text-[#FF6B6B]">That PIN is not right. Try again.</p> : null}
            <button
              disabled={busy || pin.length !== 4}
              className="w-full rounded-full bg-[#C6F432] text-[#0F1012] font-semibold py-3 disabled:opacity-40"
            >
              {busy ? 'Checking…' : 'Open records'}
            </button>
          </form>
        ) : result.status === 'locked' ? (
          <DeadEnd
            icon={<Lock className="w-6 h-6" />}
            title="Too many wrong PINs"
            body={`Try again after ${format(new Date(result.until), 'h:mm a')}.`}
          />
        ) : (
          <DeadEnd icon={<Clock className="w-6 h-6" />} {...DEAD_END[result.status]} />
        )}
      </main>
    </div>
  );
}

function Records({ result }: { result: Extract<Result, { status: 'ok' }> }) {
  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">
          {result.label || (result.shared_by ? `${result.shared_by} shared ${result.records.length === 1 ? 'a record' : 'records'} with you` : 'Shared records')}
        </h1>
        <p className="text-sm text-[#A3A6AD]">
          Link works until {format(new Date(result.expires_at), 'dd MMM yyyy, h:mm a')}. Files open for 10 minutes after the page loads; reload to see them again.
        </p>
      </div>
      {result.records.map((r) => (
        <section key={r.id} className="bg-[#18191C] border border-[#2A2C30] rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs px-2 py-0.5 rounded-full bg-[#232517] text-[#E6F5B8] border border-[#4A5A12]">
              {KIND_LABEL[r.kind] ?? 'Document'}
            </span>
            {r.record_date ? <span className="text-xs text-[#A3A6AD]">{format(new Date(`${r.record_date}T00:00:00`), 'dd MMM yyyy')}</span> : null}
          </div>
          <h2 className="text-lg font-semibold">{r.title}</h2>
          {r.provider ? (
            <p className="text-sm text-[#A3A6AD] flex items-center gap-1.5">
              <Stethoscope className="w-4 h-4" /> {r.provider}
            </p>
          ) : null}
          {r.note ? <p className="text-sm">{r.note}</p> : null}
          <div className="flex flex-wrap gap-3">
            {r.files.map((f, i) =>
              f.pdf ? (
                <a key={f.url} href={f.url} target="_blank" rel="noreferrer noopener"
                  className="flex items-center gap-2 px-4 py-3 rounded-xl border border-[#3A3C41] hover:border-[#C6F432]">
                  <FileText className="w-5 h-5 text-[#C6F432]" /> PDF {i + 1}
                </a>
              ) : (
                <a key={f.url} href={f.url} target="_blank" rel="noreferrer noopener" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.url} alt={`${r.title}, page ${i + 1}`} className="w-40 h-52 object-cover rounded-xl border border-[#2A2C30]" />
                </a>
              ),
            )}
          </div>
        </section>
      ))}
      <p className="text-xs text-[#6B6E75] pt-4">
        Shared from the {PHARMACY_INFO.name} app. This page is private to whoever has the link; please don&apos;t forward it.
      </p>
    </>
  );
}

function DeadEnd({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="bg-[#18191C] border border-[#2A2C30] rounded-2xl p-8 text-center space-y-2 max-w-md">
      <div className="w-12 h-12 mx-auto rounded-full bg-[#232517] text-[#C6F432] flex items-center justify-center">{icon}</div>
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-[#A3A6AD]">{body}</p>
    </div>
  );
}
