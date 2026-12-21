import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import { getJobByIdServer, getPublicJobsServer } from '@/lib/firebase/firestoreServer';
import { generateJobPostingSchema, generateBreadcrumbSchema } from '@/lib/seo/jobSchema';
import { formatJobDate } from '@/lib/seo/expiredJobUtils';
import { formatSalaryDisplay } from '@/lib/seo/jobSalary';
import { toJsonLdScript } from '@/lib/seo/jsonLd';
import { canonicalJobUrl } from '@/lib/seo/seoEngine';
import JobDetailPageClient from './JobDetailPageClient';

type Props = { params: Promise<{ id: string }> };

async function load({ params }: Props) {
  await connection();
  const { id } = await params;
  const job = await getJobByIdServer(id);
  if (!job) notFound();
  if (job.slug !== id) permanentRedirect(`/jobs/${encodeURIComponent(job.slug)}`);
  return job;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const job = await load(props);
  const url = canonicalJobUrl(job.slug);
  if (!job.isActive) {
    return {
      title: 'Job no longer available | THENIJOBS',
      description: 'Applications for this job are closed. Browse current openings on THENIJOBS.',
      alternates: { canonical: url }, robots: { index: false, follow: true },
    };
  }
  const place = job.isRemote ? 'Remote, India' : [job.location, job.state].filter(Boolean).join(', ');
  const title = `${job.title}${place ? ` in ${place}` : ''} | ${job.companyName} | THENIJOBS`;
  const salary = formatSalaryDisplay(job.salaryMin, job.salaryMax, job.salaryType);
  const deadline = formatJobDate(job.expiryDate);
  const description = [
    `${job.title} at ${job.companyName}${place ? ` · ${place}` : ''}.`,
    salary !== 'Salary Negotiable' && `${salary}.`,
    deadline && `Apply by ${deadline}.`,
    'View requirements and apply on THENIJOBS.',
  ].filter(Boolean).join(' ');
  const images = [job.companyLogo || '/og-image.jpg'];
  return {
    title, description,
    alternates: { canonical: url },
    robots: { index: job.indexable, follow: true },
    openGraph: { title, description, url, type: 'website', locale: 'en_IN', siteName: 'THENIJOBS', images },
    twitter: { card: 'summary', title, description, images },
  };
}

export default async function JobDetailPage(props: Props) {
  const job = await load(props);
  // An expired offer is never embedded in public HTML or the React payload.
  // Signed-in owners and administrators may retrieve it under Firestore rules.
  if (!job.isActive) return <JobDetailPageClient id={job.id} />;

  const breadcrumbs = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com' },
    { name: 'Jobs', url: 'https://www.thenijobs.com/jobs' },
    { name: job.title, url: canonicalJobUrl(job.slug) },
  ]);
  const schema = job.indexable ? generateJobPostingSchema(job) : null;
  const similarJobs = (await getPublicJobsServer())
    .filter(other => other.id !== job.id && other.district === job.district)
    .slice(0, 4)
    .map(({ id, slug, title, district, jobType, companyName, salaryMin, salaryMax, salaryType }) =>
      ({ id, slug, title, district, jobType, companyName, salaryMin, salaryMax, salaryType }));
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbs) }} />
      {schema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(schema) }} />}
      <JobDetailPageClient
        id={job.id}
        initialJob={{
          ...job, posted: formatJobDate(job.postedDate), deadline: job.expiryDate || '',
          logo: job.companyLogo, experience: job.experience || 'Not specified', education: job.education || 'Not specified',
        }}
        similarJobs={similarJobs}
      />
    </>
  );
}
