import { toDate, type FirestoreTime } from '@/lib/firestoreTime';
import { jobDeadline } from './expiredJobUtils';
import { salaryAmount, salaryPeriod } from './jobSalary';
import { publicMediaUrl } from './sitemapXml';

export interface JobSchemaInput {
  id: string;
  slug?: string;
  title: string;
  description: string;
  companyName: string;
  companySlug?: string;
  companyWebsite?: string;
  companyLogo?: string;
  location?: string;
  district?: string;
  state?: string;
  postalCode?: string;
  streetAddress?: string;
  salaryMin?: number;
  salaryMax?: number;
  salaryType?: string;
  jobType?: string;
  postedDate?: FirestoreTime;
  expiryDate?: FirestoreTime;
  isRemote?: boolean;
  responsibilities?: string[];
  requirements?: string[];
  skills?: string[];
  benefits?: string[];
  experience?: string;
  education?: string;
}

export function normalizeEmploymentType(jobType?: string) {
  switch (jobType?.trim().toLowerCase().replace(/[\s-]+/g, '_')) {
    case 'full_time': case 'fulltime': return 'FULL_TIME';
    case 'part_time': case 'parttime': return 'PART_TIME';
    case 'contract': case 'contractor': case 'freelance': return 'CONTRACTOR';
    case 'intern': case 'internship': return 'INTERN';
    case 'temporary': case 'temp': return 'TEMPORARY';
    case 'volunteer': return 'VOLUNTEER';
    default: return undefined;
  }
}

function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function buildHtmlDescription(job: JobSchemaInput): string {
  let html = `<p>${escapeText(job.description).replace(/\r?\n/g, '<br>')}</p>`;
  for (const [title, values] of [
    ['Responsibilities', job.responsibilities], ['Requirements', job.requirements],
    ['Skills', job.skills], ['Benefits', job.benefits],
  ] as const) {
    if (values?.length) {
      html += `<p>${title}:</p><ul>${values.map(value => `<li>${escapeText(value)}</li>`).join('')}</ul>`;
    }
  }
  if (job.experience) html += `<p>Experience: ${escapeText(job.experience)}</p>`;
  if (job.education) html += `<p>Education: ${escapeText(job.education)}</p>`;
  return html;
}

/** Only individual, open job pages with real required fields qualify for Google Jobs. */
export function generateJobPostingSchema(job: JobSchemaInput, now = new Date()) {
  const posted = toDate(job.postedDate);
  const expiry = jobDeadline({ expiryDate: job.expiryDate });
  const locality = job.location?.trim() || job.district?.trim();
  if (!job.title.trim() || !job.description.trim() || !job.companyName.trim() ||
      !posted || !Number.isFinite(posted.getTime()) || posted > now ||
      (job.expiryDate && !expiry) || (expiry && expiry < now) ||
      (!job.isRemote && !locality)) return null;

  const site = 'https://www.thenijobs.com';
  const salary = salaryAmount(job.salaryMin || 0, job.salaryMax || 0);
  const unitText = salaryPeriod(job.salaryType);
  const logo = publicMediaUrl(job.companyLogo);
  const sameAs = publicMediaUrl(job.companyWebsite);
  const employmentType = normalizeEmploymentType(job.jobType);
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    url: `${site}/jobs/${encodeURIComponent(job.slug || job.id)}`,
    title: job.title,
    description: buildHtmlDescription(job),
    identifier: { '@type': 'PropertyValue', name: 'THENIJOBS', value: `THENIJOBS-${job.id}` },
    datePosted: posted.toISOString(),
    ...(expiry && { validThrough: expiry.toISOString() }),
    ...(employmentType && { employmentType }),
    hiringOrganization: {
      '@type': 'Organization',
      ...(job.companySlug && { '@id': `${site}/company/${job.companySlug}#organization` }),
      name: job.companyName,
      ...(sameAs && { sameAs }),
      ...(logo && { logo }),
    },
    ...(job.isRemote ? {
      jobLocationType: 'TELECOMMUTE',
      applicantLocationRequirements: { '@type': 'Country', name: 'India' },
    } : {
      jobLocation: {
        '@type': 'Place',
        address: {
          '@type': 'PostalAddress',
          addressLocality: locality,
          ...(job.streetAddress && { streetAddress: job.streetAddress }),
          ...(job.state && { addressRegion: job.state }),
          ...(job.postalCode && { postalCode: job.postalCode }),
          addressCountry: 'IN',
        },
      },
    }),
    ...(unitText && salary && (salary.value || (salary.minValue && salary.maxValue)) && {
      baseSalary: {
        '@type': 'MonetaryAmount', currency: 'INR',
        value: { '@type': 'QuantitativeValue', ...salary, unitText },
      },
    }),
  };
}

export { generateBreadcrumbSchema } from './schemas';
