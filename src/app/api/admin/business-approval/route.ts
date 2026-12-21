import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { isDocumentId } from '@/lib/api/session';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { BUSINESS_OWNER_ROLES, isApprovedCompany } from '@/lib/business/companyAccess';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { toDate } from '@/lib/firestoreTime';
import { FREE_TRIAL_DURATION_DAYS } from '@/lib/constants';
import { invalidateListings } from '@/lib/seo/publicCache';

export async function POST(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  const { companyId, userId } = await safeReadRequestBody<{ companyId?: unknown; userId?: unknown }>(request, {});
  if (companyId !== undefined ? !isDocumentId(companyId) : !isDocumentId(userId)) {
    return NextResponse.json({ success: false, error: 'A valid company or business owner is required.' }, { status: 400 });
  }
  try {
    const db = getAdminFirestore();
    const now = new Date();
    const result = await db.runTransaction(async (transaction) => {
      let companyRef = isDocumentId(companyId) ? db.collection('companies').doc(companyId) : undefined;
      let company = companyRef ? (await transaction.get(companyRef)).data() : undefined;
      if (companyRef && !company) return NextResponse.json({ success: false, error: 'Company not found.' }, { status: 404 });
      const targetUid = company ? company.ownerId : userId;
      const userRef = isDocumentId(targetUid) ? db.collection('users').doc(targetUid) : undefined;
      const user = userRef ? (await transaction.get(userRef)).data() : undefined;

      if (!companyRef && user) {
        const linked = user.companyId || user.employerApplication?.companyId;
        if (isDocumentId(linked)) {
          const candidate = db.collection('companies').doc(linked);
          const data = (await transaction.get(candidate)).data();
          if (data?.ownerId === targetUid) {
            companyRef = candidate;
            company = data;
          }
        }
      }

      const isBusiness = Boolean(user && (BUSINESS_OWNER_ROLES.includes(user.role) || (company && user.role === 'job_seeker')));
      if (!company && !isBusiness) return NextResponse.json({ success: false, error: 'Business owner not found.' }, { status: 404 });
      if ((!company || isApprovedCompany(company)) && (!isBusiness || user?.approvalStatus === 'approved')) {
        return NextResponse.json({ success: true, alreadyApproved: true });
      }
      if (user && ['banned', 'disabled'].includes(user.status)) {
        return NextResponse.json({ success: false, error: 'Restore the account before reviewing the business.' }, { status: 409 });
      }

      const paymentId = isBusiness ? user?.paymentId : undefined;
      const pendingSubRef = isDocumentId(paymentId) ? db.collection('subscriptions').doc(`sub_${paymentId}`) : undefined;
      const paidOrder = pendingSubRef ? (await transaction.get(pendingSubRef)).data() : undefined;
      const paymentRef = paidOrder ? db.collection('payments').doc(paymentId) : undefined;
      const payment = paymentRef ? (await transaction.get(paymentRef)).data() : undefined;
      const pendingPaid = Boolean(paidOrder?.status === 'pending_admin_approval' &&
        payment?.status === 'captured' && payment.userId === targetUid &&
        (!payment.companyId || payment.companyId === companyRef?.id));
      const existingPaid = company?.paymentStatus === 'paid' ||
        (isBusiness && user?.paymentStatus === 'paid' && ['active', 'subscription_expired'].includes(user.subscriptionStatus));
      if (isBusiness && user?.paymentStatus === 'paid' && !pendingPaid && !existingPaid) {
        return NextResponse.json({ success: false, error: 'Review the existing payment before approving this account.' }, { status: 409 });
      }
      const endDate = toDate(company?.subscriptionEndDate || user?.subscriptionEndDate || user?.planEndDate);
      const trialStart = toDate(company?.trialStartDate || user?.trialStartDate || user?.trialStartedAt);
      const trialEnd = toDate(company?.trialEndDate || user?.trialEndDate || user?.trialEndsAt);
      const trialRef = isDocumentId(targetUid) ? db.collection('subscriptions').doc(`trial_${targetUid}`) : undefined;
      const trial = trialRef ? (await transaction.get(trialRef)).data() : undefined;
      const shouldStartTrial = !pendingPaid && !existingPaid && !trialStart && !trialEnd && !user?.hasUsedFreeTrial && !trial;
      const activationEnd = pendingPaid ? new Date(now) : endDate;
      if (pendingPaid && activationEnd) activationEnd.setUTCFullYear(activationEnd.getUTCFullYear() + 1);
      const activeTrialEnd = shouldStartTrial ? new Date(now.getTime() + FREE_TRIAL_DURATION_DAYS * 86_400_000) : trialEnd;
      const hasPaidPlan = pendingPaid || existingPaid;
      const isCurrent = hasPaidPlan ? Boolean(activationEnd && activationEnd > now) : Boolean(activeTrialEnd && activeTrialEnd > now);
      const subscriptionPlan = hasPaidPlan
        ? (pendingPaid ? paidOrder?.plan : company?.subscriptionPlan || user?.subscriptionPlan) || 'standard'
        : 'standard';
      const common = {
        approvalStatus: 'approved', adminApprovedAt: now, approvedBy: admin.uid, updatedAt: now,
        accountStatus: isCurrent ? (hasPaidPlan ? 'active' : 'trial_active') : 'suspended',
        subscriptionStatus: hasPaidPlan
          ? (isCurrent ? 'active' : 'subscription_expired') : (isCurrent ? 'trial' : 'trial_expired'),
        subscriptionPlan,
        paymentStatus: hasPaidPlan ? 'paid' : 'not_required',
        ...(hasPaidPlan && activationEnd && {
          subscriptionStartDate: pendingPaid ? now : company?.subscriptionStartDate || user?.subscriptionStartDate || now,
          subscriptionEndDate: activationEnd,
        }),
        ...(!hasPaidPlan && activeTrialEnd && { trialStartDate: trialStart || now, trialEndDate: activeTrialEnd }),
      };
      if (companyRef) {
        transaction.update(companyRef, {
          ...common, verificationStatus: 'verified', isVerified: true, isActive: true,
          rejectionReason: '', websiteStatus: isCurrent ? 'active' : 'suspended',
          ...(pendingPaid && { latestSubscriptionPaymentId: paymentId }),
        });
      }
      if (isBusiness && userRef) {
        transaction.update(userRef, {
          ...common, role: user?.role === 'job_seeker' ? 'employer' : user?.role,
          ...(companyRef && { companyId: companyRef.id }),
          isEmployer: true, canPostJobs: Boolean(companyRef && isCurrent), approvedAt: now, rejectionReason: '',
          ...(!hasPaidPlan && activeTrialEnd && { hasUsedFreeTrial: true, trialEligible: false }),
          ...(hasPaidPlan && activationEnd && { planStartDate: common.subscriptionStartDate || now, planEndDate: activationEnd }),
          ...(user?.employerApplication && { 'employerApplication.status': 'approved' }),
        });
        transaction.create(db.collection('notifications').doc(), {
          userId: targetUid, type: 'system', title: 'Business approved',
          message: isCurrent ? 'Your business is approved and your plan is available.' : 'Your business is approved. Select a plan to resume paid features.',
          actionUrl: '/employer/dashboard', read: false, createdAt: now,
        });
      }
      if (pendingPaid && pendingSubRef && paymentRef) {
        transaction.update(pendingSubRef, {
          companyId: companyRef?.id || '', status: 'active', startDate: now, endDate: activationEnd, updatedAt: now,
        });
        transaction.update(paymentRef, {
          companyId: companyRef?.id || '', activationStatus: 'active', startDate: now, expiryDate: activationEnd,
          updatedAt: now,
        });
      } else if (shouldStartTrial && isBusiness && trialRef) {
        transaction.create(trialRef, {
          userId: targetUid, companyId: companyRef?.id || '', companyName: company?.name || '', plan: 'standard',
          status: 'trial', paymentStatus: 'free_trial', paymentMethod: `FREE_TRIAL_${FREE_TRIAL_DURATION_DAYS}_DAYS`, amount: 0,
          startDate: now, endDate: activeTrialEnd, autoRenew: false, createdAt: now, updatedAt: now,
        });
      } else if (trialRef && trial && companyRef && !trial.companyId) {
        transaction.update(trialRef, { companyId: companyRef.id, companyName: company?.name || '', updatedAt: now });
      }
      transaction.create(db.collection('activityLogs').doc(), {
        userId: admin.uid, action: 'Approved business', targetId: companyRef?.id || targetUid,
        target: company?.name || user?.displayName || 'Business', timestamp: now,
      });
      return NextResponse.json({ success: true, companyId: companyRef?.id });
    });
    if (result.ok) invalidateListings('companies');
    return result;
  } catch (error) {
    console.error('[Admin] Could not approve business', error);
    return NextResponse.json({ success: false, error: 'Could not approve this business.' }, { status: 503 });
  }
}
