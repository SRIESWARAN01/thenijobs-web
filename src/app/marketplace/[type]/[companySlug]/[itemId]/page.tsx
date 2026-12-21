import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { connection } from 'next/server';
import { cache } from 'react';
import MarketplaceItemPageClient from './MarketplaceItemPageClient';
import { getMarketplaceItemServer } from '@/lib/firebase/firestoreServer';
import { generateBreadcrumbSchema } from '@/lib/seo/schemas';
import {
  canonicalCompanyUrl, canonicalMarketplaceUrl, generateProductSEO, generateServiceSEO,
  generateProductSchemaLD, generateServiceSchemaLD,
} from '@/lib/seo/seoEngine';
import { toJsonLdScript } from '@/lib/seo/jsonLd';

type Props = { params: Promise<{ type: string; companySlug: string; itemId: string }> };

const loadItem = cache(async (type: string, companySlug: string, itemId: string) => {
  await connection();
  if (type !== 'product' && type !== 'service') notFound();
  const listing = await getMarketplaceItemServer(type, companySlug, itemId);
  if (!listing) notFound();
  if (listing.company.slug !== companySlug) {
    permanentRedirect(`/marketplace/${type}/${listing.company.slug}/${itemId}`);
  }
  return { ...listing, type } as const;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type, companySlug, itemId } = await params;
  const { company, item } = await loadItem(type, companySlug, itemId);
  const metadata = type === 'service' ? generateServiceSEO(item, company) : generateProductSEO(item, company);
  if (!company.indexable || !item.indexable) metadata.robots = { index: false, follow: true };
  return metadata;
}

export default async function MarketplaceItemPage({ params }: Props) {
  const { type, companySlug, itemId } = await params;
  const listing = await loadItem(type, companySlug, itemId);
  const { company, item } = listing;
  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com' },
    { name: 'Marketplace', url: canonicalMarketplaceUrl() },
    { name: company.name, url: canonicalCompanyUrl(company.slug) },
    { name: item.name, url: `${canonicalMarketplaceUrl()}/${type}/${company.slug}/${item.id}` },
  ]);
  const schema = type === 'service' ? generateServiceSchemaLD(item, company) : generateProductSchemaLD(item, company);
  const others = (type === 'service' ? company.services : company.products)
    .filter((entry): entry is typeof item => 'indexable' in entry && entry.id !== item.id).slice(0, 4);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbSchema) }} />
      {company.indexable && item.indexable && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(schema) }} />
      )}
      <MarketplaceItemPageClient
        type={listing.type} item={item} otherItems={others}
        company={{
          id: company.id, slug: company.slug, name: company.name, category: company.category,
          logoUrl: company.logoUrl, address: company.address, district: company.district, taluk: company.taluk,
          phone: company.phone, whatsapp: company.whatsapp, isVerified: company.isVerified,
          landingPublished: company.landingPublished,
        }}
      />
    </>
  );
}
