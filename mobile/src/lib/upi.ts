import * as Linking from 'expo-linking';

export interface UpiPaymentRequest {
  upiId: string;
  payeeName: string;
  amount: number;
  orderNo: number;
}

/**
 * Builds a standard UPI deep link (NPCI "upi://pay" spec). Any installed UPI
 * app (GPay, PhonePe, Paytm, BHIM...) can handle it. No gateway involved:
 * the customer pays the pharmacy's UPI ID directly, then enters the UTR
 * so staff can verify it against the bank statement.
 */
export function buildUpiUrl({ upiId, payeeName, amount, orderNo }: UpiPaymentRequest): string {
  const params = new URLSearchParams({
    pa: upiId,
    pn: payeeName,
    am: amount.toFixed(2),
    cu: 'INR',
    tn: `Order ${orderNo}`,
    tr: `SSP${orderNo}`,
  });
  return `upi://pay?${params.toString()}`;
}

export async function openUpiApp(req: UpiPaymentRequest): Promise<boolean> {
  try {
    await Linking.openURL(buildUpiUrl(req));
    return true;
  } catch {
    return false;
  }
}
