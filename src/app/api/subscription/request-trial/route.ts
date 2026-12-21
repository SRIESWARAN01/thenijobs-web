import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { BUSINESS_OWNER_ROLES, isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { toDate } from '@/lib/firestoreTime';
import { sendAdminTrialWhatsAppAlert } from '@/lib/notifications/adminWhatsAppAlert';
import { FREE_TRIAL_DURATION_DAYS } from '@/lib/constants';

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const uid = session.uid;
  const { companyId } = await safeReadRequestBody<{ companyId?: unknown }>(request, {});
  if (companyId !== undefined && !isDocumentId(companyId)) {
    return NextResponse.json({ success: false, error: 'Invalid company reference.' }, { status: 400 });
  }

  try {
    const db = getAdminFirestore();
    const userRef = db.collection('users').doc(uid);
    const trialRef = db.collection('subscriptions').doc(`trial_${uid}`);
    const now = new Date();
    const trialEndDate = new Date(now.getTime() + FREE_TRIAL_DURATION_DAYS * 86_400_000);
    const result = await db.runTransaction(async (transaction) => {
      const user = (await transaction.get(userRef)).data();
      if (!user || !BUSINESS_OWNER_ROLES.includes(user.role) || isBillingAccountBlocked(user)) return { outcome: 'denied' as const };

      let targetId = companyId || user.companyId || '';
      if (!targetId) {
        const owned = await transaction.get(db.collection('companies').where('ownerId', '==', uid).limit(2));
        if (owned.size > 1) return { outcome: 'choose_company' as const };
        targetId = owned.docs[0]?.id || '';
      }
      const companyRef = isDocumentId(targetId) ? db.collection('companies').doc(targetId) : null;
      const company = companyRef ? (await transaction.get(companyRef)).data() : undefined;
      if (companyRef && (!company || company.ownerId !== uid || isBillingAccountBlocked(company))) {
        return { outcome: 'denied' as const };
      }
      if (user.paymentStatus === 'paid' || company?.paymentStatus === 'paid') return { outcome: 'used' as const };

      const previousEnd = toDate(company?.trialEndDate || company?.trialEndsAt || user.trialEndDate || user.trialEndsAt);
      if (previousEnd && previousEnd > now) return { outcome: 'active' as const };
      const previousTrial = await transaction.get(trialRef);
      const legacyTrials = await transaction.get(db.collection('subscriptions').where('userId', '==', uid)
        .where('paymentMethod', 'in', ['FREE_TRIAL_7_DAYS', 'FREE_TRIAL_15_DAYS']).limit(1));
      if (previousTrial.exists || !legacyTrials.empty || user.hasUsedFreeTrial || previousEnd ||
          user.trialStartDate || company?.trialStartDate) return { outcome: 'used' as const };

      const trial = {
        subscriptionPlan: 'standard', subscriptionStatus: 'trial', accountStatus: 'trial_active',
        trialRequested: true, requestedPlan: 'standard', trialStartDate: now, trialStartedAt: now,
        trialEndDate, trialEndsAt: trialEndDate, paymentStatus: 'not_required', updatedAt: now,
      };
      transaction.update(userRef, {
        ...trial, selectedPlan: 'trial', trialEligible: false, hasUsedFreeTrial: true, trialDurationDays: FREE_TRIAL_DURATION_DAYS,
      });
      if (companyRef) transaction.update(companyRef, trial);
      transaction.create(trialRef, {
        userId: uid, companyId: targetId, companyName: company?.name || user.companyName || '',
        plan: 'standard', status: 'trial', paymentStatus: 'free_trial', paymentMethod: `FREE_TRIAL_${FREE_TRIAL_DURATION_DAYS}_DAYS`,
        amount: 0, startDate: now, endDate: trialEndDate, autoRenew: false, createdAt: now, updatedAt: now,
      });
      transaction.create(db.collection('notifications').doc(`trial_${uid}`), {
        userId: 'admin', type: 'system', title: 'New business trial',
        message: `A business started its ${FREE_TRIAL_DURATION_DAYS}-day trial. Review the registration in Business Approvals.`,
        actionUrl: '/admin/business-approvals', read: false, createdAt: now,
      });
      return { outcome: 'created' as const, companyName: company?.name || user.companyName || '' };
    });

    if (result.outcome === 'denied') {
      return NextResponse.json({ success: false, error: 'Only the registered business owner can request this trial.' }, { status: 403 });
    }
    if (result.outcome === 'used' || result.outcome === 'choose_company') {
      const error = result.outcome === 'used'
        ? 'This account has used its trial or has a paid subscription.'
        : 'Select a company before starting a trial.';
      return NextResponse.json({ success: false, error }, { status: 409 });
    }

    if (result.outcome === 'created' && !process.env.FIRESTORE_EMULATOR_HOST && (process.env.WHATSAPP_API_URL || process.env.WHATSAPP_WEBHOOK_URL)) {
      await sendAdminTrialWhatsAppAlert({ companyName: result.companyName }).catch(() => false);
    }
    return NextResponse.json({
      success: true, status: 'trial_active',
      message: result.outcome === 'active' ? 'Your free trial is already active.' :
        `Your ${FREE_TRIAL_DURATION_DAYS}-day trial is active. Job posting requires admin approval.`,
    });
  } catch (error) {
    console.error('[Trial] Could not request a trial', error);
    return NextResponse.json({ success: false, error: 'Could not request a trial. Please try again.' }, { status: 503 });
  }
}
