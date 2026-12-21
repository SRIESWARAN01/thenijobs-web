import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { isDocumentId } from '@/lib/api/session';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { canPublishJob, reserveJobSlug } from '@/lib/firebase/jobPublication';
import { toDate } from '@/lib/firestoreTime';
import { isJobExpired, jobDeadline, renewedJobDeadlines, PUBLIC_JOB_STATUSES } from '@/lib/seo/expiredJobUtils';
import { jobPublicationChanged } from '@/lib/seo/googleIndexingApi';
import { generateJobSlug } from '@/lib/seo/jobSlug';
import { isListingSlug, isPublicListing } from '@/lib/seo/publicListings';
import { getActiveJobPostingLimit, isUnlimited } from '@/lib/plans';

const failure = (error: string, status = 409) => ({ success: false as const, error, status });

export async function POST(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  const adminId = admin.uid;
  const body = await safeReadRequestBody<Record<string, unknown>>(request, {});
  const { jobId, action } = body;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!isDocumentId(jobId) || typeof action !== 'string' ||
      !['approve', 'renew', 'reject', 'archive'].includes(action) || reason.length > 1000 ||
      (action === 'reject' && !reason)) {
    return NextResponse.json(failure('Invalid job action or reason.', 400), { status: 400 });
  }
  try {
    const db = getAdminFirestore();
    const ref = db.collection('jobs').doc(jobId);
    const publishing = action === 'approve' || action === 'renew';
    const result = await db.runTransaction(async tx => {
      const job = (await tx.get(ref)).data();
      if (!job) return failure('Job not found.', 404);
      const now = new Date();
      const alreadyPublished = toDate(job.publishedAt) || toDate(job.published_at);
      const companyId = job.companyId || job.business_id;
      const company = isDocumentId(companyId) ? (await tx.get(db.collection('companies').doc(companyId))).data() : null;
      let slug = job.slug;
      let deadline = jobDeadline(job);
      const updates: Record<string, unknown> = { updatedAt: now, updated_at: now };
      if (publishing) {
        if (!company || !canPublishJob(company, now)) return failure('The employer cannot publish jobs at this time.');
        if (typeof job.title !== 'string' || !job.title.trim() || typeof job.description !== 'string' || !job.description.trim()) {
          return failure('A title and a job description are required before publication.');
        }
        if (!isPublicListing({ ...job, status: 'active', approvalStatus: 'approved', approval_status: 'approved' })) {
          return failure('Archived, deleted or private jobs cannot be published.');
        }
        if (action === 'approve' && !isJobExpired(job, now).isExpired && isListingSlug(slug)) {
          return { success: true as const, changed: false, slug, deadline: deadline?.toISOString() };
        }
        if (action === 'renew') {
          const expired = job.status === 'expired' || (PUBLIC_JOB_STATUSES.includes(job.status) && deadline && deadline < now);
          if (!expired || [job.approvalStatus, job.approval_status].some(value => value && value !== 'approved')) {
            return failure('Only a previously approved, expired job can be renewed.');
          }
          const dates = renewedJobDeadlines(30, now);
          Object.assign(updates, dates);
          deadline = dates.expiresAt;
        } else if (job.status === 'expired' || (deadline && deadline < now)) {
          return failure('The deadline has passed. Review the vacancy and renew it explicitly.');
        }
        const plan = company.subscriptionStatus === 'trial' || company.subscriptionStatus === 'trial_active'
          ? 'standard' : company.subscriptionPlan;
        const limit = getActiveJobPostingLimit(plan);
        if (!isUnlimited(limit)) {
          const others = await tx.get(db.collection('jobs').where('companyId', '==', companyId)
            .where('status', 'in', PUBLIC_JOB_STATUSES));
          if (others.docs.filter(other => other.id !== jobId && !isJobExpired(other.data(), now).isExpired).length >= limit) {
            return failure('The active job posting limit has been reached for this company.');
          }
        }
        // Preserve previously published slugs, including legacy duplicate paths
        // resolved deterministically by the public directory.
        if (!alreadyPublished || !isListingSlug(slug)) {
          const proposed = isListingSlug(slug) ? slug : generateJobSlug(job.title, company.name, job.district || job.location);
          slug = await reserveJobSlug(db, tx, jobId, proposed);
        }
        const published = alreadyPublished || (action === 'renew' && (toDate(job.approvedAt) || toDate(job.createdAt))) || now;
        Object.assign(updates, {
          slug, status: 'active', isActive: true, approvalStatus: 'approved', approval_status: 'approved',
          approvedBy: adminId, approved_by: adminId, approvedAt: now, approved_at: now,
          publishedAt: published, published_at: published, rejectionReason: '', rejection_reason: '',
        });
      } else if (action === 'reject') {
        if (job.archived || job.isDeleted) return failure('This job has already been removed.');
        if (job.status === 'rejected' && job.rejectionReason === reason) return { success: true as const, changed: false };
        Object.assign(updates, {
          status: 'rejected', isActive: false, approvalStatus: 'rejected', approval_status: 'rejected',
          rejectedBy: adminId, rejected_by: adminId, rejectedAt: now, rejected_at: now,
          rejectionReason: reason, rejection_reason: reason,
        });
      } else {
        if (job.archived) return { success: true as const, changed: false };
        Object.assign(updates, { status: 'closed', isActive: false, archived: true, archivedBy: adminId, archivedAt: now });
      }
      tx.update(ref, updates);
      const recipient = company?.ownerId || job.postedBy;
      if (recipient && action !== 'archive') {
        tx.create(db.collection('notifications').doc(), {
          userId: recipient, type: 'system', jobId, read: false, createdAt: now, actionUrl: '/employer/jobs',
          title: publishing ? (action === 'renew' ? 'Job renewed' : 'Job approved') : 'Job Posting Needs Changes',
          message: publishing ? `Your job posting "${job.title}" is now live.` :
            `Your job "${job.title}" was not approved. Reason: ${reason}. Please update and resubmit.`,
        });
      }
      tx.create(db.collection('activityLogs').doc(), {
        userId: adminId, userName: 'Admin', action: `Job: ${action}`, target: job.title || jobId, targetId: jobId, timestamp: now,
      });
      return { success: true as const, changed: true, slug, deadline: deadline?.toISOString() };
    });
    if (!result.success) return NextResponse.json(result, { status: result.status });
    if (result.changed) jobPublicationChanged([jobId], publishing ? 'URL_UPDATED' : 'URL_DELETED');
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(failure('Could not update this job. Please retry.', 503), { status: 503 });
  }
}
