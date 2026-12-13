// Server-only: never import this from a client component.
import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Short signed token issued by /api/login so server routes that use the
 * service-role key (e.g. /api/online-orders) can check the caller passed the
 * staff password. Signed with APP_PASSWORD, so changing the password logs
 * everyone out. Still the single shared-password model: no per-user identity.
 */
export type StaffTier = 'staff' | 'manager';

function secret(): string {
  const s = process.env.APP_PASSWORD;
  if (!s) throw new Error('Server is missing APP_PASSWORD env var');
  return `staff-token:${s}`;
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function issueStaffToken(tier: StaffTier, ttlMs: number): string {
  const payload = Buffer.from(JSON.stringify({ tier, exp: Date.now() + ttlMs })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifyStaffToken(token: string | null | undefined): StaffTier | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { tier, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof exp !== 'number' || Date.now() > exp) return null;
    return tier === 'manager' ? 'manager' : 'staff';
  } catch {
    return null;
  }
}

/**
 * Reads the token from `x-staff-token` (used by the /api/db gateway, where
 * supabase-js owns the Authorization header) or from `Authorization: Bearer`.
 */
export function staffTierFromRequest(req: Request): StaffTier | null {
  const header = req.headers.get('x-staff-token');
  if (header) return verifyStaffToken(header);
  const auth = req.headers.get('authorization') ?? '';
  return verifyStaffToken(auth.startsWith('Bearer ') ? auth.slice(7) : null);
}
