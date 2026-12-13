import { Gift, IndianRupee, MessageCircle, ShieldCheck, Smartphone } from 'lucide-react';

import CopyCodeButton from '@/components/CopyCodeButton';
import { PHARMACY_INFO } from '@/lib/constants';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

/**
 * Public landing page for a customer's referral link (migration 040):
 * https://shreeshyampharmacy.com/r/<code>. Shows only the referrer's first
 * name. The friend installs the app and enters the code (or opens the app
 * link, which fills it in).
 */

export const dynamic = 'force-dynamic';

const BUNDLE_ID = 'com.shreeshyampharmacy.app';
const APP_SCHEME = 'shreeshyampharmacy';
const CODE_RE = /^[A-Z0-9]{4,12}$/;

interface Invite {
  code: string;
  first_name: string;
  points: number;
  min_order: number;
  enabled: boolean;
}

async function loadInvite(raw: string): Promise<Invite | null> {
  const code = decodeURIComponent(raw).trim().toUpperCase();
  if (!CODE_RE.test(code)) return null;
  try {
    const { data } = await getSupabaseAdmin().rpc('app_referral_public', { p_code: code });
    return (data as Invite | null) ?? null;
  } catch {
    return null;
  }
}

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const invite = await loadInvite(code);
  const n = (v: number) => Number(v).toLocaleString('en-IN');

  return (
    <main className="min-h-screen bg-[#0F1012] text-white flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-3xl font-bold tracking-tight">
          kit<span className="text-[#C6F432]">.</span>
          <span className="block text-sm font-normal text-white/50 mt-1">by {PHARMACY_INFO.name}, {PHARMACY_INFO.shortAddress}</span>
        </div>

        {!invite || !invite.enabled ? (
          <div className="rounded-3xl bg-white/5 border border-white/10 p-6 space-y-2">
            <h1 className="text-xl font-semibold">{invite ? 'Referrals are paused right now' : 'This invite link is not valid'}</h1>
            <p className="text-white/60 text-sm">
              You can still order medicines from {PHARMACY_INFO.name} in the Kit app or on WhatsApp.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-3xl bg-[#C6F432] text-[#0F1012] p-6 space-y-3">
              <Gift className="w-8 h-8" />
              <h1 className="text-2xl font-bold leading-tight">
                {invite.first_name ? `${invite.first_name} invited you to Kit` : 'You are invited to Kit'}
              </h1>
              <p className="font-medium">
                Join with this code and get {n(invite.points)} points when your first purchase is{' '}
                <span className="inline-flex items-center"><IndianRupee className="w-4 h-4" />{n(invite.min_order)}</span> or more.
                {invite.first_name ? ` ${invite.first_name} gets ${n(invite.points)} points too.` : ''}
              </p>
              <p className="text-sm opacity-80">
                आपकी पहली Rs {n(invite.min_order)}+ की ख़रीद पर {n(invite.points)} पॉइंट। · మీ మొదటి Rs {n(invite.min_order)}+ కొనుగోలుపై {n(invite.points)} పాయింట్లు.
              </p>
            </div>

            <div className="rounded-3xl bg-white/5 border border-white/10 p-6 space-y-3 text-center">
              <div className="text-xs uppercase tracking-widest text-white/50">Your invite code</div>
              <div className="text-4xl font-bold tracking-[0.2em] text-[#C6F432]">{invite.code}</div>
              <CopyCodeButton code={invite.code} />
            </div>

            <div className="space-y-2">
              <a
                href={`https://play.google.com/store/apps/details?id=${BUNDLE_ID}&referrer=${encodeURIComponent(`ref=${invite.code}`)}`}
                className="flex items-center justify-center gap-2 rounded-full bg-white text-[#0F1012] font-semibold py-3"
              >
                <Smartphone className="w-5 h-5" /> Get Kit on Google Play
              </a>
              <a
                href={`${APP_SCHEME}://r/${invite.code}`}
                className="flex items-center justify-center gap-2 rounded-full border border-white/20 font-semibold py-3"
              >
                Already have Kit? Open it
              </a>
              <a
                href={`https://wa.me/${PHARMACY_INFO.whatsapp}?text=${encodeURIComponent(`Hi, I was invited with code ${invite.code}.`)}`}
                className="flex items-center justify-center gap-2 text-sm text-white/60 py-2"
              >
                <MessageCircle className="w-4 h-4" /> Questions? Message us on WhatsApp
              </a>
            </div>

            <ol className="text-sm text-white/60 space-y-1 list-decimal list-inside">
              <li>Install Kit and sign in with your phone number.</li>
              <li>Enter the code {invite.code} when asked (within 7 days).</li>
              <li>Make a purchase of Rs {n(invite.min_order)} or more within 60 days, in the app or at the shop. Points are added once it&apos;s paid.</li>
            </ol>
            <p className="flex items-start gap-2 text-xs text-white/40">
              <ShieldCheck className="w-4 h-4 shrink-0" /> For new customers of {PHARMACY_INFO.name}. One invite per phone number.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
