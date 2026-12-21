import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { createCheckoutOrder, formatVerifiedPayment, recordVerifiedPayment } from '@/lib/firebase/paymentAdminService';
import { isOrderId, isPaymentId, PaymentError, verifyRazorpaySignature, verifyRazorpayWebhook, type PaymentPurpose } from '@/lib/firebase/razorpay';
import { verifySession } from './session';
import { safeReadRequestBody } from './safeResponse';
import type { DocumentData } from 'firebase-admin/firestore';

export function paymentResponse(data: Record<string, unknown>, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function paymentErrorResponse(error: unknown) {
  if (error instanceof PaymentError) return paymentResponse({ success: false, error: error.message }, error.status);
  console.error('[Checkout] Request failed', error);
  return paymentResponse({ success: false, error: 'Payment service is temporarily unavailable.' }, 503);
}

export async function startCheckout(request: Request, purpose: PaymentPurpose) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;

  try {
    const body = await safeReadRequestBody<Parameters<typeof createCheckoutOrder>[2]>(request, {});
    return paymentResponse({ success: true, ...(await createCheckoutOrder(session.uid, purpose, body)) });
  } catch (error) {
    return paymentErrorResponse(error);
  }
}

export async function confirmCheckout(request: Request, purpose?: PaymentPurpose) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;

  const body = await safeReadRequestBody<{
    orderId?: unknown; paymentId?: unknown; signature?: unknown;
    razorpay_order_id?: unknown; razorpay_payment_id?: unknown; razorpay_signature?: unknown;
  }>(request, {});
  const orderId = body.orderId ?? body.razorpay_order_id;
  const paymentId = body.paymentId ?? body.razorpay_payment_id;
  const signature = body.signature ?? body.razorpay_signature;
  if (!isOrderId(orderId) || !isPaymentId(paymentId)) {
    return paymentResponse({ success: false, error: 'Valid payment and order references are required.' }, 400);
  }
  if (!verifyRazorpaySignature(orderId, paymentId, signature)) {
    return paymentResponse({ success: false, error: 'The checkout signature could not be verified.' }, 403);
  }

  return reconcileCheckout(session.uid, orderId, paymentId, 'client_verify', purpose);
}

export async function reconcileCheckout(
  uid: string, orderId: string, paymentId: string, source: 'client_verify' | 'reconcile', purpose?: PaymentPurpose,
) {
  try {
    const result = await recordVerifiedPayment({ uid, orderId, paymentId, source, purpose });
    if (result.status === 'captured') return paymentResponse(formatVerifiedPayment(result.payment));
    if (result.status === 'failed') return paymentResponse({ success: false, isPaid: false, status: 'failed', error: 'The gateway reported a failed payment.' }, 409);
    return paymentResponse({
      success: false, isPaid: false, pendingReconciliation: true, orderId, paymentId,
      message: 'The gateway has not confirmed capture yet. Check the status before paying again.',
    }, 202);
  } catch (error) {
    return paymentErrorResponse(error);
  }
}

export async function mayReadPayment(uid: string, payment: DocumentData): Promise<boolean> {
  if (payment.userId === uid) return true;
  const db = getAdminFirestore();
  const user = (await db.collection('users').doc(uid).get()).data();
  if (user && ['admin', 'super_admin'].includes(user.role) &&
      !['suspended', 'disabled', 'banned'].includes(user.accountStatus) &&
      !['suspended', 'disabled', 'banned'].includes(user.status)) return true;
  if (!payment.companyId) return false;
  const company = (await db.collection('companies').doc(payment.companyId).get()).data();
  return company?.ownerId === uid;
}

export async function processCheckoutWebhook(request: Request, secret?: string, purpose?: PaymentPurpose) {
  if (!secret) return paymentResponse({ error: 'Webhook is not configured.' }, 503);
  const signature = request.headers.get('x-razorpay-signature');
  if (!signature) return paymentResponse({ error: 'Missing webhook signature.' }, 400);
  const raw = Buffer.from(await request.arrayBuffer());
  if (!verifyRazorpayWebhook(raw, signature, secret)) {
    return paymentResponse({ error: 'Invalid webhook signature.' }, 400);
  }

  let event;
  try {
    event = JSON.parse(raw.toString('utf8'));
  } catch {
    return paymentResponse({ error: 'Invalid webhook payload.' }, 400);
  }
  if (!['payment.captured', 'order.paid', 'payment.failed'].includes(event?.event)) {
    return paymentResponse({ received: true, ignored: true });
  }
  const paymentId = event.payload?.payment?.entity?.id;
  const orderId = event.payload?.payment?.entity?.order_id;
  if (!isOrderId(orderId) || !isPaymentId(paymentId)) {
    return paymentResponse({ received: true, ignored: true });
  }

  try {
    const result = await recordVerifiedPayment({ orderId, paymentId, source: 'webhook', purpose });
    // Retry delivery if capture is not yet observable through the gateway read API.
    if (result.status === 'pending' && event.event !== 'payment.failed') {
      return paymentResponse({ error: 'Capture confirmation pending.' }, 503);
    }
    return paymentResponse({ received: true, status: result.status });
  } catch (error) {
    if (error instanceof PaymentError && [404, 409].includes(error.status)) {
      console.warn('[Checkout] Signed event requires review or belongs to a different checkout route.', { orderId, paymentId, status: error.status });
      return paymentResponse({ received: true, ignored: true });
    }
    return paymentErrorResponse(error);
  }
}
