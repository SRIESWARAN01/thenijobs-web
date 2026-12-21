import { getAdminFirestore } from './firebaseAdmin';
import { toDate } from '@/lib/firestoreTime';
import { invalidateListings } from '@/lib/seo/publicCache';

export async function reconcileExpiredCompany(companyId: string, now: Date, requester?: string) {
  const db = getAdminFirestore();
  const companyRef = db.collection('companies').doc(companyId);
  const result = await db.runTransaction(async (transaction) => {
    const company = (await transaction.get(companyRef)).data();
    if (!company || (requester && company.ownerId !== requester)) return 'not_found' as const;
    if (['trial_expired', 'subscription_expired', 'suspended'].includes(company.subscriptionStatus) ||
        company.accountStatus === 'suspended' || company.approvalStatus === 'rejected' ||
        ['pending', 'rejected'].includes(company.verificationStatus)) return 'unchanged' as const;

    const paid = company.paymentStatus === 'paid';
    const expiryDate = toDate(paid ? company.subscriptionEndDate || company.planEndDate : company.trialEndDate || company.trialEndsAt);
    if (!expiryDate || expiryDate > now) return 'unchanged' as const;

    const userRef = company.ownerId ? db.collection('users').doc(company.ownerId) : null;
    const owner = userRef ? (await transaction.get(userRef)).data() : undefined;
    const status = paid ? 'subscription_expired' : 'trial_expired';
    const updates = { subscriptionStatus: status, accountStatus: 'suspended', updatedAt: now };
    transaction.update(companyRef, { ...updates, websiteStatus: 'suspended' });
    if (owner && userRef) {
      const ownerEnd = toDate(paid ? owner.subscriptionEndDate || owner.planEndDate : owner.trialEndDate || owner.trialEndsAt);
      if (owner.companyId === companyId && (!ownerEnd || ownerEnd <= now) &&
          !['rejected', 'banned', 'disabled'].includes(owner.accountStatus) &&
          owner.subscriptionStatus !== 'suspended') {
        transaction.update(userRef, updates);
      }
      const expiryKey = `${companyId}_${expiryDate.getTime()}`;
      transaction.set(db.collection('notifications').doc(`expiry_${expiryKey}`), {
        userId: company.ownerId, type: 'system',
        title: paid ? 'Subscription expired' : 'Free trial expired',
        message: `Your ${paid ? 'subscription' : 'trial'} for ${company.name || 'your company'} has ended.`,
        actionUrl: '/employer/billing', read: false, createdAt: now,
      });
    }
    if (paid && company.latestSubscriptionPaymentId) {
      const subscriptionRef = db.collection('subscriptions').doc(`sub_${company.latestSubscriptionPaymentId}`);
      transaction.set(subscriptionRef, { status: 'expired', updatedAt: now }, { merge: true });
    }
    return status;
  });
  if (result === 'trial_expired' || result === 'subscription_expired') invalidateListings('companies');
  return result;
}
