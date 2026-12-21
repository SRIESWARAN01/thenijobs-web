import type { DocumentData, Firestore, Transaction } from 'firebase-admin/firestore';
import { toDate } from '@/lib/firestoreTime';
import { isDirectoryCompany, isListingSlug } from '@/lib/seo/publicListings';

/** This checks permission to publish a job. The public directory has no paid-plan requirement. */
export function canPublishJob(company: DocumentData | undefined, now: Date) {
  if (!company || !isDirectoryCompany(company) ||
      ['trial_expired', 'subscription_expired'].includes(company.subscriptionStatus)) return false;
  const expiry = company.paymentStatus === 'paid'
    ? toDate(company.subscriptionEndDate || company.planEndDate)
    : toDate(company.trialEndDate || company.trialEndsAt);
  return !expiry || expiry > now;
}

/**
 * A deterministic reservation document serializes concurrent inserts, including
 * an initially empty slug query. Existing URLs and legacy aliases take priority.
 * Call after all other transaction reads, before committing the job write.
 */
export async function reserveJobSlug(
  db: Firestore, tx: Transaction, jobId: string, proposed: string,
) {
  const trimmed = proposed.slice(0, 380).replace(/-+$/, '');
  const base = isListingSlug(proposed) ? proposed : trimmed;
  const suffix = jobId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96).toLowerCase();
  const alternative = `${base.slice(0, 380)}-${suffix}`;
  for (const candidate of [base, alternative, `${alternative}-2`]) {
    if (!isListingSlug(candidate)) continue;
    const reservation = db.collection('jobSlugs').doc(candidate);
    const jobs = db.collection('jobs');
    const [slot, matching, aliases, byId] = await Promise.all([
      tx.get(reservation), tx.get(jobs.where('slug', '==', candidate).limit(2)),
      tx.get(jobs.where('aliases', 'array-contains', candidate).limit(2)), tx.get(jobs.doc(candidate)),
    ]);
    if ((slot.exists && slot.data()?.jobId !== jobId) || (byId.exists && byId.id !== jobId) ||
        [...matching.docs, ...aliases.docs].some(doc => doc.id !== jobId)) continue;
    if (!slot.exists) tx.create(reservation, { jobId, createdAt: new Date() });
    return candidate;
  }
  throw new Error('Could not reserve a unique job URL.');
}
