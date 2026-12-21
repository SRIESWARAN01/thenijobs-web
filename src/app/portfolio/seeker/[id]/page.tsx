import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import SeekerPortfolioClient from './SeekerPortfolioClient';
import { getPublicSeekerProfileServer } from '@/lib/firebase/firestoreServer';
import { cache } from 'react';
import { toJsonLdScript } from '@/lib/seo/jsonLd';
import { generateBreadcrumbSchema } from '@/lib/seo/jobSchema';

export const dynamic = 'force-dynamic';
const getProfile = cache(getPublicSeekerProfileServer);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;

  if (id === '_fallback' || id === 'demo' || id === 'demo-seeker') {
    return {
      title: 'Professional Portfolio | THENIJOBS',
      description: 'View verified professional candidate portfolios and resumes on THENIJOBS.',
      robots: { index: false, follow: false },
    };
  }

  const seeker = await getProfile(id);
  if (!seeker || !seeker.isPortfolioPublic) {
    return {
      title: 'Portfolio Not Found | THENIJOBS',
      description: 'The requested candidate portfolio is private or does not exist.',
      robots: { index: false, follow: false },
    };
  }

  const isIndexEligible = ['premium', 'enterprise'].includes((seeker.subscriptionPlan || 'free').toLowerCase());
  const roleText = seeker.currentRole ? ` (${seeker.currentRole})` : '';
  const title = `${seeker.name}${roleText} — Professional Resume & Portfolio | THENIJOBS`;
  const description = `View ${seeker.name}'s verified career profile, skills, experience, and qualifications in ${seeker.district || 'Theni'}, Tamil Nadu on THENIJOBS.`;
  const canonicalUrl = `https://www.thenijobs.com/portfolio/seeker/${id}`;

  return {
    title,
    description,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      type: 'profile',
      siteName: 'THENIJOBS',
      images: seeker.photoUrl ? [{ url: seeker.photoUrl }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: seeker.photoUrl ? [seeker.photoUrl] : undefined,
    },
    robots: {
      index: isIndexEligible,
      follow: true,
    },
  };
}

export default async function SeekerPortfolioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (['_fallback', 'demo', 'demo-seeker'].includes(id)) return <SeekerPortfolioClient seekerId={id} />;
  const seeker = await getProfile(id);
  if (!seeker?.isPortfolioPublic) notFound();
  const url = `https://www.thenijobs.com/portfolio/seeker/${encodeURIComponent(id)}`;
  const schema = {
    '@context': 'https://schema.org', '@type': 'Person', name: seeker.name, url,
    jobTitle: seeker.currentRole || undefined, image: seeker.photoUrl || undefined,
  };
  const breadcrumbs = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com/' },
    { name: seeker.name, url },
  ]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(schema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbs) }} />
      <SeekerPortfolioClient seekerId={id} />
    </>
  );
}

