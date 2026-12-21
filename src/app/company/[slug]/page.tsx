import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import { getCompanyBySlugServer, getCompanyPageContent } from '@/lib/firebase/firestoreServer';
import { generateBreadcrumbSchema } from '@/lib/seo/schemas';
import { generateCompanySEO, generateCompanySchema, canonicalCompanyUrl } from '@/lib/seo/seoEngine';
import { toJsonLdScript } from '@/lib/seo/jsonLd';
import CompanyProfileClient from './CompanyProfileClient';

type Props = { params: Promise<{ slug: string }> };

async function load({ params }: Props) {
  await connection();
  const { slug } = await params;
  const company = await getCompanyBySlugServer(slug);
  if (!company) notFound();
  if (slug !== company.slug) permanentRedirect(`/company/${company.slug}`);
  return company;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  return generateCompanySEO(await load(props));
}

export default async function CompanyProfilePage(props: Props) {
  const company = await load(props);
  const { jobs, reviews } = await getCompanyPageContent(company);
  const breadcrumbs = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com' },
    { name: 'Businesses', url: 'https://www.thenijobs.com/businesses' },
    { name: company.name, url: canonicalCompanyUrl(company.slug) },
  ]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbs) }} />
      {company.indexable && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(generateCompanySchema(company)) }} />
      )}
      <CompanyProfileClient company={company} jobs={jobs} reviews={reviews} />
    </>
  );
}
