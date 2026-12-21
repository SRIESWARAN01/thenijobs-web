import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { canManageCompanyJobs, isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { getAdminFirestore, FieldValue } from '@/lib/firebase/firebaseAdmin';
import { isJobExpired, PUBLIC_JOB_STATUSES } from '@/lib/seo/expiredJobUtils';
import { isDirectoryCompany } from '@/lib/seo/publicListings';

const employerStatuses = ['applied', 'shortlisted', 'interview_scheduled', 'selected', 'rejected'];
const reply = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });

function text(value: unknown, length: number) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { jobId, coverLetter, appliedVia, name, phone, taluk, qualification, experience } =
    await safeReadRequestBody<Record<string, unknown>>(request, {});
  if (!isDocumentId(jobId)) return reply(400, 'Invalid job reference.');

  const uid = session.uid;
  const viaWhatsApp = appliedVia === 'whatsapp';
  try {
    const db = getAdminFirestore();
    const jobRef = db.collection('jobs').doc(jobId);
    const apps = db.collection('applications');
    const stableId = createHash('sha256').update(JSON.stringify([uid, jobId])).digest('hex');
    const appRef = apps.doc(stableId);
    const result = await db.runTransaction(async (transaction) => {
      const [userSnap, jobSnap, existing] = await Promise.all([
        transaction.get(db.collection('users').doc(uid)),
        transaction.get(jobRef),
        transaction.get(apps.where('seekerId', '==', uid).where('jobId', '==', jobId).limit(1)),
      ]);
      const user = userSnap.data();
      if (!user || user.role !== 'job_seeker' || isBillingAccountBlocked(user)) return reply(403, 'Sign in as a job seeker to apply.');
      if (existing.docs[0]) {
        return NextResponse.json({ success: true, applicationId: existing.docs[0].id, alreadyApplied: true });
      }

      const job = jobSnap.data();
      if (!job || !PUBLIC_JOB_STATUSES.includes(job.status) || isJobExpired(job).isExpired) {
        return reply(409, 'This job is no longer accepting applications.');
      }
      const companyId = job.companyId || job.business_id;
      if (!isDocumentId(companyId)) return reply(409, 'This listing does not support applications through THENIJOBS.');
      const [companySnap, profileSnap] = await Promise.all([
        transaction.get(db.collection('companies').doc(companyId)),
        transaction.get(db.collection('seekerProfiles').doc(uid)),
      ]);
      const company = companySnap.data();
      if (!company || !isDirectoryCompany(company) || !isDocumentId(company.ownerId)) {
        return reply(409, 'This employer is not currently accepting applications.');
      }
      const profile = profileSnap.data();
      const seekerName = (viaWhatsApp ? text(name, 120) : '') || profile?.name || user.displayName || 'Job Seeker';
      const seekerPhone = (viaWhatsApp ? text(phone, 32) : '') || session.token.phone_number || profile?.phone || user.phone || '';
      const resume = Array.isArray(profile?.resumes)
        ? profile.resumes.find((item) => item?.isDefault && item.url && item.url !== '#') ||
          profile.resumes.find((item) => item?.url && item.url !== '#')
        : undefined;
      const jobTitle = job.title || 'Job';
      const companyName = company.name || job.companyName || 'Employer';
      const chatId = `conv_${stableId}`;
      const chatRef = db.collection('conversations').doc(chatId);
      const now = new Date();

      transaction.create(appRef, {
        jobId, jobTitle, jobSlug: job.slug || '', companyId, companyName, companyLogo: company.logoUrl || '',
        seekerId: uid, seekerName, seekerEmail: profile?.email || user.email || '', seekerPhone,
        district: profile?.district || '', summary: profile?.summary || '', skills: profile?.skills || [],
        education: profile?.education || [], experience: profile?.experience || [],
        resumeUrl: resume?.url || profile?.resumeUrl || '',
        resumeName: resume?.name || profile?.resumeName || 'Resume.pdf',
        portfolioUrl: `/portfolio/seeker/${uid}`, idCardUrl: `/portfolio/seeker/${uid}`,
        coverLetter: text(coverLetter, 4000), appliedVia: viaWhatsApp ? 'whatsapp' : 'platform',
        ...(viaWhatsApp && {
          seekerTaluk: text(taluk, 80), seekerQualification: text(qualification, 200), seekerExperience: text(experience, 100),
        }),
        status: 'applied', chatId, createdAt: now, updatedAt: now, appliedAt: now,
      });
      transaction.create(chatRef, {
        id: chatId, applicationId: stableId, jobId, jobTitle, companyId, companyName,
        seekerId: uid, seekerName, seekerPhone, participants: [uid, company.ownerId],
        lastMessage: 'Application submitted.', lastMessageAt: now, createdAt: now,
        expiresAt: new Date(now.getTime() + 90 * 86_400_000),
      });
      transaction.create(chatRef.collection('messages').doc('application'), {
        senderId: 'system', text: `Application submitted for ${jobTitle}.`, createdAt: now,
      });
      transaction.create(db.collection('notifications').doc(`application_${stableId}`), {
        userId: company.ownerId, type: 'application_update', title: 'New job application',
        message: `A candidate applied for ${jobTitle}.`, companyId, applicationId: stableId,
        actionUrl: '/employer/candidates', read: false, createdAt: now,
      });
      transaction.update(jobRef, { applicationsCount: FieldValue.increment(1) });

      return NextResponse.json({ success: true, applicationId: stableId, alreadyApplied: false }, { status: 201 });
    });
    return result;
  } catch (error) {
    console.error('[Applications] Submission failed', error);
    return reply(503, 'Could not submit the application. Please retry.');
  }
}

export async function PATCH(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { applicationId, status, note } = await safeReadRequestBody<Record<string, unknown>>(request, {});
  if (!isDocumentId(applicationId) || typeof status !== 'string') {
    return reply(400, 'Invalid application reference or status.');
  }
  try {
    const db = getAdminFirestore();
    const ref = db.collection('applications').doc(applicationId);
    const now = new Date();
    return await db.runTransaction(async (transaction) => {
      const application = (await transaction.get(ref)).data();
      if (!application || !isDocumentId(application.companyId)) return reply(404, 'Application not found.');
      const [companySnap, userSnap] = await Promise.all([
        transaction.get(db.collection('companies').doc(application.companyId)),
        transaction.get(db.collection('users').doc(session.uid)),
      ]);
      const company = companySnap.data();
      if (!company || !canManageCompanyJobs(session.uid, userSnap.data(), company)) {
        return reply(403, 'You cannot manage applications for this company.');
      }
      if (status !== application.status && !employerStatuses.includes(status)) return reply(400, 'Invalid application status.');
      if (application.status === status && note === undefined) return NextResponse.json({ success: true });

      transaction.update(ref, { status, updatedAt: now, ...(note !== undefined && { employerNote: text(note, 4000) }) });
      if (status !== application.status && isDocumentId(application.seekerId)) {
        transaction.create(db.collection('notifications').doc(), {
          userId: application.seekerId, type: 'application_update', title: 'Application status updated',
          message: `Your application for ${application.jobTitle || 'a job'} is now ${status.replaceAll('_', ' ')}.`,
          companyId: application.companyId, applicationId, actionUrl: '/seeker/applications', read: false, createdAt: now,
        });
      }
      return NextResponse.json({ success: true });
    });
  } catch (error) {
    console.error('[Applications] Status update failed', error);
    return reply(503, 'Could not update the application. Please retry.');
  }
}
