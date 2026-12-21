import type { ServerJobData } from './publicData';
import { jobCard } from './publicData';

// Whole words prevent "IT" matching "hospitality", "security" and "kitchen".
const categoryTerms: Record<string, RegExp> = {
  freshers: /\b(?:freshers?|entry level|graduate trainee)\b/i,
  sales: /\b(?:sales|marketing)\b/i,
  it: /\b(?:it|software|programmer|web developer|information technology)\b/i,
  accounts: /\b(?:accountants?|accounts?|accounting|tally|finance)\b/i,
  healthcare: /\b(?:healthcare|health care|medical|hospital|pharma|pharmacist|nursing|nurse)\b/i,
  education: /\b(?:education|teachers?|teaching|tutor|lecturer)\b/i,
  banking: /\b(?:bank|banking|insurance)\b/i,
  hospitality: /\b(?:hotel|hospitality|restaurant|chef)\b/i,
  manufacturing: /\b(?:manufacturing|industrial|factory)\b/i,
  driving: /\b(?:driving|drivers?|delivery)\b/i,
  security: /\b(?:security guard|security officer|facility management|watchman)\b|\bsecurity\b/i,
  'customer-service': /\b(?:customer support|customer service|bpo|call centre|call center)\b/i,
  'part-time': /\bpart ?time\b/i,
  'full-time': /\bfull ?time\b/i,
  'work-from-home': /\b(?:work from home|remote|wfh)\b/i,
};

function placeTokens(value: unknown) {
  return String(value || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
}

/**
 * The location and category hubs used to filter raw documents in the browser.
 * They now use the same approved, unexpired projection as `/jobs`, so a page
 * cannot advertise a job the directory would refuse to show.
 */
export function matchesLocalJob(job: ServerJobData, place: string, category?: string) {
  const wanted = place.toLowerCase();
  const remote = job.isRemote === true;
  const inPlace = [job.location, job.district, job.state]
    .some((value) => placeTokens(value).includes(wanted));
  // Remote work is not tied to a taluk; show it on every work-from-home hub.
  if (!inPlace && !(remote && category === 'work-from-home')) return false;
  if (!category) return true;
  if (category === 'work-from-home' && remote) return true;
  if (!Object.hasOwn(categoryTerms, category)) return false;
  const fields = [job.title, job.category, job.jobType, ...job.skills];
  if (category === 'freshers') fields.push(job.experience);
  return fields.some((value) => categoryTerms[category].test(String(value || '').replace(/[-_]+/g, ' ')));
}

export function localJobCard(job: ServerJobData) {
  return {
    ...jobCard(job), companyName: job.companyName, companySlug: job.companySlug,
    logo: job.companyLogo, isUrgent: job.isUrgent, urgentUntil: job.urgentUntil,
  };
}

export type LocalJobCard = ReturnType<typeof localJobCard>;
