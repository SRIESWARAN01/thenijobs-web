/**
 * THENIJOBS — Expired Job Utilities
 * Handles detection and proper response for expired job postings.
 * Critical for Google Jobs compliance — expired jobs must be handled properly.
 */

import { toDate, type FirestoreTime } from '@/lib/firestoreTime';
import { isPublicListing, type PublicationFlags } from './publicListings';

export const PUBLIC_JOB_STATUSES = ['active', 'APPROVED', 'LIVE'];

export interface JobAvailability extends PublicationFlags {
  deadline?: FirestoreTime;
  application_deadline?: FirestoreTime;
  applicationDeadline?: FirestoreTime;
  expiryDate?: FirestoreTime;
  expiresAt?: FirestoreTime;
}

export function hasPublicJobStatus(job: JobAvailability): boolean {
  return job.isActive !== false && isPublicListing(job) && PUBLIC_JOB_STATUSES.includes(job.status || '') &&
    [job.approvalStatus, job.approval_status].every(value => !value || String(value).toLowerCase() === 'approved');
}

export function renewedJobDeadlines(days: number, now = new Date()) {
  const india = new Date(now.getTime() + (days * 24 * 60 + 330) * 60_000);
  const day = india.toISOString().slice(0, 10);
  return {
    deadline: day, applicationDeadline: day, application_deadline: day, expiryDate: day,
    expiresAt: jobDeadline({ deadline: day })!,
  };
}

/** Today's date in Tamil Nadu, for date inputs that must not offer a past day. */
export function indiaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** The date an employer sees in a date input, read through the same deadline rules. */
export function jobDeadlineValue(job: JobAvailability): string {
  const deadline = jobDeadline(job);
  return deadline ? indiaToday(deadline) : '';
}

function isoDay(value: string): string | null {
  const trimmed = value.trim();
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  const iso = local ? `${local[3]}-${local[2]}-${local[1]}` : trimmed.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const day = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === iso ? iso : null;
}

/**
 * One chosen day written to every deadline field. Public pages and the expiry
 * cron read different historic field names, so an employer edit must not leave
 * an older field behind that keeps the job open (or hidden) on another date.
 */
export function deadlineFields(value: string, now = new Date()) {
  const iso = isoDay(value);
  if (!iso) return null;
  const end = jobDeadline({ deadline: iso });
  if (!end || end <= now) return null;
  return { deadline: iso, applicationDeadline: iso, application_deadline: iso, expiryDate: iso, expiresAt: end };
}

export function jobDeadline(job: JobAvailability): Date | null {
  const deadlines = [job.deadline, job.application_deadline, job.applicationDeadline, job.expiryDate, job.expiresAt]
    .map((value) => {
      if (typeof value !== 'string') return toDate(value);
      const localDay = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
      const iso = localDay ? `${localDay[3]}-${localDay[2]}-${localDay[1]}` : value.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return toDate(iso);
      const day = toDate(`${iso}T00:00:00Z`);
      if (!day || day.toISOString().slice(0, 10) !== iso) return null;
      // Date-only deadlines stay open through the advertised day in Tamil Nadu.
      return new Date(`${iso}T23:59:59.999+05:30`);
    })
    .filter((date): date is Date => date !== null && Number.isFinite(date.getTime()));
  return deadlines.length ? new Date(Math.min(...deadlines.map((date) => date.getTime()))) : null;
}

export interface ExpiredJobInfo {
  isExpired: boolean;
  reason?: 'status_inactive' | 'status_expired' | 'past_deadline' | 'not_found';
  message: string;
}

/**
 * Determines if a job is expired based on multiple criteria:
 * 1. isActive === false
 * 2. status !== 'active'  
 * 3. expiryDate has passed
 */
export function isJobExpired(job: JobAvailability | null, now = new Date()): ExpiredJobInfo {
  if (!job) {
    return {
      isExpired: true,
      reason: 'not_found',
      message: 'This job posting could not be found.',
    };
  }

  if (job.isActive === false || !isPublicListing(job)) {
    return {
      isExpired: true,
      reason: 'status_inactive',
      message: 'This job is no longer accepting applications.',
    };
  }

  if (!hasPublicJobStatus(job)) {
    return {
      isExpired: true,
      reason: 'status_expired',
      message: 'This job posting has been closed by the employer.',
    };
  }

  const deadline = jobDeadline(job);
  if (deadline && deadline < now) {
    return {
      isExpired: true,
      reason: 'past_deadline',
      message: 'The application deadline for this job has passed.',
    };
  }

  return { isExpired: false, message: '' };
}

export function formatJobDate(value: FirestoreTime): string {
  return toDate(value)?.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
  }) || '';
}
