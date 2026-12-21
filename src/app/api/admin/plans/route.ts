import { NextRequest, NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { getSubscriptionCatalog, PLAN_SETTINGS_PATH } from '@/lib/firebase/subscriptionCatalog';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { SUBSCRIPTION_PLANS, FEATURE_ACCESS_MATRIX_20_ROWS, FREE_TRIAL_DURATION_DAYS } from '@/lib/constants';
import { safeReadRequestBody } from '@/lib/api/safeResponse';

/**
 * GET /api/admin/plans
 * Returns authoritative plans and 20-row feature access matrix merged with custom admin configurations.
 */
export async function GET() {
  try {
    const { plans, settings, featureMatrix } = await getSubscriptionCatalog();
    const customPlans = settings?.plans || {};
    const customMatrix = Array.isArray(settings?.featureMatrix) ? settings.featureMatrix : [];

    return NextResponse.json({
      success: true,
      plans,
      featureMatrix,
      defaults: SUBSCRIPTION_PLANS,
      defaultMatrix: FEATURE_ACCESS_MATRIX_20_ROWS,
      hasCustomOverrides: Object.keys(customPlans).length > 0 || customMatrix.length > 0,
    });
  } catch (error: any) {
    console.error('[Admin Plans GET error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to fetch plan settings' },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/admin/plans
 * Updates plan settings and feature matrix. Requires verified admin bearer token.
 */
export async function PUT(req: NextRequest) {
  try {
    const admin = await verifyAdminAuth(req);
    if (!admin.authorized) return admin.response;
    const settingsRef = getAdminFirestore().doc(PLAN_SETTINGS_PATH);

    const body = await safeReadRequestBody<any>(req, {});
    const { plans, featureMatrix, resetToDefault } = body;

    // Reset workflow
    if (resetToDefault === true) {
      await settingsRef.set({
        plans: {},
        featureMatrix: [],
        updatedAt: new Date(),
        resetToDefaultAt: new Date(),
      }, { mergeFields: ['plans', 'featureMatrix', 'updatedAt', 'resetToDefaultAt'] });
      return NextResponse.json({
        success: true,
        message: 'Subscription plans and feature matrix successfully reset to system defaults.',
        plans: SUBSCRIPTION_PLANS,
        featureMatrix: FEATURE_ACCESS_MATRIX_20_ROWS,
      });
    }

    const updatesToSave: Record<string, any> = {
      updatedAt: new Date(),
      updatedBy: admin.uid,
    };

    // If plans provided, sanitize and validate
    if (Array.isArray(plans) && plans.length > 0) {
      const plansToSave: Record<string, any> = {};

      for (const p of plans) {
        const slug = typeof p?.slug === 'string' ? p.slug.toLowerCase() : '';
        if (!SUBSCRIPTION_PLANS.some((plan) => plan.slug === slug)) {
          return NextResponse.json({ success: false, error: 'Unknown subscription plan.' }, { status: 400 });
        }

        if (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0 || p.price > 1_000_000 ||
            Math.abs(p.price * 100 - Math.round(p.price * 100)) > 0.000001) {
          return NextResponse.json(
            { success: false, error: `Invalid price for plan ${slug}. Must be a positive number.` },
            { status: 400 }
          );
        }

        plansToSave[slug] = {
          name: String(p.name || '').trim(),
          price: p.price,
          period: p.period || 'year',
          trialDurationDays: typeof p.trialDurationDays === 'number' ? p.trialDurationDays : FREE_TRIAL_DURATION_DAYS,
          isActive: p.isActive !== false,
          features: Array.isArray(p.features) ? p.features.map(String) : [],
          notIncluded: Array.isArray(p.notIncluded) ? p.notIncluded.map(String) : [],
          recommended: Boolean(p.recommended),
          badge: String(p.badge || ''),
          bestFor: String(p.bestFor || ''),
          // Custom feature limits
          ...Object.fromEntries(['activeJobLimit', 'productLimit', 'serviceLimit', 'galleryLimit', 'videoLimit', 'branchLimit', 'staffLimit']
            .filter((key) => Number.isInteger(p[key])).map((key) => [key, p[key]])),
        };
      }

      updatesToSave.plans = plansToSave;
    }

    // If feature matrix provided, sanitize and validate
    if (Array.isArray(featureMatrix) && featureMatrix.length > 0) {
      updatesToSave.featureMatrix = featureMatrix.map((r: any) => ({
        id: String(r.id || ''),
        feature: String(r.feature || ''),
        category: String(r.category || 'Core Resources & Postings'),
        basic: {
          value: String(r.basic?.value || ''),
          accessType: String(r.basic?.accessType || 'Not available'),
        },
        standard: {
          value: String(r.standard?.value || ''),
          accessType: String(r.standard?.accessType || 'Available'),
        },
        premium: {
          value: String(r.premium?.value || ''),
          accessType: String(r.premium?.accessType || 'Premium feature'),
        },
        enterprise: {
          value: String(r.enterprise?.value || ''),
          accessType: String(r.enterprise?.accessType || 'Enterprise feature'),
        },
      }));
    }

    // Persist to Firestore platformSettings/subscriptionPlans
    await settingsRef.set(updatesToSave, { merge: true });

    return NextResponse.json({
      success: true,
      message: 'Subscription plans and feature access matrix successfully saved. Historical subscriber records preserved.',
      saved: updatesToSave,
    });
  } catch (error: any) {
    console.error('[Admin Plans PUT error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to update plan settings' },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
