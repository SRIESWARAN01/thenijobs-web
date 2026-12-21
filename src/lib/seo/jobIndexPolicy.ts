import { isListingSlug } from './publicListings';

export const JOB_URL_PREFIX = 'https://www.thenijobs.com/jobs/';
export type NotificationType = 'URL_UPDATED' | 'URL_DELETED';
export type JobTarget = { jobId?: string; slug?: string; type: NotificationType };

/** Only a production deployment with an explicit opt-in may contact Google. */
export function indexingEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.GOOGLE_JOB_INDEXING_ENABLED === 'true' && env.VERCEL_ENV === 'production' &&
    env.NODE_ENV === 'production' && env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === 'thenijobs-9f01d' &&
    (!env.FIREBASE_PROJECT_ID || env.FIREBASE_PROJECT_ID === env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) &&
    !env.FIRESTORE_EMULATOR_HOST && !env.FIREBASE_AUTH_EMULATOR_HOST;
}

export function parseJobTarget(body: unknown): JobTarget | null {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['url', 'type', 'jobId', 'slug'].includes(key))) return null;
  const { url, type = 'URL_UPDATED', jobId, slug } = body as Record<string, unknown>;
  if (type !== 'URL_UPDATED' && type !== 'URL_DELETED') return null;
  if (url !== undefined && (typeof url !== 'string' || !url.startsWith(JOB_URL_PREFIX))) return null;
  const urlSlug = typeof url === 'string' ? url.slice(JOB_URL_PREFIX.length) : undefined;
  if (urlSlug !== undefined && (!isListingSlug(urlSlug) || (slug !== undefined && slug !== urlSlug))) return null;
  if (slug !== undefined && !isListingSlug(slug)) return null;
  if (jobId !== undefined && !isListingSlug(jobId)) return null;
  if (!jobId && !slug && !urlSlug) return null;
  return { jobId, slug: slug || urlSlug, type };
}

// The server checks its own canonical response before notifying Google. This
// protects against stale caches, streamed 404s and re-use of a closed job URL.
export function matchesPublicJobPage(
  status: number, html: string, robotsHeader: string, url: string, jobId: string, type: NotificationType,
) {
  if (status === 404 || status === 410) return type === 'URL_DELETED';
  if (status !== 200) return false;
  const directives = [robotsHeader];
  for (const [meta] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/\bname=["'](?:robots|googlebot)["']/i.test(meta)) {
      directives.push(/\bcontent=["']([^"']*)["']/i.exec(meta)?.[1] || '');
    }
  }
  const noindex = directives.some(value => /\b(?:noindex|none)\b/i.test(value));
  const postings = [];
  for (const [, json] of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const schema = JSON.parse(json);
      if (schema?.['@type'] === 'JobPosting') postings.push(schema);
    } catch {
      return false;
    }
  }
  if (type === 'URL_DELETED') return noindex && postings.length === 0;
  const links = [...html.matchAll(/<link\b[^>]*>/gi)]
    .filter(([tag]) => /\brel=["']canonical["']/i.test(tag));
  return !noindex && links.length === 1 && /\bhref=["']([^"']+)["']/i.exec(links[0][0])?.[1] === url &&
    postings.length === 1 && postings[0].url === url && postings[0].identifier?.value === `THENIJOBS-${jobId}`;
}
