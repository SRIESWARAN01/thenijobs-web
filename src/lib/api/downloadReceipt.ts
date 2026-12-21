import { sessionHeaders } from './sessionHeaders';
import { safeApiFetch } from './safeResponse';
import type { ReceiptData } from '@/lib/pdf/receiptGenerator';

export async function downloadReceipt(paymentId: string) {
  const result = await safeApiFetch<{ success: boolean; receiptData?: ReceiptData }>(
    `/api/payment/receipt/${encodeURIComponent(paymentId)}`, { headers: await sessionHeaders(), cache: 'no-store' },
  );
  if (!result.ok || !result.data?.receiptData) throw new Error(result.error || 'No verified receipt is available.');
  const { receiptData } = result.data;
  const { generatePaymentReceiptPDF } = await import('@/lib/pdf/receiptGenerator');
  const pdf = await generatePaymentReceiptPDF(receiptData);
  pdf.save(`THENIJOBS_Receipt_${receiptData.receiptNo}.pdf`);
  return receiptData;
}
