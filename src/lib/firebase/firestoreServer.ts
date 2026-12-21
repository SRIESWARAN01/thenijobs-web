/** Server-side Firestore projections shared by public pages, metadata and the sitemap. */
import { cache } from 'react';
import { fetchDocumentREST, runQueryREST } from './firestoreRest';
import { hasPublicJobStatus, PUBLIC_JOB_STATUSES } from '@/lib/seo/expiredJobUtils';
import {
  allowsIndexing, isDirectoryCompany, isLandingPublished, isListingSlug, isPublicListing, isPortfolioIndexable,
} from '@/lib/seo/publicListings';
import {
  companyListings, imageUrl, jobBrowseCard, jobCard, jobListings, publicBusinessCard, publicCompany, publicItems, publicJob, publicReview,
  type CompanyDocument, type JobDocument, type ListingDocument, type ServerCompanyData, type ServerJobData,
} from '@/lib/seo/publicData';
import { getEligiblePublicSeekerProfile, isPublicSeekerProfile } from '@/lib/portfolio/publicSeekerProfile';
import { safeExternalUrl } from '@/lib/safeUrl';

export type { ServerCompanyData, ServerJobData };

const listingFields = [
  'slug', 'aliases', 'status', 'isActive', 'approvalStatus', 'approval_status', 'isDeleted', 'isArchived', 'archived',
  'isPublic', 'visibility', 'googleIndex', 'noindex', 'createdAt', 'updatedAt', 'isPremium', 'district', 'category',
];
const companyFields = [
  ...listingFields, 'name', 'slugLower', 'verificationStatus', 'isVerified', 'websiteStatus', 'accountStatus',
  'subscriptionStatus', 'website', 'logoUrl', 'companyLogo', 'logo', 'coverUrl', 'coverImageUrl', 'coverImage', 'bannerUrl',
  'rating', 'reviewCount', 'phone', 'whatsapp', 'tagline', 'description', 'enabledSections',
];
const jobFields = [
  ...listingFields, 'companyId', 'business_id', 'companyName', 'title', 'location', 'state', 'jobType', 'type',
  'isRemote', 'salaryMin', 'salaryMax', 'salaryType', 'openings', 'publishedAt', 'published_at', 'postedDate',
  'datePosted', 'approvedAt', 'created_at', 'deadline', 'application_deadline', 'applicationDeadline', 'expiryDate',
  'expiresAt', 'companyLogo', 'companyLogoUrl', 'logoUrl', 'logo',
];
const jobDetails = [
  ...jobFields, 'companyWebsite', 'description', 'streetAddress', 'postalCode', 'experience', 'education',
  'isUrgent', 'urgentUntil', 'isFeatured', 'responsibilities', 'requirements', 'qualifications', 'skills', 'benefits',
  'phone', 'whatsapp',
];

// Fetch only the fields needed for directory links. Company proofs, ownership,
// payment information and other internal fields never enter the listing cache.
const companies = cache(async (fresh = false, withItems = false) => {
  const rows = await runQueryREST<CompanyDocument>('companies', [
    { field: 'verificationStatus', op: 'EQUAL', value: { stringValue: 'verified' } },
    { field: 'isActive', op: 'EQUAL', value: { booleanValue: true } },
  ], {
    operator: 'OR', fresh,
    select: withItems ? [...companyFields, 'products', 'services'] : companyFields,
  });
  return companyListings(rows);
});

function resolve<T extends ListingDocument>(records: T[], identifier: string) {
  return records.find(record => record.slug === identifier) ||
    records.find(record => record.id === identifier) ||
    records.find(record => record.slugLower === identifier.toLowerCase()) ||
    records.find(record => Array.isArray(record.aliases) && record.aliases.includes(identifier));
}

const jobs = cache(async (fresh = false, withDetails = false) => {
  const [employers, rows] = await Promise.all([
    companies(fresh),
    runQueryREST<JobDocument>('jobs', [{
      field: 'status', op: 'IN', value: { arrayValue: { values: PUBLIC_JOB_STATUSES.map(stringValue => ({ stringValue })) } },
    }], { select: withDetails ? jobDetails : jobFields, fresh }),
  ]);
  return jobListings(rows, employers);
});

export const getPublicJobsServer = cache(async (withDetails = false) =>
  (await jobs(false, withDetails)).map(({ job }) => job).filter(job => job.isActive)
    .sort((a, b) => (b.postedDate || '').localeCompare(a.postedDate || '')));

export async function getJobsForBrowse() {
  return (await getPublicJobsServer(true)).map(jobBrowseCard);
}

