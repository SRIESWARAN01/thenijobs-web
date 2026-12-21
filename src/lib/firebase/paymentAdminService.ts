import type { DocumentData } from 'firebase-admin/firestore';
import {
  AI_CONNECTION_FEE_INR, ALL_VALID_PLAN_PRICES, SEEKER_PUBLIC_PROFILE_FEE_INR,
  URGENT_HIRING_DURATION_HOURS, VALID_URGENT_FEES,
} from '@/lib/constants';
import { isDocumentId } from '@/lib/api/session';
import { BUSINESS_OWNER_ROLES, canManageCompanyJobs, isApprovedCompany, isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { getDeterministicBillingSlogan } from '@/lib/billing/sloganLibrary';
import { isJobExpired, PUBLIC_JOB_STATUSES } from '@/lib/seo/expiredJobUtils';
import { toDate } from '@/lib/firestoreTime';
import { detectTalukFromJob, dispatchTalukWhatsAppBroadcast, generateUrgentJobWhatsAppBroadcast } from '@/lib/urgentJobBroadcast';
import { sendAdminPaymentWhatsAppAlert } from '@/lib/notifications/adminWhatsAppAlert';
import type { ReceiptData } from '@/lib/pdf/receiptGenerator';
import { getAdminFirestore } from './firebaseAdmin';
import { createGatewayOrder, fetchRazorpayPayment, PaymentError, type PaymentPurpose, type RazorpayPayment } from './razorpay';
import { getSubscriptionCatalog } from './subscriptionCatalog';

type OrderInput = { planSlug?: unknown; companyId?: unknown; amount?: unknown; fee?: unknown; jobId?: unknown };

interface CheckoutOrder {
  version: 1;
  purpose: PaymentPurpose;
  userId: string;
  companyId: string;
  jobId: string;
  planSlug: string;
  planName: string;
  amountPaise: number;
  currency: 'INR';
  mode: 'test' | 'live';
  createdAt: Date;
  paymentId?: string;
}

const paymentPlanNames = {
  'seeker-public-profile': 'Public Profile — 1 Year',
  'ai-connection-fee': 'AI Connection',
  'urgent-badge': '48-Hour Urgent Hiring Spotlight',
};

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
});
const dateTimeFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

function isSeekerPlan(plan: string): boolean {
  return plan === 'seeker_pro' || plan === 'seeker-premium';
}

function isPublicJob(job: DocumentData): boolean {
  return PUBLIC_JOB_STATUSES.includes(job.status) && !isJobExpired(job).isExpired;
}

