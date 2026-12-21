import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Header from '@/components/navigation/Header';
import BottomNav from '@/components/navigation/BottomNav';
import { getCompaniesForBrowse } from '@/lib/firebase/firestoreServer';
import {
  BUSINESS_CATEGORY_GROUPS,
  BUSINESS_CATEGORY_ROUTE_SLUGS,
  BUSINESS_CATEGORY_SITEMAP_SLUGS,
  matchesBusinessCategory,
} from '@/lib/seo/businessCategories';
import { generateBreadcrumbSchema } from '@/lib/seo/schemas';
import { toJsonLdScript } from '@/lib/seo/jsonLd';

const BASE = 'https://www.thenijobs.com';

// SEO-3: the route list is the single source the sitemap also reads.
export function generateStaticParams() {
  return BUSINESS_CATEGORY_ROUTE_SLUGS.map((category) => ({ category }));
}

function isRoute(category: string) {
  return (BUSINESS_CATEGORY_ROUTE_SLUGS as readonly string[]).includes(category);
}

function groupFor(category: string) {
  if (category === '_fallback' || category === 'all') return BUSINESS_CATEGORY_GROUPS.all;
  return BUSINESS_CATEGORY_GROUPS[category];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ category: string }>;
}): Promise<Metadata> {
  const { category } = await params;

  // Unknown categories and the hosting rewrite shell are never indexable.
  if (!isRoute(category) || category === '_fallback') {
    return {
      title: 'Business Directory | THENIJOBS',
      description: 'Browse verified businesses and service providers across Theni and Tamil Nadu on THENIJOBS.',
      alternates: { canonical: `${BASE}/businesses/all` },
      robots: { index: false, follow: true },
    };
  }

  const group = groupFor(category);
  const canonicalUrl = `${BASE}/businesses/${category}`;

  return {
    title: `${group.label} Businesses in Theni | Companies & Services | THENIJOBS`,
    description: group.description,
    keywords: [
      `${group.label} businesses Theni`,
      `${group.label} companies Tamil Nadu`,
      `${group.label} services Theni`,
      'Theni business directory',
    ],
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: `${group.label} Businesses | THENIJOBS`,
      description: group.description,
      url: canonicalUrl,
      type: 'website',
      locale: 'en_IN',
      siteName: 'THENIJOBS',
    },
    robots: { index: true, follow: true },
  };
}

export default async function BusinessCategoryPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  if (!isRoute(category)) notFound();

  const group = groupFor(category);
  await connection();

  let businesses: Awaited<ReturnType<typeof getCompaniesForBrowse>> = [];
  try {
    const all = await getCompaniesForBrowse();
    businesses = category === 'all' || category === '_fallback'
      ? all
      : all.filter((business) => matchesBusinessCategory(business.category, category));
  } catch {
    // A directory outage must not take the category page down; the sitemap
    // still lists only businesses the directory can resolve.
  }

  const openJobs = businesses.reduce((total, business) => total + business.jobs, 0);
  const breadcrumbSchema = generateBreadcrumbSchema([
    { name: 'Home', url: BASE },
    { name: 'Businesses', url: `${BASE}/businesses` },
    { name: group.label, url: `${BASE}/businesses/${category}` },
  ]);

  return (
    <main className="min-h-screen bg-[#F8FAFC] font-outfit text-[#111827]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: toJsonLdScript(breadcrumbSchema) }}
      />
      <Header />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-20 pb-28 md:pb-12">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mb-6 mt-4 font-medium">
          <Link href="/" className="hover:text-blue-600 transition-colors">Home</Link>
          <span aria-hidden="true">/</span>
          <Link href="/businesses" className="hover:text-blue-600 transition-colors">Businesses</Link>
          <span aria-hidden="true">/</span>
          <span className="text-gray-900 font-bold">{group.label}</span>
        </nav>

        <header className="bg-white rounded-3xl p-8 mb-8 text-center border border-gray-100 shadow-sm">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">
            {group.label} <span className="text-blue-600">Companies in Theni</span>
          </h1>
          <p className="text-gray-600 text-sm max-w-2xl mx-auto leading-relaxed">{group.description}</p>
          <div className="flex flex-wrap justify-center gap-3 mt-5 text-xs font-bold">
            <span className="bg-blue-50 text-blue-700 rounded-full px-4 py-2">
              {businesses.length} {businesses.length === 1 ? 'Company' : 'Companies'}
            </span>
            <span className="bg-emerald-50 text-emerald-700 rounded-full px-4 py-2">
              {openJobs} Open {openJobs === 1 ? 'Job' : 'Jobs'}
            </span>
            <span className="bg-amber-50 text-amber-800 rounded-full px-4 py-2">Theni, Tamil Nadu</span>
          </div>
        </header>

        <section aria-labelledby="category-businesses">
          <h2 id="category-businesses" className="font-bold text-gray-900 text-lg mb-4">
            All {group.label} Businesses ({businesses.length})
          </h2>
          {businesses.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2">
              {businesses.map((business) => (
                <li key={business.id} className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm hover:shadow-md hover:border-blue-100 transition-all">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl border border-gray-100 bg-white flex items-center justify-center overflow-hidden shrink-0 font-bold text-blue-700">
                      {business.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={business.logoUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                      ) : business.logo}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-gray-900 text-base leading-tight break-words">
                        <Link href={`/company/${business.slug}`} className="hover:text-blue-600">
                          {business.name}
                        </Link>
                      </h3>
                      {business.tagline && (
                        <p className="text-xs text-gray-600 mt-1 line-clamp-2 break-words leading-relaxed">{business.tagline}</p>
                      )}
                      <p className="text-xs text-gray-500 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">{business.category}</span>
                        <span>{business.district || 'Theni'}</span>
                        {business.rating > 0 && <span>⭐ {business.rating.toFixed(1)} ({business.reviews})</span>}
                      </p>
                      {business.jobs > 0 && (
                        <Link
                          href={`/company/${business.slug}#open-jobs`}
                          className="inline-block text-xs font-bold text-emerald-700 mt-2 hover:underline"
                        >
                          {business.jobs} open {business.jobs === 1 ? 'job' : 'jobs'}
                        </Link>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="bg-white rounded-2xl p-12 text-center border border-gray-100">
              <h3 className="text-lg font-semibold text-gray-900 mb-2">No businesses listed in this category yet</h3>
              <p className="text-gray-500 text-sm mb-6">Browse the full directory or register your business on THENIJOBS.</p>
              <Link href="/businesses" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">
                Browse all businesses
              </Link>
            </div>
          )}
        </section>

        <nav aria-label="Business categories" className="mt-10 bg-white rounded-2xl border border-gray-100 p-5">
          <h2 className="text-sm font-bold text-gray-900 mb-3">Browse businesses by category</h2>
          <ul className="flex flex-wrap gap-2">
            {BUSINESS_CATEGORY_SITEMAP_SLUGS.filter((slug) => slug !== category).map((slug) => (
              <li key={slug}>
                <Link
                  href={`/businesses/${slug}`}
                  className="inline-block px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold hover:bg-blue-50 hover:text-blue-700"
                >
                  {BUSINESS_CATEGORY_GROUPS[slug]?.label || slug}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <BottomNav />
    </main>
  );
}
