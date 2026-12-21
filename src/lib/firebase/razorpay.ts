import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { getAdminApp } from './firebaseAdmin';

export class PaymentError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export type PaymentPurpose = 'subscription' | 'seeker-public-profile' | 'urgent-badge' | 'ai-connection-fee';
type GatewayMode = 'test' | 'live';

export interface RazorpayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method?: string;
}

export function isOrderId(value: unknown): value is string {
  return typeof value === 'string' && /^order_[a-z0-9]{1,64}$/i.test(value);
}

export function isPaymentId(value: unknown): value is string {
  return typeof value === 'string' && /^pay_[a-z0-9]{1,64}$/i.test(value);
}

function getGateway() {
  const key = (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
  const mode = /^rzp_(test|live)_[a-z0-9]+$/i.exec(key ?? '')?.[1] as GatewayMode | undefined;
  if (!key || !secret || !mode) throw new PaymentError(503, 'The payment gateway is temporarily unavailable.');

  const projectId = getAdminApp().options.projectId;
  const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  if ((mode === 'live' && (emulated || projectId !== 'thenijobs-9f01d')) ||
      (mode === 'test' && (!projectId || projectId === 'thenijobs-9f01d' ||
        (!emulated && projectId !== process.env.RAZORPAY_TEST_FIREBASE_PROJECT_ID)))) {
    throw new PaymentError(503, 'Payment mode and the Firebase environment do not match.');
  }
  return { key, secret, mode };
}

function verifyHmac(raw: string | Buffer, signature: unknown, secret: string | undefined): boolean {
  if (!secret || typeof signature !== 'string' || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function verifyRazorpaySignature(orderId: string, paymentId: string, signature: unknown): boolean {
  return verifyHmac(`${orderId}|${paymentId}`, signature, process.env.RAZORPAY_KEY_SECRET?.trim());
}

export function verifyRazorpayWebhook(raw: Buffer, signature: string | null, secret: string): boolean {
  return verifyHmac(raw, signature, secret);
}

async function gatewayRequest<T>(path: string, request?: RequestInit) {
  const gateway = getGateway();
  let response: Response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      ...request,
      headers: {
        Authorization: `Basic ${Buffer.from(`${gateway.key}:${gateway.secret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new PaymentError(502, 'Could not reach the payment gateway.');
  }
  if (response.status === 404) throw new PaymentError(404, 'Payment was not found at the gateway.');
  if (!response.ok) throw new PaymentError(502, 'The payment gateway could not complete the request.');
  const data = await response.json().catch(() => null) as T | null;
  if (!data) throw new PaymentError(502, 'The payment gateway returned an invalid response.');
  return { data, key: gateway.key, mode: gateway.mode };
}

export async function createGatewayOrder(amountPaise: number, notes: Record<string, string>) {
  const gateway = await gatewayRequest<{ id: string; amount: number; currency: string }>('orders', {
    method: 'POST',
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: randomUUID(), notes }),
  });
  if (!isOrderId(gateway.data.id) || gateway.data.amount !== amountPaise || gateway.data.currency !== 'INR') {
    throw new PaymentError(502, 'The payment gateway returned an unexpected order.');
  }
  return { orderId: gateway.data.id, key: gateway.key, mode: gateway.mode };
}

export async function fetchRazorpayPayment(paymentId: string) {
  if (!isPaymentId(paymentId)) throw new PaymentError(400, 'Invalid payment reference.');
  const payment = await gatewayRequest<RazorpayPayment>(`payments/${paymentId}`);
  if (payment.data.id !== paymentId) throw new PaymentError(502, 'The payment gateway returned an unexpected transaction.');
  return payment;
}
