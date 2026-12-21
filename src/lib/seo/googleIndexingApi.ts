import { after } from 'next/server';
import { JWT } from 'google-auth-library';
import { getAdminFirestore, getServiceAccountCredentials } from '@/lib/firebase/firebaseAdmin';
import { getJobByIdServer } from '@/lib/firebase/firestoreServer';
import { toDate } from '@/lib/firestoreTime';
import { generateJobPostingSchema } from './jobSchema';
import { isListingSlug } from './publicListings';
import { invalidateListings } from './publicCache';
import {
  indexingEnabled, JOB_URL_PREFIX, matchesPublicJobPage, type JobTarget, type NotificationType,
} from './jobIndexPolicy';

async function resolveTarget({ jobId, slug, type }: JobTarget) {
  if (jobId !== undefined && !isListingSlug(jobId)) return null;
  if (slug !== undefined && !isListingSlug(slug)) return null;
  if (!slug && !jobId) return null;
  if (type === 'URL_UPDATED') {
    const job = await getJobByIdServer(jobId || slug!, true);
    if (!job?.isActive || !job.indexable || (jobId && job.id !== jobId) ||
        (slug && job.slug !== slug) || !generateJobPostingSchema(job)) return null;
    return { jobId: job.id, slug: job.slug };
  }
  // A deletion requires a previously published record. Never remove an
  // arbitrary URL, a pending submission, or another job with a reused slug.
  const jobs = getAdminFirestore().collection('jobs');
  const record = jobId ? await jobs.doc(jobId).get() : (await jobs.where('slug', '==', slug).limit(2).get()).docs;
  const snap = Array.isArray(record) ? (record.length === 1 ? record[0] : null) : record;
  const job = snap?.data();
  if (!snap || !job || !toDate(job.publishedAt || job.published_at) || !isListingSlug(job.slug) ||
      (slug && job.slug !== slug)) return null;
  const current = await getJobByIdServer(job.slug, true);
  if (current && (current.id !== snap.id || (current.isActive && current.indexable))) return null;
  return { jobId: snap.id, slug: job.slug };
}

let client: JWT | undefined;

/** A successful response confirms receipt of a notification only. */
export async function notifyGoogleJobPosting(target: JobTarget) {
  const { type } = target;
  const resolved = await resolveTarget(target);
  if (!resolved) return {
    status: 409, success: false, submitted: false, error: 'The canonical job and its publication state do not match this request.',
  };
  const url = `${JOB_URL_PREFIX}${resolved.slug}`;
  const result = { url, type, success: false, submitted: false };
  if (!indexingEnabled()) return {
    ...result, status: 503, error: 'Google job notifications are disabled in this environment.',
  };
  const credentials = getServiceAccountCredentials();
  if (!credentials?.client_email || !credentials.private_key ||
      credentials.project_id !== process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) {
    return { ...result, status: 503, error: 'Google job notifications are not configured.' };
  }
  try {
    const page = await fetch(url, {
      cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(12_000),
    });
    if (!matchesPublicJobPage(page.status, await page.text(), page.headers.get('x-robots-tag') || '', url, resolved.jobId, type)) {
      return { ...result, status: 409, error: 'The public job page has not yet confirmed the requested change.' };
    }
    client ??= new JWT({
      email: credentials.client_email, key: credentials.private_key, scopes: ['https://www.googleapis.com/auth/indexing'],
    });
    const response = await client.request({
      url: 'https://indexing.googleapis.com/v3/urlNotifications:publish', method: 'POST',
      headers: { 'Content-Type': 'application/json' }, data: { url, type }, timeout: 12_000, retry: false,
    });
    return {
      url, type, status: response.status, success: true, submitted: true,
      message: 'Google received the notification. Check URL Inspection for index coverage.',
    };
  } catch (error) {
    // OAuth and request errors can contain credentials, headers and signed assertions.
    const upstream = (error as { response?: { status?: number } })?.response?.status;
    console.warn('[Job indexing] Google notification could not be confirmed', upstream || 'network');
    return { ...result, status: 502, error: 'Google did not confirm the job notification.' };
  }
}

export function jobPublicationChanged(jobIds: string[], type: NotificationType) {
  if (!jobIds.length) return;
  invalidateListings('jobs');
  if (!indexingEnabled()) return;
  after(async () => {
    for (const jobId of jobIds) {
      try {
        const result = await notifyGoogleJobPosting({ jobId, type });
        if (!result.success) console.warn('[Job indexing] Skipped or unconfirmed notification', type, result.status);
      } catch {
        console.warn('[Job indexing] Could not check current publication state');
      }
    }
  });
}
