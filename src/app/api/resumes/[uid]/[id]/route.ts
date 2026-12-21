import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { canManageCompanyJobs, isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { resumeBucket, resumePath, resumeUrl } from '@/lib/firebase/resumeStorage';

interface RouteParams { params: Promise<{ uid: string; id: string }> }
const validId = (value: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const notFound = () => NextResponse.json({ error: 'Resume not found.' }, { status: 404 });

export async function GET(request: Request, { params }: RouteParams) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { uid, id } = await params;
  if (!isDocumentId(uid) || !validId(id)) return notFound();

  try {
    const db = getAdminFirestore();
    if (session.uid !== uid) {
      const requester = (await db.collection('users').doc(session.uid).get()).data();
      if (!requester || isBillingAccountBlocked(requester)) return notFound();
      if (!['admin', 'super_admin'].includes(requester.role)) {
        const applicationId = new URL(request.url).searchParams.get('applicationId');
        if (!isDocumentId(applicationId)) return notFound();
        const application = (await db.collection('applications').doc(applicationId).get()).data();
        if (!application || application.seekerId !== uid || application.resumeUrl !== resumeUrl(uid, id) ||
            !isDocumentId(application.companyId)) return notFound();
        const company = (await db.collection('companies').doc(application.companyId).get()).data();
        if (!company || !canManageCompanyJobs(session.uid, requester, company)) return notFound();
      }
    }
    const profile = (await db.collection('seekerProfiles').doc(uid).get()).data();
    const listed = Array.isArray(profile?.resumes) && profile.resumes.some((resume) => resume?.storagePath === resumePath(uid, id));
    if (!listed) return notFound();
    const [pdf] = await resumeBucket().file(resumePath(uid, id)).download();
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Resume.pdf"',
        'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 404) return notFound();
    console.error('[Resume] Download failed', error);
    return NextResponse.json({ error: 'Could not download the resume.' }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: RouteParams) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { uid, id } = await params;
  if (uid !== session.uid || !validId(id)) return notFound();
  try {
    const db = getAdminFirestore();
    const ref = db.collection('seekerProfiles').doc(uid);
    const file = resumeBucket().file(resumePath(uid, id));
    await file.delete({ ignoreNotFound: true });
    await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data();
      if (!Array.isArray(current?.resumes)) return;
      const remaining = current.resumes.filter((resume) => resume?.id !== id);
      if (remaining.length > 0 && !remaining.some((resume) => resume.isDefault)) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      transaction.update(ref, { resumes: remaining, updatedAt: new Date() });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Resume] Unable to remove resume', error);
    return NextResponse.json({ error: 'Could not remove the resume. Please retry.' }, { status: 503 });
  }
}
