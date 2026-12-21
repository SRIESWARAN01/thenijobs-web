import { processCheckoutWebhook } from '@/lib/api/paymentRoutes';

export function POST(request: Request) {
  return processCheckoutWebhook(request, process.env.RAZORPAY_AI_WEBHOOK_SECRET, 'ai-connection-fee');
}