export async function getCompaniesForBrowse() {
  const [directory, openings] = await Promise.all([companies(false), getPublicJobsServer()]);
  const counts = new Map<string, number>();
  for (const { companyId } of openings) counts.set(companyId, (counts.get(companyId) || 0) + 1);
  return directory.map(company => publicBusinessCard(company, counts.get(company.id) || 0));
}

export async function getPublicJobCanonicalSlugById(jobId: string): Promise<string | null> {
  return (await jobs(false, false)).find(({ row }) => row.id === jobId)?.row.slug || null;
}

export const getJobByIdServer = cache(async (identifier: string, fresh = false): Promise<ServerJobData | null> => {
  if (!isListingSlug(identifier)) return null;
  const current = await jobs(fresh, false);
  const match = resolve(current.map(({ row }) => row), identifier);
  if (match) {
    const company = current.find(({ row }) => row.id === match.id)!.company;
    const raw = await fetchDocumentREST<JobDocument>('jobs', match.id, fresh);
    if (!raw || !hasPublicJobStatus(raw) || (raw.companyId || raw.business_id) !== company.id) return null;
    return publicJob({ ...raw, slug: match.slug }, company);
  }

  // Closed URLs can keep a noindex explanation without publishing a new offer.
  // Missing or unapproved records have no public page.
  const closed = await runQueryREST<JobDocument>('jobs', [
    { field: 'slug', op: 'EQUAL', value: { stringValue: identifier } },
    { field: 'aliases', op: 'ARRAY_CONTAINS', value: { stringValue: identifier } },
  ], { operator: 'OR', select: jobFields, fresh }).catch(() => []);
  const raw = closed.find(row => ['closed', 'paused', 'expired'].includes(row.status || '')) ||
    await fetchDocumentREST<JobDocument>('jobs', identifier, fresh).catch(() => null);
  if (!raw || !['closed', 'paused', 'expired'].includes(raw.status || '') || !isPublicListing(raw)) return null;
  const company = (await companies(fresh)).find(entry => entry.id === (raw.companyId || raw.business_id));
  if (!company) return null;
  const slug = isListingSlug(raw.slug) ? raw.slug : raw.id;
  if (current.some(entry => entry.row.slug === slug)) return null;
  return publicJob({ ...raw, slug }, company);
});

export async function getActiveJobsForSitemap() {
  return (await getPublicJobsServer()).filter(job => job.indexable).map(job => ({
    id: job.id, slug: job.slug, title: job.title, updatedAt: job.updatedAt, imageUrl: job.companyLogo,
  }));
}

export const getCompanyBySlugServer = cache(async (slug: string, fresh = false): Promise<ServerCompanyData | null> => {
  if (!isListingSlug(slug)) return null;
  const match = resolve(await companies(fresh), slug);
  if (!match) return null;
  const raw = await fetchDocumentREST<CompanyDocument>('companies', match.id, fresh);
  if (!raw || !isDirectoryCompany(raw)) return null;
  return publicCompany({ ...raw, slug: match.slug });
});

export async function getCompanyPageContent(company: ServerCompanyData) {
  const [openings, reviews] = await Promise.all([
    company.enabledSections.jobs ? getPublicJobsServer() : [],
    company.enabledSections.reviews ? runQueryREST<ListingDocument>('reviews', [
      { field: 'companyId', op: 'EQUAL', value: { stringValue: company.id } },
      { field: 'status', op: 'EQUAL', value: { stringValue: 'approved' } },
    ], { select: ['companyId', 'userName', 'rating', 'title', 'comment', 'createdAt', 'type'] }).catch(() => []) : [],
  ]);
  return {
    jobs: openings.filter(job => job.companyId === company.id).map(jobCard),
    reviews: reviews.map(publicReview).filter(review => review.rating >= 1 && review.rating <= 5),
  };
}

export async function getMarketplaceItemServer(type: 'product' | 'service', companySlug: string, itemId: string) {
  if (!isListingSlug(itemId)) return null;
  const company = await getCompanyBySlugServer(companySlug);
  if (!company) return null;
  const list: readonly unknown[] = type === 'service' ? company.services : company.products;
  const item = list.find(entry => !!entry && typeof entry === 'object' &&
    (entry as { id?: string }).id === itemId && 'indexable' in entry);
  // Legacy service entries are name-only strings and have no public detail page.
  return item ? { company, item: item as ServerCompanyData['products'][number] } : null;
}

export async function getVerifiedCompanySlugsForSitemap() {
  return (await companies(false)).filter(allowsIndexing).map(company => ({
    slug: company.slug, updatedAt: company.updatedAt || company.createdAt,
    logoUrl: imageUrl(company.logoUrl || company.logo || company.coverUrl),
    landingPublished: isLandingPublished(company, company.slug),
  }));
}

