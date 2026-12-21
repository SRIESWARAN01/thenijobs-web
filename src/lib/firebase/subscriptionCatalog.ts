import { FEATURE_ACCESS_MATRIX_20_ROWS, SUBSCRIPTION_PLANS, type FeatureMatrixItem } from '@/lib/constants';
import { getAdminFirestore } from './firebaseAdmin';

export const PLAN_SETTINGS_PATH = 'platformSettings/subscriptionPlans';

function featureCell(base: FeatureMatrixItem, value: Partial<FeatureMatrixItem> | undefined) {
  return {
    value: typeof value?.value === 'string' ? value.value : base.value,
    accessType: typeof value?.accessType === 'string' ? value.accessType : base.accessType,
  };
}

function featureList(value: unknown, fallback: string[]) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : fallback;
}

export async function getSubscriptionCatalog() {
  const settings = (await getAdminFirestore().doc(PLAN_SETTINGS_PATH).get()).data();
  const overrides = Array.isArray(settings?.featureMatrix) ? settings.featureMatrix : [];
  const featureMatrix = FEATURE_ACCESS_MATRIX_20_ROWS.map(row => {
    const override = overrides.find(entry => entry?.id === row.id);
    return {
      ...row,
      basic: featureCell(row.basic, override?.basic),
      standard: featureCell(row.standard, override?.standard),
      premium: featureCell(row.premium, override?.premium),
      enterprise: featureCell(row.enterprise, override?.enterprise),
    };
  });
  const plans = SUBSCRIPTION_PLANS.map((plan) => {
    const override = settings?.plans?.[plan.slug] ?? settings?.plans?.[plan.id];
    const price = typeof override?.price === 'number' && Number.isFinite(override.price)
      ? override.price : plan.price;
    return {
      ...plan,
      name: typeof override?.name === 'string' && override.name.trim() ? override.name : plan.name,
      price,
      monthlyEquivalent: Math.round(price / 12),
      dailyEquivalent: Number((price / 365).toFixed(2)),
      features: featureList(override?.features, plan.features),
      notIncluded: featureList(override?.notIncluded, plan.notIncluded),
      bestFor: typeof override?.bestFor === 'string' ? override.bestFor : plan.bestFor,
      recommended: typeof override?.recommended === 'boolean' ? override.recommended : plan.recommended,
      badge: typeof override?.badge === 'string' ? override.badge : plan.badge,
      isActive: override?.isActive !== false,
    };
  });
  return { plans, settings, featureMatrix };
}