export async function createCheckoutOrder(uid: string, purpose: PaymentPurpose, input: OrderInput) {
  const db = getAdminFirestore();
  const user = (await db.collection('users').doc(uid).get()).data();
  if (!user || isBillingAccountBlocked(user)) throw new PaymentError(403, 'This account cannot start checkout.');

  let companyId = '';
  let jobId = '';
  let planSlug: string = purpose;
  let planName: string;
  let amount: number;

  if (purpose === 'subscription') {
    planSlug = typeof input.planSlug === 'string' ? input.planSlug.trim().toLowerCase().replace(/^subscription_/, '') : '';
    if (isSeekerPlan(planSlug)) {
      if (user.role !== 'job_seeker') throw new PaymentError(403, 'A job seeker account is required for this plan.');
      amount = ALL_VALID_PLAN_PRICES[planSlug];
      planName = 'Pro Candidate';
    } else {
      if (!BUSINESS_OWNER_ROLES.includes(user.role)) throw new PaymentError(403, 'A business owner account is required for this plan.');
      const { plans } = await getSubscriptionCatalog();
      const plan = plans.find((item) => item.slug === planSlug && item.isActive);
      if (!plan || plan.price <= 0) throw new PaymentError(400, 'This plan is not available for checkout.');
      amount = plan.price;
      planName = plan.name;

      if (input.companyId) {
        if (!isDocumentId(input.companyId)) throw new PaymentError(400, 'Invalid company reference.');
        companyId = input.companyId;
      } else if (isDocumentId(user.companyId)) {
        companyId = user.companyId;
      } else {
        const owned = await db.collection('companies').where('ownerId', '==', uid).limit(2).get();
        if (owned.size > 1) throw new PaymentError(409, 'Select the company to bill before starting checkout.');
        companyId = owned.docs[0]?.id ?? '';
      }

      if (companyId) {
        const company = (await db.collection('companies').doc(companyId).get()).data();
        if (!company || company.ownerId !== uid || isBillingAccountBlocked(company)) {
          throw new PaymentError(403, 'Only the company owner can purchase its subscription.');
        }
      } else if (user.role !== 'business_owner') {
        throw new PaymentError(409, 'Complete company registration before purchasing a subscription.');
      }
      if (user.subscriptionStatus === 'pending_admin_approval' && user.paymentStatus === 'paid') {
        throw new PaymentError(409, 'A payment is already on record. Please wait for approval before paying again.');
      }
    }
    if (input.amount !== undefined && input.amount !== amount) {
      throw new PaymentError(409, `The current price is ₹${amount}. Refresh the plan page before checking out.`);
    }
  } else if (purpose === 'urgent-badge') {
    if (!isDocumentId(input.jobId) || !VALID_URGENT_FEES.some((fee) => fee === Number(input.fee))) {
      throw new PaymentError(400, 'Select a job and a valid spotlight tier.');
    }
    jobId = input.jobId;
    const job = (await db.collection('jobs').doc(jobId).get()).data();
    if (!job || !isDocumentId(job.companyId) || !isPublicJob(job)) {
      throw new PaymentError(404, 'This job is not available for a spotlight.');
    }
    companyId = job.companyId;
    const company = (await db.collection('companies').doc(companyId).get()).data();
    if (!company || !canManageCompanyJobs(uid, user, company)) {
      throw new PaymentError(403, 'You cannot purchase a spotlight for this job.');
    }
    amount = Number(input.fee);
    planName = paymentPlanNames[purpose];
  } else {
    if (purpose === 'seeker-public-profile' && user.role !== 'job_seeker') {
      throw new PaymentError(403, 'A job seeker account is required.');
    }
    amount = purpose === 'seeker-public-profile' ? SEEKER_PUBLIC_PROFILE_FEE_INR : AI_CONNECTION_FEE_INR;
    planName = paymentPlanNames[purpose];
  }

  const amountPaise = Math.round(amount * 100);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new PaymentError(400, 'Invalid checkout amount.');
  const gateway = await createGatewayOrder(amountPaise, { purpose, userId: uid, companyId, jobId, planSlug });
  const order: CheckoutOrder = {
    version: 1, purpose, userId: uid, companyId, jobId, planSlug, planName, amountPaise,
    currency: 'INR', mode: gateway.mode, createdAt: new Date(),
  };
  await db.collection('orders').doc(gateway.orderId).create({
    ...order, orderId: gateway.orderId, amount, status: 'created', updatedAt: order.createdAt,
  });
  return { ...gateway, amount, amountPaise, currency: order.currency, isRazorpay: true };
}

export function buildReceiptDataFromPayment(payment: DocumentData): ReceiptData {
  const paidAt = toDate(payment.createdAt);
  const startDate = toDate(payment.startDate);
  const endDate = toDate(payment.expiryDate);
  return {
    receiptNo: payment.receiptNo || payment.receiptNumber || `THENI-REC-${String(payment.paymentId || '').slice(-6).toUpperCase()}`,
    paymentId: payment.paymentId || '',
    orderId: payment.orderId || '',
    amount: Number(payment.amount) || 0,
    planName: payment.planName || payment.plan || 'Payment',
    planSlug: payment.plan || payment.purpose || '',
    date: payment.date || (paidAt ? dateTimeFormat.format(paidAt) : ''),
    startDate: payment.startDateStr || (startDate ? dateFormat.format(startDate) : ''),
    expiryDate: payment.expiryDateStr || (endDate ? dateFormat.format(endDate) : ''),
    billedTo: payment.companyName || payment.userName || '',
    address: payment.companyAddress || '',
    phone: payment.companyPhone || payment.userPhone || '',
    email: payment.userEmail || '',
    gst: payment.companyGst || '',
    paymentMethod: payment.paymentMethod || 'Razorpay',
    status: payment.activationStatus === 'active' || !payment.activationStatus ? 'PAID / ACTIVE' : 'PAID',
    sloganId: payment.sloganId,
    sloganText: payment.sloganText,
    sloganLanguage: payment.sloganLanguage,
    sloganCycle: payment.sloganCycle,
  };
}

