/** Public directory and job policy. A subscription tier never confers verification. */
export interface PublicationFlags {
  status?: string;
  approvalStatus?: string;
  approval_status?: string;
  isActive?: boolean;
  isPublic?: boolean;
  visibility?: string;
  isArchived?: boolean;
  archived?: boolean;
  isDeleted?: boolean;
  googleIndex?: boolean;
  noindex?: boolean;
}

export interface CompanyPublication extends PublicationFlags {
  name?: string;
  verificationStatus?: string;
  isVerified?: boolean;
  accountStatus?: string;
  subscriptionStatus?: string;
  websiteStatus?: string;
}

const blocked = new Set([
  'suspended', 'banned', 'disabled', 'rejected', 'deleted', 'archived', 'inactive', 'blocked',
  'draft', 'pending', 'pending_approval', 'pending_admin_approval', 'unpublished', 'private', 'hidden',
]);

export function isPublicListing(record: PublicationFlags): boolean {
  return !record.isDeleted && !record.isArchived && !record.archived && record.isPublic !== false &&
    !blocked.has(String(record.status).trim().toLowerCase()) &&
    (!record.visibility || record.visibility === 'public') &&
    ![record.approvalStatus, record.approval_status].some(value => String(value).toLowerCase() === 'rejected');
}

export function allowsIndexing(record: PublicationFlags): boolean {
  return record.googleIndex !== false && record.noindex !== true;
}

export function isDirectoryCompany(company: CompanyPublication | undefined | null): boolean {
  if (!company || typeof company.name !== 'string' || !company.name.trim() || !isPublicListing(company) ||
      company.isActive === false || company.isVerified === false ||
      blocked.has(String(company.accountStatus).trim().toLowerCase()) ||
      String(company.subscriptionStatus).toLowerCase() === 'suspended') return false;
  // Some verified legacy documents still have approvalStatus=pending. A pending
  // verificationStatus, on the other hand, must never pass on isActive alone.
  return company.verificationStatus === 'verified' ||
    (!company.verificationStatus && company.isVerified === true && company.isActive === true);
}

const reserved = new Set([
  'about', 'admin', 'ambassador', 'api', 'businesses', 'companies', 'company', 'contact', 'cookies', 'courses',
  'daily-jobs', 'employer', 'forgot-password', 'job-seeker', 'jobs', 'login', 'marketplace', 'portfolio',
  'pricing', 'privacy', 'profile', 'register', 'register-business', 'reset-password', 'seeker', 'services',
  'terms', 'verify-certificate', '_fallback', '_next',
]);

export function isLandingSlug(slug: string): boolean {
  return isListingSlug(slug) && !reserved.has(slug.toLowerCase()) && !/^jobs-in-/i.test(slug);
}

export function isLandingPublished(company: CompanyPublication, slug: string): boolean {
  return isDirectoryCompany(company) && isLandingSlug(slug) &&
    (!company.websiteStatus || company.websiteStatus === 'active') &&
    !['trial_expired', 'subscription_expired'].includes(company.subscriptionStatus || '');
}

export function isListingSlug(value: unknown): value is string {
  return typeof value === 'string' && value !== '_fallback' && value !== 'demo' &&
    /^[a-zA-Z0-9_-]{1,500}$/.test(value);
}

export function isPortfolioIndexable(site: PublicationFlags & { customUrl?: string }) {
  return site.status === 'published' && site.googleIndex === true && isListingSlug(site.customUrl) &&
    isPublicListing(site) && allowsIndexing(site);
}

/**
 * Keep an existing slug ahead of a generated one. Give legacy duplicates a
 * stable suffix so two different documents never collapse to one sitemap URL.
 * This does not rename documents or require a production migration.
 */
export function canonicalListings<T extends { id: string; slug?: string }>(
  records: T[], fallback: (record: T) => string,
): Array<T & { slug: string }> {
  const byId = new Map(records.map(record => [record.id, record]));
  const sorted = Array.from(byId.values()).sort((a, b) =>
    Number(isListingSlug(b.slug)) - Number(isListingSlug(a.slug)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const taken = new Set<string>();
  const slugs = new Set(sorted.flatMap(record => isListingSlug(record.slug) ? [record.slug] : []));
  return sorted.map(record => {
    const base = isListingSlug(record.slug) ? record.slug : fallback(record).slice(0, 400);
    let slug = base;
    if (!isListingSlug(base) || taken.has(base)) {
      const suffix = isListingSlug(record.id) ? record.id : encodeURIComponent(record.id).replace(/[^a-zA-Z0-9_-]/g, '');
      const prefix = isListingSlug(base) ? base.slice(0, 300) : 'listing';
      const candidate = `${prefix}-${suffix.slice(0, 180)}`;
      slug = candidate;
      let i = 2;
      while (taken.has(slug) || slugs.has(slug)) slug = `${candidate}-${i++}`;
    }
    taken.add(slug);
    return { ...record, slug };
  });
}
