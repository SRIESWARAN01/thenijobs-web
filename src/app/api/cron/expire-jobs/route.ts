import { NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/api/cronAuth';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { hasPublicJobStatus, jobDeadline, PUBLIC_JOB_STATUSES } from '@/lib/seo/expiredJobUtils';
import { jobPublicationChanged } from '@/lib/seo/googleIndexingApi';

export async function GET(request: Request) {
  if (!verifyCronAuth(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const db = getAdminFirestore();
    const now = new Date();
    const snapshot = await db.collection('jobs').where('status', 'in', PUBLIC_JOB_STATUSES)
      .select('deadline', 'applicationDeadline', 'application_deadline', 'expiryDate', 'expiresAt').get();
    const due = snapshot.docs.filter(doc => {
      const deadline = jobDeadline(doc.data());
      return deadline && deadline < now;
    });
    const expired: string[] = [];
    for (let i = 0; i < due.length; i += 100) {
      const refs = due.slice(i, i + 100).map(doc => doc.ref);
      const ids = await db.runTransaction(async tx => {
        // A renewal can commit between the initial scan and this write.
        const current = await tx.getAll(...refs);
        const changed: string[] = [];
        for (const doc of current) {
          const job = doc.data();
          if (!job || !hasPublicJobStatus(job)) continue;
          const deadline = jobDeadline(job);
          if (!deadline || deadline >= now) continue;
          tx.update(doc.ref, { status: 'expired', isActive: false, updatedAt: now, updated_at: now });
          changed.push(doc.id);
        }
        if (changed.length) tx.create(db.collection('activityLogs').doc(), {
          userId: 'system_cron', userName: 'System (CRON)', action: 'Jobs auto-expired',
          target: `${changed.length} Job Postings`, targetId: 'cron-expire-jobs', jobIds: changed, timestamp: now,
        });
        return changed;
      });
      expired.push(...ids);
      jobPublicationChanged(ids, 'URL_DELETED');
    }
    return NextResponse.json({ success: true, count: expired.length, jobs: expired.map(id => ({ id })) });
  } catch {
    return NextResponse.json({ success: false, error: 'Could not process expired jobs.' }, { status: 503 });
  }
}

export const POST = GET;