export async function getAllMarketplaceItemParamsServer() {
  const params: Array<{ type: string; companySlug: string; itemId: string; imageUrl?: string }> = [];
  for (const company of await companies(false, true)) {
    if (!allowsIndexing(company)) continue;
    const sections = company.enabledSections as Record<string, unknown> | undefined;
    for (const type of ['product', 'service']) {
      if (sections?.[`${type}s`] === false) continue;
      for (const item of publicItems(company[`${type}s`])) {
        if (!item.indexable) continue;
        params.push({
          type, companySlug: company.slug, itemId: item.id,
          imageUrl: item.imageUrl || imageUrl(company.logoUrl),
        });
      }
    }
  }
  return params;
}

export interface ServerPortfolioSeoData {
  customUrl: string;
  status: string;
  visibility?: string;
  ownerType?: string;
  templateId?: string;
  googleIndex: boolean;
  name: string;
  tagline: string;
  avatarUrl: string;
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string[];
}

export async function getPortfolioSiteSeoByUsernameServer(username: string): Promise<ServerPortfolioSeoData | null> {
  try {
    const lookup = async (field: string) => (await runQueryREST<Record<string, any>>('portfolioSites', [
      { field, op: 'EQUAL', value: { stringValue: username } },
    ], { limit: 1 }).catch(() => []))[0];
    const raw = await lookup('customUrl') || await lookup('ownerId') ||
      await fetchDocumentREST<Record<string, any>>('portfolioSites', username);
    if (!raw) return null;
    const hero = Array.isArray(raw.sections) ? raw.sections.find(section => section?.type === 'hero')?.data : null;
    return {
      customUrl: raw.customUrl || raw.id,
      status: raw.status || 'draft',
      visibility: raw.visibility || (raw.status === 'published' ? 'public' : 'private'),
      ownerType: raw.ownerType, templateId: raw.templateId,
      googleIndex: raw.googleIndex === true && isPublicListing(raw),
      name: hero?.name || raw.branding?.companyName || 'Portfolio', tagline: hero?.tagline || '',
      avatarUrl: hero?.avatarUrl || raw.branding?.logo || '',
      seoTitle: raw.seo?.title || undefined, seoDescription: raw.seo?.description || undefined,
      seoKeywords: Array.isArray(raw.seo?.keywords) && raw.seo.keywords.length ? raw.seo.keywords : undefined,
    };
  } catch {
    return null;
  }
}

export async function getPublishedPortfolioSitesForSitemap() {
  const sites = await runQueryREST<ServerPortfolioSeoData & ListingDocument>('portfolioSites', [
    { field: 'status', op: 'EQUAL', value: { stringValue: 'published' } },
    { field: 'googleIndex', op: 'EQUAL', value: { booleanValue: true } },
  ], { select: [...listingFields, 'customUrl', 'ownerType', 'templateId'] });
  return sites.filter(isPortfolioIndexable).map(s => ({
    customUrl: s.customUrl, ownerType: s.ownerType, templateId: s.templateId, updatedAt: s.updatedAt || s.createdAt,
  }));
}

export async function getAllPublishedPortfolioUsernamesServer(): Promise<string[]> {
  const sites = await runQueryREST<ServerPortfolioSeoData & ListingDocument>('portfolioSites', [
    { field: 'status', op: 'EQUAL', value: { stringValue: 'published' } },
  ]).catch(() => []);
  return Array.from(new Set(sites.filter(isPublicListing).map(site => site.customUrl || site.id).filter(Boolean)));
}

export async function getPublicSeekerProfileServer(seekerId: string) {
  if (!seekerId || ['_fallback', 'demo', 'demo-seeker'].includes(seekerId)) return null;
  try {
    const raw = await getEligiblePublicSeekerProfile(seekerId);
    if (!raw) return null;
    return {
      id: seekerId, name: raw.name || 'Job Seeker', currentRole: raw.currentRole || '',
      district: raw.district || 'Theni', isPortfolioPublic: raw.isPortfolioPublic === true,
      subscriptionPlan: raw.subscriptionPlan || 'free',
      photoUrl: safeExternalUrl(raw.profilePhotoUrl || raw.photoUrl) || '',
    };
  } catch {
    return null;
  }
}

export async function getPublicSeekerPortfoliosForSitemap() {
  const profiles = await runQueryREST<Record<string, any>>('seekerProfiles', [
    { field: 'isPortfolioPublic', op: 'EQUAL', value: { booleanValue: true } },
  ]);
  return profiles
    .filter(p => isPublicSeekerProfile(p) && ['premium', 'enterprise'].includes((p.subscriptionPlan || 'free').toLowerCase()))
    .map(p => ({ id: p.id, updatedAt: p.updatedAt || p.createdAt || '' }));
}
