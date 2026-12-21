import { companyListings, jobListings, publicCompany, type CompanyDocument, type JobDocument } from './publicData';
import { isPortfolioIndexable, type PublicationFlags } from './publicListings';
import { generateJobPostingSchema } from './jobSchema';
import { canonicalCompanyUrl, canonicalJobUrl, canonicalMarketplaceUrl } from './seoEngine';

export type PortfolioListing = PublicationFlags & {
  id: string; customUrl?: string; ownerType?: string; templateId?: string; branding?: { companyName?: string };
};

export const pageTypes = ['Companies', 'Jobs', 'Websites', 'Marketplace', 'Portfolios'] as const;
export type PageType = (typeof pageTypes)[number];
export type ListingCheck = {
  id: string; type: PageType; title: string; context: string; url?: string; note: string;
};

/** These checks use local records only. Only Google can report actual index coverage. */
export function auditListings(companies: CompanyDocument[], jobs: JobDocument[], portfolios: PortfolioListing[]) {
  const directory = companyListings(companies);
  const businesses = new Map(directory.map(row => [row.id, publicCompany(row)]));
  const openings = new Map(jobListings(jobs, directory).map(({ job }) => [job.id, job]));
  const rows: ListingCheck[] = [];
  for (const raw of companies) {
    const company = businesses.get(raw.id);
    const title = String(raw.name || 'Unnamed business');
    const plan = String(raw.subscriptionPlan || 'Unspecified');
    const context = raw.subscriptionStatus === 'trial' ? `${plan} · trial` : plan;
    const excluded = company ? 'Indexing disabled' : 'Check verification, account and public visibility';
    rows.push({
      id: `company:${raw.id}`, type: 'Companies', title, context,
      url: company?.indexable ? canonicalCompanyUrl(company.slug) : undefined,
      note: company?.indexable ? 'Verified public profile' : excluded,
    });
    rows.push({
      id: `website:${raw.id}`, type: 'Websites', title, context,
      url: company?.indexable && company.landingPublished ? `https://www.thenijobs.com/${company.slug}` : undefined,
      note: !company?.indexable ? excluded : company.landingPublished ? 'Published' : 'Website unavailable or reserved URL',
    });
    if (!company) continue;
    for (const kind of ['product', 'service'] as const) {
      for (const item of (kind === 'product' ? company.products : company.services)) {
        if (!('indexable' in item)) continue;
        const eligible = item.indexable && company.indexable;
        rows.push({
          id: `${kind}:${company.id}:${item.id}`, type: 'Marketplace', title: item.name, context: `${title} · ${kind}`,
          url: eligible ? `${canonicalMarketplaceUrl()}/${kind}/${company.slug}/${item.id}` : undefined,
          note: eligible ? 'Public listing' : 'Indexing disabled',
        });
      }
    }
  }
  for (const raw of jobs) {
    const job = openings.get(raw.id);
    const eligible = job?.indexable && job.isActive;
    rows.push({
      id: `job:${raw.id}`, type: 'Jobs', title: String(raw.title || 'Untitled job'),
      context: job?.companyName || String(raw.companyName || 'Unknown employer'),
      url: eligible ? canonicalJobUrl(job.slug) : undefined,
      note: !job ? 'Check approval, visibility and employer' : !job.isActive ? 'Deadline passed' :
        !job.indexable ? 'Indexing disabled' : generateJobPostingSchema(job) ? 'JobPosting fields complete' :
          'Check description, dates or location for Google Jobs',
    });
  }
  for (const site of portfolios) {
    const seeker = site.ownerType === 'seeker' || site.templateId?.startsWith('seeker-');
    const eligible = isPortfolioIndexable(site);
    rows.push({
      id: `portfolio:${site.id}`, type: 'Portfolios',
      title: site.branding?.companyName || site.customUrl || 'Untitled portfolio', context: seeker ? 'Seeker' : 'Business',
      url: eligible ? `https://www.thenijobs.com/${seeker ? 'job-seeker' : 'portfolio'}/${site.customUrl}` : undefined,
      note: eligible ? 'Public with indexing enabled' : 'Check publication, visibility, URL and consent',
    });
  }
  return rows;
}
