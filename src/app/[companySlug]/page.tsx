import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import CompanyLandingWebsite from '@/components/company/CompanyLandingWebsite';
import { getCompanyBySlugServer, getCompanyPageContent } from '@/lib/firebase/firestoreServer';
import { generateCompanySchema } from '@/lib/seo/seoEngine';
import { toJsonLdScript } from '@/lib/seo/jsonLd';
import { isLandingSlug } from '@/lib/seo/publicListings';

type Props = { params: Promise<{ companySlug: string }> };

async function load({ params }: Props) {
  await connection();
  const { companySlug } = await params;
  if (!isLandingSlug(companySlug)) notFound();
  const company = await getCompanyBySlugServer(companySlug);
  if (!company || !isLandingSlug(company.slug)) notFound();
  if (company.slug !== companySlug) permanentRedirect(`/${company.slug}`);
  return company;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const company = await load(props);
  if (!company.landingPublished) {
    return { title: 'Website unavailable | THENIJOBS', alternates: { canonical: null }, robots: { index: false, follow: true } };
  }
  const title = `${company.name} | Services, products & careers | THENIJOBS`;
  const description = (company.tagline || company.aboutStory || company.description ||
    `Explore ${company.name}, its products, services and careers. Get directions and contact the team.`).slice(0, 155);
  const url = `https://www.thenijobs.com/${company.slug}`;
  const images = [company.coverUrl || company.logoUrl || '/og-image.jpg'];
  return {
    title, description,
    openGraph: { title, description, type: 'website', url, siteName: 'THENIJOBS', images },
    twitter: { card: 'summary_large_image', title, description, images },
    alternates: { canonical: url },
    robots: { index: company.indexable, follow: true },
  };
}

export default async function CompanyLandingPage(props: Props) {
  const company = await load(props);
  if (!company.landingPublished) {
    return (
      <main className="mx-auto max-w-xl px-6 py-24 text-center">
        <h1 className="text-2xl font-bold">This website is temporarily unavailable</h1>
        <Link href={`/company/${company.slug}`} className="mt-5 inline-block font-semibold text-blue-700 underline">
          View {company.name} on THENIJOBS
        </Link>
      </main>
    );
  }
  const { jobs, reviews } = await getCompanyPageContent(company);
  const schema = generateCompanySchema(company, `https://www.thenijobs.com/${company.slug}`);
  return (
    <>
      {company.indexable && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(schema) }} />}
      <CompanyLandingWebsite company={company} jobs={jobs} reviews={reviews} />
    </>
  );
}
