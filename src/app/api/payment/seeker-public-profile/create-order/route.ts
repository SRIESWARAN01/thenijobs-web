import { startCheckout } from '@/lib/api/paymentRoutes';

export function POST(request: Request) {
  return startCheckout(request, 'seeker-public-profile');
}
