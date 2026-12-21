import { confirmCheckout } from '@/lib/api/paymentRoutes';

export function POST(request: Request) {
  return confirmCheckout(request, 'subscription');
}
