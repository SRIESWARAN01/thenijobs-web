import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/api/cronAuth';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { reconcileExpiredCompany } from '@/lib/firebase/subscriptionExpiry';

export async function GET(request: Request) {
  if (!verifyCronAuth(request)) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  try {
    const now = new Date();
    const companies = getAdminFirestore().collection('companies');
    const [trials, paid] = await Promise.all([
      companies.where('trialEndDate', '<=', now).get(),
      companies.where('subscriptionEndDate', '<=', now).get(),
    ]);
    const companyIds = [...new Set([...trials.docs, ...paid.docs]
      .filter((company) => company.data().accountStatus !== 'suspended')
      .map((company) => company.id))];
    const counts = { trialExpired: 0, paidExpired: 0 };
    for (let i = 0; i < companyIds.length; i += 20) {
      const statuses = await Promise.all(companyIds.slice(i, i + 20).map((id) => reconcileExpiredCompany(id, now)));
      counts.trialExpired += statuses.filter((status) => status === 'trial_expired').length;
      counts.paidExpired += statuses.filter((status) => status === 'subscription_expired').length;
    }
    return NextResponse.json(counts);
  } catch (error) {
    console.error('[Subscription Cron] Failed to process expirations', error);
    return NextResponse.json({ error: 'Could not check subscription expirations.' }, { status: 503 });
  }
}

export const POST = GET;
