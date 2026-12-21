import { processCheckoutWebhook } from '@/lib/api/paymentRoutes';

export function POST(request: Request) {
  return processCheckoutWebhook(request, process.env.RAZORPAY_WEBHOOK_SECRET, 'seeker-public-profile');
}
