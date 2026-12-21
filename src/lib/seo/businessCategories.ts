/**
 * SEO-3 — the one list of business-category slugs.
 *
 * `src/app/businesses/[category]/page.tsx` held this privately while `src/app/sitemap.ts` kept
 * its own hand-written copy of ten of them. The route generated eighteen real pages, so eight
 * existed and were never advertised to a search engine. Nothing connected the two lists, so
 * nothing could notice.
 *
 * `_fallback` is the shell that `vercel.json` rewrites unknown categories to. It is a real
 * exported page and must stay in the route's static params, but it is not a destination and
 * must never appear in the sitemap — hence the two exports.
 */
export const BUSINESS_CATEGORY_ROUTE_SLUGS = [
  '_fallback',
  'all',
  'agriculture',
  'construction',
  'it-software',
  'healthcare',
  'healthcare-hospital',
  'education',
  'education-training',
  'textiles',
  'manufacturing',
  'retail',
  'transport',
  'finance',
  'services',
  'automobile',
  'hotel-restaurant',
  'professional-corporate',
  'local-business',
] as const;

/** Everything above that is a real destination — the route list minus the rewrite shell. */
export const BUSINESS_CATEGORY_SITEMAP_SLUGS: readonly string[] =
  BUSINESS_CATEGORY_ROUTE_SLUGS.filter((slug) => slug !== '_fallback');

export interface BusinessCategoryGroup {
  label: string;
  description: string;
  /** Whole-word matches against the category a business chose at registration. */
  terms: readonly string[];
}

/**
 * The route slugs above are public URLs and must stay stable. The businesses
 * themselves store a human label ("IT & Software", "Textiles & Garments", ...),
 * so each URL maps to the labels it stands for. Matching uses whole words:
 * a two-letter term would otherwise match "hospitality" or "security".
 */
export const BUSINESS_CATEGORY_GROUPS: Record<string, BusinessCategoryGroup> = {
  all: {
    label: 'All',
    description: 'Every verified business listed on THENIJOBS across Theni and Tamil Nadu.',
    terms: [],
  },
  agriculture: {
    label: 'Agriculture',
    description: 'Farms, agri-input suppliers, cardamom and horticulture traders, machinery and irrigation services in Theni district.',
    terms: ['agriculture', 'farming', 'farm', 'agri', 'horticulture', 'dairy', 'poultry'],
  },
  construction: {
    label: 'Construction',
    description: 'Builders, contractors, architects, material suppliers and property businesses in Theni district.',
    terms: ['construction', 'real estate', 'builder', 'contractor', 'property', 'architect', 'interior'],
  },
  'it-software': {
    label: 'IT & Software',
    description: 'Software, web and app development, digital marketing and computer service businesses in Theni.',
    terms: ['software', 'information technology', 'digital', 'infotech', 'technology', 'computer'],
  },
  healthcare: {
    label: 'Healthcare',
    description: 'Hospitals, clinics, laboratories, pharmacies and healthcare providers in Theni district.',
    terms: ['healthcare', 'health care', 'hospital', 'health', 'medical', 'clinic', 'pharmacy', 'diagnostic', 'nursing'],
  },
  'healthcare-hospital': {
    label: 'Hospitals & Clinics',
    description: 'Hospitals, clinics, laboratories and medical services in Theni district.',
    terms: ['hospital', 'clinic', 'healthcare', 'health care', 'medical', 'diagnostic', 'pharmacy', 'nursing'],
  },
  education: {
    label: 'Education',
    description: 'Schools, colleges, coaching centres and training institutes in Theni district.',
    terms: ['education', 'training', 'school', 'college', 'academy', 'institute', 'coaching', 'tuition'],
  },
  'education-training': {
    label: 'Education & Training',
    description: 'Schools, colleges, coaching centres and skill-training institutes in Theni district.',
    terms: ['education', 'training', 'school', 'college', 'academy', 'institute', 'coaching', 'tuition'],
  },
  textiles: {
    label: 'Textiles',
    description: 'Textile mills, garment units, fabric suppliers and tailoring businesses in Theni district.',
    terms: ['textile', 'textiles', 'garment', 'garments', 'fabric', 'apparel', 'tailoring', 'boutique'],
  },
  manufacturing: {
    label: 'Manufacturing',
    description: 'Factories, processing units and industrial suppliers in Theni district.',
    terms: ['manufacturing', 'industry', 'industrial', 'factory', 'production', 'processing', 'mill'],
  },
  retail: {
    label: 'Retail',
    description: 'Shops, supermarkets, provision stores and retail businesses in Theni district.',
    terms: ['retail', 'shop', 'supermarket', 'store', 'grocery', 'mart'],
  },
  transport: {
    label: 'Transport',
    description: 'Transport, logistics, courier and travel businesses in Theni district.',
    terms: ['transport', 'transportation', 'logistics', 'courier', 'delivery', 'travels', 'cargo'],
  },
  finance: {
    label: 'Finance',
    description: 'Banks, finance companies, insurance and accounting services in Theni district.',
    terms: ['finance', 'financial', 'banking', 'bank', 'insurance', 'accounting', 'auditing', 'loan'],
  },
  services: {
    label: 'Services',
    description: 'Professional, facility, security and business services in Theni district.',
    terms: ['services', 'service', 'professional', 'consulting', 'consultant', 'security', 'facility', 'housekeeping'],
  },
  automobile: {
    label: 'Automobile',
    description: 'Car and bike dealers, garages, spare-parts shops and automobile services in Theni district.',
    terms: ['automobile', 'auto', 'car', 'bike', 'motor', 'garage', 'spare parts', 'tyre'],
  },
  'hotel-restaurant': {
    label: 'Hotels & Restaurants',
    description: 'Hotels, restaurants, bakeries, catering and food businesses in Theni district.',
    terms: ['hotel', 'hotels', 'restaurant', 'restaurants', 'hospitality', 'food', 'catering', 'bakery', 'cafe', 'beverage'],
  },
  'professional-corporate': {
    label: 'Professional & Corporate',
    description: 'Consultants, legal, advertising, media and corporate service businesses in Theni district.',
    terms: ['professional', 'corporate', 'consulting', 'legal', 'advocate', 'advertising', 'media', 'agency'],
  },
  'local-business': {
    label: 'Local Business',
    description: 'General trading, local shops and other verified businesses in Theni district.',
    terms: ['general', 'local', 'trading', 'business', 'enterprise', 'distributor', 'dealer'],
  },
};

function wholeWord(term: string) {
  return new RegExp(`(^|[^a-z])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z]|$)`);
}

/** True when a business's stored category belongs to the public category page. */
export function matchesBusinessCategory(category: unknown, slug: string): boolean {
  const group = BUSINESS_CATEGORY_GROUPS[slug];
  if (!group) return false;
  if (slug === 'all') return true;
  const value = typeof category === 'string' ? category.toLowerCase() : '';
  return group.terms.some(term => wholeWord(term).test(value));
}
