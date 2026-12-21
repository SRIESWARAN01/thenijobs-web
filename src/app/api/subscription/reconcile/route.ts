import { NextResponse } from 'next/server';
import { reconcileExpiredCompany } from '@/lib/firebase/subscriptionExpiry';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { safeReadRequestBody } from '@/lib/api/safeResponse';

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { companyId } = await safeReadRequestBody<{ companyId?: unknown }>(request, {});
  if (!isDocumentId(companyId)) return NextResponse.json({ success: false, error: 'Invalid company reference.' }, { status: 400 });
  try {
    const status = await reconcileExpiredCompany(companyId, new Date(), session.uid);
    if (status === 'not_found') return NextResponse.json({ success: false, error: 'Company not found.' }, { status: 404 });
    return NextResponse.json({ success: true, reconciled: status !== 'unchanged', status });
  } catch (error) {
    console.error('[Subscription] Could not reconcile expiry', error);
    return NextResponse.json({ success: false, error: 'Could not reconcile subscription.' }, { status: 503 });
  }
}
