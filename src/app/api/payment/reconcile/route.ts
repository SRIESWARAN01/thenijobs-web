import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { formatVerifiedPayment } from '@/lib/firebase/paymentAdminService';
import { isOrderId, isPaymentId } from '@/lib/firebase/razorpay';
import { mayReadPayment, paymentErrorResponse, paymentResponse, reconcileCheckout } from '@/lib/api/paymentRoutes';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { verifySession } from '@/lib/api/session';

export async function GET(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;

  const params = new URL(request.url).searchParams;
  const orderId = params.get('orderId');
  const paymentId = params.get('paymentId');
  if ((!orderId && !paymentId) || (orderId && !isOrderId(orderId)) || (paymentId && !isPaymentId(paymentId))) {
    return paymentResponse({ error: 'A valid order or payment reference is required.' }, 400);
  }

  try {
    const db = getAdminFirestore();
    const payments = db.collection('payments');
    const record = paymentId
      ? (await payments.doc(paymentId).get()).data()
      : (await payments.where('orderId', '==', orderId).where('userId', '==', session.uid)
        .where('status', '==', 'captured').limit(1).get()).docs[0]?.data();
    if (record && (record.status === 'captured' || record.status === 'paid') &&
        (!orderId || record.orderId === orderId) && await mayReadPayment(session.uid, record)) {
      return paymentResponse({ exists: true, ...formatVerifiedPayment(record) });
    }
    return paymentResponse({ exists: false, isPaid: false });
  } catch (error) {
    return paymentErrorResponse(error);
  }
}

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { orderId, paymentId } = await safeReadRequestBody<{ orderId?: unknown; paymentId?: unknown }>(request, {});
  if (!isOrderId(orderId) || !isPaymentId(paymentId)) {
    return paymentResponse({ success: false, error: 'Valid payment and order references are required.' }, 400);
  }
  return reconcileCheckout(session.uid, orderId, paymentId, 'reconcile');
}