export function isOrderPayment(payment: RazorpayPayment, orderId: string, order: CheckoutOrder, mode: CheckoutOrder['mode']) {
  return payment.order_id === orderId && payment.currency === order.currency &&
    payment.amount === order.amountPaise && mode === order.mode;
}

function startAfter(previousEnd: unknown, now: Date): Date {
  const end = toDate(previousEnd as Parameters<typeof toDate>[0]);
  return end && end > now ? end : now;
}

export async function recordVerifiedPayment({
  orderId, paymentId, uid, purpose, source,
}: {
  orderId: string;
  paymentId: string;
  uid?: string;
  purpose?: PaymentPurpose;
  source: 'client_verify' | 'webhook' | 'reconcile';
}) {
  const db = getAdminFirestore();
  const orderRef = db.collection('orders').doc(orderId);
  const paymentRef = db.collection('payments').doc(paymentId);

  function getOrder(data: DocumentData | undefined): CheckoutOrder {
    if (data?.version !== 1 || (uid && data.userId !== uid) || (purpose && data.purpose !== purpose)) {
      throw new PaymentError(404, 'Checkout order was not found.');
    }
    if (data.paymentId && data.paymentId !== paymentId) {
      throw new PaymentError(409, 'This order already has a recorded payment.');
    }
    return data as CheckoutOrder;
  }

  const order = getOrder((await orderRef.get()).data());
  if (order.paymentId === paymentId) {
    const receipt = (await paymentRef.get()).data();
    if (receipt?.orderId === orderId && receipt.status === 'captured') {
      return { status: 'captured' as const, alreadyProcessed: true, payment: receipt };
    }
  }

  const gateway = await fetchRazorpayPayment(paymentId);
  if (!isOrderPayment(gateway.data, orderId, order, gateway.mode)) {
    throw new PaymentError(409, 'The gateway payment does not match this order.');
  }
  if (gateway.data.status !== 'captured' && gateway.data.status !== 'failed') {
    return { status: 'pending' as const };
  }

  const now = new Date();
  const result = await db.runTransaction(async (transaction) => {
    const currentOrder = getOrder((await transaction.get(orderRef)).data());
    if (!isOrderPayment(gateway.data, orderId, currentOrder, gateway.mode)) {
      throw new PaymentError(409, 'The gateway payment does not match this order.');
    }

    const existingPayment = (await transaction.get(paymentRef)).data();
    if (existingPayment && (existingPayment.orderId !== orderId || existingPayment.userId !== currentOrder.userId)) {
      throw new PaymentError(409, 'Payment is already associated with a different order.');
    }
    if (existingPayment?.status === 'captured' || existingPayment?.status === 'paid') {
      return { status: 'captured' as const, alreadyProcessed: true, payment: existingPayment };
    }

    const { userId, companyId, jobId, purpose, planSlug, planName, amountPaise, mode } = currentOrder;
    const amount = amountPaise / 100;
    const paymentMethod = gateway.data.method?.toUpperCase() || 'Razorpay';
    const basePayment = {
      orderId, paymentId, userId, companyId, jobId, purpose, plan: planSlug, planName,
      amount, currency: currentOrder.currency, mode, paymentMethod, source,
      updatedAt: now, createdAt: now,
    };
    if (gateway.data.status === 'failed') {
      if (!existingPayment) transaction.create(paymentRef, { ...basePayment, status: 'failed' });
      return { status: 'failed' as const };
    }

    const userRef = db.collection('users').doc(userId);
    const companyRef = companyId ? db.collection('companies').doc(companyId) : undefined;
    const user = (await transaction.get(userRef)).data();
    const company = companyRef ? (await transaction.get(companyRef)).data() : undefined;
    const seekerPlan = isSeekerPlan(planSlug);
    const needsSeeker = seekerPlan || purpose === 'seeker-public-profile';
    const seekerRef = needsSeeker ? db.collection('seekerProfiles').doc(userId) : undefined;
    const jobRef = jobId ? db.collection('jobs').doc(jobId) : undefined;
    const seeker = seekerRef ? (await transaction.get(seekerRef)).data() : undefined;
    const job = jobRef ? (await transaction.get(jobRef)).data() : undefined;
    const receiptNo = `THENI-REC-${paymentId.slice(-6).toUpperCase()}`;
    const businessPlan = purpose === 'subscription' && !seekerPlan;
    let activationStatus = 'active';
    let expiryDate: Date | null = null;
    let startDate: Date | null = null;

    if (!user || isBillingAccountBlocked(user) ||
        (needsSeeker && user.role !== 'job_seeker') ||
        (businessPlan && (!BUSINESS_OWNER_ROLES.includes(user.role) ||
          (companyRef && (!company || company.ownerId !== userId || isBillingAccountBlocked(company)))))) {
      activationStatus = 'needs_review';
    } else if (businessPlan) {
      if ((!company && user.approvalStatus !== 'approved') || (company && !isApprovedCompany(company))) {
        if (user.paymentStatus === 'paid' && user.subscriptionStatus === 'pending_admin_approval') {
          activationStatus = 'needs_review';
        } else {
          activationStatus = 'pending_admin_approval';
          transaction.update(userRef, {
            subscriptionPlan: planSlug, selectedPlan: planSlug, paymentStatus: 'paid', paidAt: now,
            subscriptionStatus: 'pending_admin_approval', paymentId, paymentAmount: amount,
            paymentReceiptNumber: receiptNo, updatedAt: now,
          });
        }
      } else {
        const currentPlan = company?.subscriptionPlan ?? user.subscriptionPlan;
        startDate = currentPlan === planSlug
          ? startAfter(company?.subscriptionEndDate ?? user.planEndDate, now) : now;
        expiryDate = new Date(startDate);
        expiryDate.setUTCFullYear(expiryDate.getUTCFullYear() + 1);
        const updates = {
          subscriptionPlan: planSlug, subscriptionStatus: 'active', paymentStatus: 'paid',
          accountStatus: 'active', subscriptionStartDate: now, subscriptionEndDate: expiryDate,
          latestSubscriptionPaymentId: paymentId, isPremium: true, updatedAt: now,
        };
        if (companyRef) transaction.update(companyRef, { ...updates, websiteStatus: 'active' });
        transaction.update(userRef, {
          ...updates, selectedPlan: planSlug, paidAt: now, planStartDate: now, planEndDate: expiryDate,
        });
      }
    } else if (needsSeeker && seekerRef) {
      startDate = startAfter(seekerPlan ? seeker?.premiumEndDate : seeker?.publicProfilePaidUntil, now);
      expiryDate = new Date(startDate);
      if (seekerPlan) {
        expiryDate.setUTCMonth(expiryDate.getUTCMonth() + 3);
        transaction.set(seekerRef, { isPremium: true, premiumStartDate: now, premiumEndDate: expiryDate, updatedAt: now }, { merge: true });
        transaction.update(userRef, { isPremium: true, subscriptionPlan: planSlug, subscriptionStatus: 'active', updatedAt: now });
      } else {
        expiryDate.setUTCFullYear(expiryDate.getUTCFullYear() + 1);
        transaction.set(seekerRef, {
          isPortfolioPublic: true, publicProfilePaidUntil: expiryDate, publicProfilePaymentId: paymentId, updatedAt: now,
        }, { merge: true });
      }
    } else if (purpose === 'ai-connection-fee') {
      transaction.set(db.collection('aiConnections').doc(userId), {
        feePaid: true, feePaidVia: 'razorpay', feePaidAt: now,
      }, { merge: true });
    } else if (jobRef && job && company && job.companyId === companyId &&
        canManageCompanyJobs(userId, user, company) && isPublicJob(job)) {
      startDate = startAfter(job.urgentUntil, now);
      expiryDate = new Date(startDate.getTime() + URGENT_HIRING_DURATION_HOURS * 3_600_000);
      transaction.update(jobRef, {
        isUrgent: true, urgentUntil: expiryDate.toISOString(), urgentPurchasedAt: now.toISOString(),
        urgentFeePaid: amount, urgentPaymentId: paymentId, urgentTier: amount === 149 ? 'super_spotlight' : 'standard_spotlight',
        urgentDurationHours: URGENT_HIRING_DURATION_HOURS, updatedAt: now,
      });
    } else {
      activationStatus = 'needs_review';
    }

    const billingModel = `subscription_${planSlug}`;
    const slogan = getDeterministicBillingSlogan(orderId);
    const shareableJob = purpose === 'urgent-badge' && expiryDate && job
      ? {
        id: jobId, title: job.title || 'Urgent Position', location: job.location || 'Theni',
        companyName: job.companyName || company?.name || '', description: job.description || '',
        district: job.district || '', salary: job.salary || '', salaryMin: job.salaryMin || 0,
        salaryMax: job.salaryMax || 0, openings: job.openings || 0, jobType: job.jobType || '',
      }
      : null;
    const payment = {
      ...basePayment, status: 'captured', activationStatus, receiptNo, startDate, expiryDate,
      date: dateTimeFormat.format(now), startDateStr: startDate ? dateFormat.format(startDate) : '',
      expiryDateStr: expiryDate ? dateFormat.format(expiryDate) : '',
      companyName: company?.name || '', companyAddress: company?.address || '',
      companyGst: company?.gstNumber || '', companyPhone: company?.phone || '',
      userName: user?.displayName || user?.fullName || '', userEmail: user?.email || '',
      userPhone: user?.phone || '', billingModel, sloganId: slogan.sloganId, sloganText: slogan.sloganText,
      sloganLanguage: slogan.sloganLanguage, sloganCycle: slogan.sloganCycle, shareableJob,
    };

    transaction.set(paymentRef, payment, { merge: true });
    transaction.update(orderRef, { status: 'paid', paymentId, receiptNo, paidAt: now, updatedAt: now });
    if (purpose === 'subscription') {
      transaction.create(db.collection('subscriptions').doc(`sub_${paymentId}`), {
        subscriptionId: `sub_${paymentId}`, userId, companyId, companyName: payment.companyName,
        plan: planSlug, planName, status: activationStatus, amount, currency: payment.currency,
        paymentStatus: 'paid', paymentMethod, paymentId, orderId, receiptNo, autoRenew: false,
        startDate, endDate: expiryDate, sloganId: payment.sloganId, sloganText: payment.sloganText,
        createdAt: now, updatedAt: now,
      });
    }
    if (user) {
      transaction.create(db.collection('notifications').doc(`payment_${paymentId}`), {
        userId, type: 'system', title: 'Payment confirmed',
        message: activationStatus === 'active' ? `${planName} payment received.` : `${planName} payment received. Activation is awaiting review.`,
        actionUrl: businessPlan ? '/employer/billing' : needsSeeker ? '/seeker/subscription' : '/profile',
        read: false, createdAt: now,
      });
    }
    return { status: 'captured' as const, alreadyProcessed: false, payment };
  });

  if (result.status === 'captured' && !result.alreadyProcessed && order.mode === 'live') {
    const { payment } = result;
    if (payment.shareableJob && payment.amount === 149) {
      await dispatchTalukWhatsAppBroadcast(payment.shareableJob, {
        feePaid: payment.amount, userId: order.userId, paymentId,
      }).catch(() => console.warn('[Checkout] Spotlight notification could not be dispatched.'));
    }
    if (order.purpose === 'subscription') {
      await sendAdminPaymentWhatsAppAlert({
        companyName: payment.companyName, ownerName: payment.userName, planName: order.planName,
        amount: payment.amount, paymentId, date: payment.date, status: 'SUCCESSFUL',
      }).catch(() => console.warn('[Checkout] Admin payment alert could not be dispatched.'));
    }
  }
  return result;
}

export function formatVerifiedPayment(payment: DocumentData) {
  const receiptData = buildReceiptDataFromPayment(payment);
  const target = payment.shareableJob;
  const taluk = target ? detectTalukFromJob(target) : null;
  const broadcastText = target ? generateUrgentJobWhatsAppBroadcast(target) : '';
  return {
    success: true,
    isPaid: true,
    status: 'captured',
    activationStatus: payment.activationStatus || 'active',
    paymentId: receiptData.paymentId,
    orderId: receiptData.orderId,
    receiptNo: receiptData.receiptNo,
    amount: receiptData.amount,
    planSlug: receiptData.planSlug,
    planName: receiptData.planName,
    startDate: receiptData.startDate,
    expiryDate: receiptData.expiryDate,
    receiptData,
    ...(taluk && {
      urgentUntil: toDate(payment.expiryDate)?.toISOString(),
      channelName: taluk.channelName,
      channelTamilName: taluk.channelTamilName,
      channelUrl: taluk.channelUrl,
      directWhatsAppShareUrl: `https://wa.me/?text=${encodeURIComponent(broadcastText)}`,
      whatsAppBroadcastText: broadcastText,
    }),
  };
}
