import type { Metadata } from 'next';
import { connection } from 'next/server';
import DailyJobsClient, { type DailyJob } from './DailyJobsClient';
import { getPublicJobsServer } from '@/lib/firebase/firestoreServer';
import { jobCard, type ServerJobData } from '@/lib/seo/publicData';
import { formatJobDate } from '@/lib/seo/expiredJobUtils';
import { generateBreadcrumbSchema } from '@/lib/seo/schemas';
import { toJsonLdScript } from '@/lib/seo/jsonLd';

export const metadata: Metadata = {
  title: 'Daily Jobs in Theni | Urgent Hiring & Immediate Joining | THENIJOBS',
  description:
    'Find daily wage jobs, urgent hiring, walk-in interviews, and immediate joining vacancies across Theni, Cumbum, and Tamil Nadu. Apply directly on THENIJOBS.',
  keywords: [
    'Daily jobs in Theni',
    'Urgent jobs Theni',
    'Immediate joining jobs Theni',
    'Theni walkin interview',
    'Daily wage jobs Theni',
    'Part time jobs Theni',
    'THENIJOBS daily jobs',
  ],
  alternates: {
    canonical: 'https://www.thenijobs.com/daily-jobs',
  },
  openGraph: {
    title: 'Daily Jobs in Theni | Urgent Hiring Vacancies | THENIJOBS',
    description:
      'Urgent hiring vacancies with immediate joining and daily wage opportunities across Theni district.',
    url: 'https://www.thenijobs.com/daily-jobs',
    type: 'website',
    locale: 'en_IN',
    siteName: 'THENIJOBS',
    images: [{ url: '/og-image.jpg', width: 1200, height: 630, alt: 'THENIJOBS Daily Jobs' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Daily Jobs in Theni | THENIJOBS',
    description: 'Urgent hiring vacancies and immediate joining jobs across Theni district.',
    images: ['/og-image.jpg'],
  },
  robots: {
    index: true,
    follow: true,
  },
};

/** Map the shared public job projection to the card shape this page renders. */
function dailyJobCard(job: ServerJobData): DailyJob {
  const card = jobCard(job);
  const salaryPeriod = job.salaryType.toLowerCase();
  const experience = job.experience || 'Any Experience';
  return {
    id: job.id, slug: job.slug, title: job.title, company: job.companyName,
    companyId: job.companyId, companyLogo: job.companyLogo,
    location: job.isRemote ? 'Remote, India' : job.location || 'Theni',
    district: job.district || 'Theni', taluk: '', town: '',
    salary: card.salary, salaryMin: job.salaryMin, salaryMax: job.salaryMax,
    type: card.type, workMode: job.isRemote ? 'Remote' : 'On-site',
    experience, education: job.education || 'Any Degree',
    category: job.category || 'General', subcategory: '',
    skills: job.skills, benefits: job.benefits, openings: job.openings,
    postedAt: Date.parse(job.postedDate || '') || 0,
    postedText: formatJobDate(job.postedDate) || 'Recently',
    deadline: job.expiryDate ? formatJobDate(job.expiryDate) : '',
    isUrgent: job.isUrgent, urgentUntil: job.urgentUntil, isVerified: job.isVerified,
    isFeatured: job.isFeatured, isWalkIn: job.jobType === 'walk_in',
    isFresher: experience.toLowerCase().includes('fresher'),
    isDailyWage: job.jobType === 'daily_wage' || /\b(?:day|daily)\b/.test(salaryPeriod),
    isExpired: false, whatsapp: job.whatsapp, phone: job.phone,
    description: job.description, responsibilities: job.responsibilities, requirements: job.requirements,
  };
}

export default async function DailyJobsPage() {
  await connection();
  let initialJobs: DailyJob[] | undefined;
  try {
    const jobs = await getPublicJobsServer(true);
    initialJobs = jobs.map(dailyJobCard)
      .sort((a, b) => Number(b.isUrgent) - Number(a.isUrgent) || b.postedAt - a.postedAt);
  } catch {
    // Keep the hub available during a data outage; the client component will
    // attempt its own load instead of the page failing.
  }

  const breadcrumbs = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com' },
    { name: 'Daily Jobs', url: 'https://www.thenijobs.com/daily-jobs' },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbs) }}
      />
      <DailyJobsClient initialJobs={initialJobs} />
    </>
  );
}
