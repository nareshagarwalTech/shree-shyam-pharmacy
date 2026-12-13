import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { translate } from '@/lib/i18n';
import { uploadPrescriptions, type PickedImage } from '@/lib/prescriptions';
import { supabase, type ReceiptClaim, type ReceiptRules } from '@/lib/supabase';

/** The customer's receipts and the upload rules (migration 042). */
export function useReceipts() {
  const [receipts, setReceipts] = useState<ReceiptClaim[]>([]);
  const [rules, setRules] = useState<ReceiptRules | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [list, r] = await Promise.all([
      supabase
        .from('app_receipts')
        .select('id, bill_no, bill_date, amount, photo_paths, status, points, reject_reason, created_at')
        .order('created_at', { ascending: false })
        .limit(50),
      supabase.rpc('app_receipt_rules'),
    ]);
    setLoading(false);
    if (!list.error && list.data) setReceipts(list.data as ReceiptClaim[]);
    if (!r.error && r.data) setRules(r.data as ReceiptRules);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return { receipts, rules, loading, reload: load };
}

const KNOWN = ['off', 'bill_no', 'date', 'too_old', 'amount', 'photo', 'slow_down', 'too_many_pending', 'already_sent', 'already_counted'];

/** Uploads the photos and sends the receipt. Throws a translated message. */
export async function submitReceipt(
  userId: string,
  photos: PickedImage[],
  billNo: string,
  billDate: string,
  amount: number,
  maxAgeDays: number,
): Promise<ReceiptClaim> {
  let paths: string[];
  try {
    paths = await uploadPrescriptions(userId, photos, 'receipts');
  } catch {
    throw new Error(translate('rcpt.err.upload'));
  }
  const { data, error } = await supabase
    .rpc('app_submit_receipt', { p_bill_no: billNo, p_bill_date: billDate, p_amount: amount, p_photo_paths: paths })
    .single();
  if (error) {
    const code = /receipt:([a-z_]+)/.exec(error.message)?.[1];
    throw new Error(code && KNOWN.includes(code) ? translate(`rcpt.err.${code}` as Parameters<typeof translate>[0], { n: String(maxAgeDays) }) : translate('rcpt.err.send'));
  }
  return data as ReceiptClaim;
}
