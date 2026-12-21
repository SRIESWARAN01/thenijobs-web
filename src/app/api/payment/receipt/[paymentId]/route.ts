import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { buildReceiptDataFromPayment } from '@/lib/firebase/paymentAdminService';
import { isPaymentId } from '@/lib/firebase/razorpay';
import { mayReadPayment, paymentErrorResponse, paymentResponse } from '@/lib/api/paymentRoutes';
import { verifySession } from '@/lib/api/session';

export async function GET(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { paymentId } = await params;
  if (!isPaymentId(paymentId)) return paymentResponse({ error: 'Invalid payment reference.' }, 400);

  try {
    const payment = (await getAdminFirestore().collection('payments').doc(paymentId).get()).data();
    if (!payment || !['captured', 'paid'].includes(payment.status) || !await mayReadPayment(session.uid, payment)) {
      return paymentResponse({ error: 'Receipt not found.' }, 404);
    }
    return paymentResponse({ success: true, receiptData: buildReceiptDataFromPayment({ ...payment, paymentId }) });
  } catch (error) {
    return paymentErrorResponse(error);
  }
}
