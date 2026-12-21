'use client';

import { useEffect, useState } from 'react';
import { SUBSCRIPTION_PLANS } from '@/lib/constants';
import { safeApiFetch } from '@/lib/api/safeResponse';

type CatalogPlan = (typeof SUBSCRIPTION_PLANS)[number] & { isActive: boolean };

export function usePlanCatalog() {
  const [plans, setPlans] = useState<CatalogPlan[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void safeApiFetch<{ plans: CatalogPlan[] }>('/api/admin/plans', {
      cache: 'no-store', signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.ok || !Array.isArray(result.data?.plans)) {
        setError('Subscription prices are temporarily unavailable. Refresh to try again.');
        return;
      }
      setPlans(result.data.plans.filter((plan) => plan.isActive));
    });
    return () => controller.abort();
  }, []);

  return { plans, error };
}
