import type { Metadata } from 'next';
import { connection } from 'next/server';
import { getSubscriptionCatalog } from '@/lib/firebase/subscriptionCatalog';
import { FREE_TRIAL_DURATION_DAYS } from '@/lib/constants';
import { generateBreadcrumbSchema } from '@/lib/seo/schemas';
import { toJsonLdScript } from '@/lib/seo/jsonLd';
import PricingClient from './PricingClient';

const url = 'https://www.thenijobs.com/pricing';
const title = 'Employer plans and job posting prices | THENIJOBS';
const description = `Compare annual employer plans and the ${FREE_TRIAL_DURATION_DAYS}-day free trial for company profiles, local job postings and recruitment in Theni and Tamil Nadu.`;

export const metadata: Metadata = {
  title, description,
  alternates: { canonical: url },
  openGraph: { title, description, url, siteName: 'THENIJOBS', locale: 'en_IN', type: 'website' },
  twitter: { card: 'summary_large_image', title, description },
};

export default async function PricingPage() {
  await connection();
  const { plans, featureMatrix } = await getSubscriptionCatalog();
  const active = plans.filter(plan => plan.isActive && plan.slug !== 'free' && plan.price > 0);
  const breadcrumbs = generateBreadcrumbSchema([
    { name: 'Home', url: 'https://www.thenijobs.com' }, { name: 'Pricing', url },
  ]);
  const service = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: 'THENIJOBS employer membership',
    description,
    url,
    provider: { '@type': 'Organization', name: 'THENIJOBS', url: 'https://www.thenijobs.com' },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: 'Annual employer plans',
      itemListElement: active.map(plan => ({
        '@type': 'Offer',
        name: plan.name,
        url: `${url}#plan-${plan.slug}`,
        price: plan.price,
        priceCurrency: 'INR',
        itemOffered: { '@type': 'Service', name: `${plan.name} annual membership` },
      })),
    },
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbs) }} />
      {active.length > 0 && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLdScript(service) }} />
      )}
      <PricingClient plans={active} featureMatrix={featureMatrix} />
    </>
  );
}
