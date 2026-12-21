import { NextResponse } from 'next/server';
import { verifySession, isDocumentId } from '@/lib/api/session';
import { canManageCompanyJobs } from '@/lib/business/companyAccess';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { isPrivateSeekerProfile, projectPublicSeekerProfile } from '@/lib/portfolio/publicSeekerProfile';
import { toDate } from '@/lib/firestoreTime';

export async function GET(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;

  try {
    const db = getAdminFirestore();
    const user = (await db.collection('users').doc(session.uid).get()).data();
    const requestedCompany = new URL(request.url).searchParams.get('companyId');
    const companyId = requestedCompany || user?.companyId ||
      (await db.collection('companies').where('ownerId', '==', session.uid).limit(1).get()).docs[0]?.id;
    const denied = () => NextResponse.json({ success: false, error: 'Talent search requires an approved company.' }, { status: 403 });
    if (!isDocumentId(companyId)) return denied();
    const company = (await db.collection('companies').doc(companyId).get()).data();
    if (!company || !canManageCompanyJobs(session.uid, user, company)) return denied();

    const endDate = toDate(company.subscriptionEndDate || company.planEndDate);
    const showContact = company.paymentStatus === 'paid' && company.subscriptionStatus === 'active' &&
      endDate !== null && endDate > new Date() && ['premium', 'enterprise'].includes(company.subscriptionPlan);
    const candidates = await db.collection('seekerProfiles').limit(200).get();
    return NextResponse.json({
      success: true,
      showContact,
      candidates: candidates.docs.flatMap((doc) => {
        const profile = doc.data();
        if (isPrivateSeekerProfile(profile) || profile.privacySettings?.hideFromEmployers === true) return [];
        return [{ id: doc.id, ...projectPublicSeekerProfile(profile, showContact) }];
      }),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[Talent Search] Could not load candidate summaries', error);
    return NextResponse.json({ success: false, error: 'Talent search is temporarily unavailable.' }, { status: 503 });
  }
}
