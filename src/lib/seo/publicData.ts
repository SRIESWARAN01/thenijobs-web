import { isJobUrgent } from '@/lib/constants';
import { toDate, type FirestoreTime } from '@/lib/firestoreTime';
import { safeExternalUrl } from '@/lib/safeUrl';
import { formatJobDate, hasPublicJobStatus, isJobExpired, jobDeadline, type JobAvailability } from './expiredJobUtils';
import { formatSalaryDisplay } from './jobSalary';
import { allowsIndexing, canonicalListings, isDirectoryCompany, isLandingPublished, isListingSlug, isPublicListing, type CompanyPublication } from './publicListings';
import { generateJobSlug } from './jobSlug';
import { publicMediaUrl } from './sitemapXml';

export type ListingDocument = Record<string, unknown> & {
  id: string; slug?: string; aliases?: string[]; createdAt?: FirestoreTime; updatedAt?: FirestoreTime;
};
export type CompanyDocument = ListingDocument & CompanyPublication;
export type JobDocument = ListingDocument & JobAvailability & { title?: string; companyId?: string; business_id?: string };

export function companyListings(rows: CompanyDocument[]) {
  return canonicalListings(rows.filter(isDirectoryCompany), row => (row.name || '').trim().toLowerCase()
    .replace(/[^\w\s-]/g, '').replace(/[\s_-]+/g, '-').replace(/^-+|-+$/g, ''));
}

export function jobListings(rows: JobDocument[], employers: ReturnType<typeof companyListings>) {
  const byId = new Map(employers.map(company => [company.id, company]));
  const employer = (row: JobDocument) => byId.get(row.companyId || row.business_id || '');
  const visible = rows.filter(row => hasPublicJobStatus(row) && typeof row.title === 'string' &&
    row.title.trim() && employer(row));
  return canonicalListings(visible, row => generateJobSlug(
    row.title!, String(row.companyName || employer(row)?.name || ''), String(row.district || row.location || ''),
  )).map(row => {
    const company = employer(row)!;
    return { row, company, job: publicJob(row, company) };
  });
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const label = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
const strings = (value: unknown) => Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && !Array.isArray(item)) : [];
const amount = (value: unknown) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const link = (value: unknown) => publicMediaUrl(safeExternalUrl(text(value))) || '';

export function imageUrl(value: unknown): string {
  const input = text(value);
  if (!input) return '';
  if (input.startsWith('/') && !input.startsWith('//') && !/[\\?#]/.test(input)) return input;
  return publicMediaUrl(input) || '';
}

function person(raw: Record<string, unknown>) {
  return {
    name: text(raw.name), role: text(raw.role), designation: text(raw.designation), bio: text(raw.bio),
    photoUrl: imageUrl(raw.photoUrl), since: label(raw.since || raw.founderSince), message: text(raw.message),
    experienceYears: label(raw.experienceYears || raw.experience), nativePlace: text(raw.nativePlace),
    linkedinUrl: link(raw.linkedinUrl), facebookUrl: link(raw.facebookUrl), twitterUrl: link(raw.twitterUrl),
  };
}

export function publicItems(value: unknown) {
  return records(value).filter(item => isPublicListing(item) && item.isActive !== false &&
    [item.approvalStatus, item.approval_status].every(status => !status || text(status).toLowerCase() === 'approved') &&
    isListingSlug(item.id) && text(item.name || item.title)).map(item => ({
    id: text(item.id), name: text(item.name || item.title), category: text(item.category),
    imageUrl: imageUrl(item.imageUrl || item.bannerImageUrl || strings(item.images)[0]), bannerImageUrl: imageUrl(item.bannerImageUrl),
    images: strings(item.images).map(imageUrl).filter(Boolean), features: strings(item.features),
    availability: text(item.availability), unit: text(item.unit), quantity: label(item.quantity),
    serviceArea: text(item.serviceArea), pricingType: text(item.pricingType), featured: item.featured === true,
    description: text(item.description || item.desc), price: amount(item.price) || undefined,
    startingPrice: amount(item.startingPrice || item.price) || undefined, priceRange: text(item.priceRange),
    keywords: strings(item.keywords), callNumber: label(item.callNumber), websiteUrl: link(item.websiteUrl),
    indexable: allowsIndexing(item),
  }));
}

/** Project individual fields, including nested values, before crossing the React server/client boundary. */
export function publicCompany(raw: CompanyDocument & { slug: string }) {
  const verified = isDirectoryCompany(raw);
  const sections = raw.enabledSections as Record<string, unknown> | undefined;
  const enabledSections = Object.fromEntries(
    ['about', 'products', 'services', 'portfolio', 'jobs', 'reviews', 'founder', 'gallery']
      .map(key => [key, sections?.[key] !== false]),
  );
  const founder = raw.founder && typeof raw.founder === 'object' ? raw.founder as Record<string, unknown> : {};
  const hours = text(raw.workingHours || raw.businessHours) ||
    (text(raw.openFrom) && text(raw.openTo) ? `${text(raw.openFrom)} – ${text(raw.openTo)}` : '');
  return {
    id: raw.id, slug: raw.slug, name: text(raw.name), tagline: text(raw.tagline),
    description: enabledSections.about ? text(raw.description || raw.shortDescription) : '',
    aboutStory: enabledSections.about ? text(raw.aboutStory) : '',
    category: text(raw.category || raw.businessType), district: text(raw.district), state: text(raw.state), taluk: text(raw.taluk),
    address: text(raw.address), website: link(raw.website), googleMapsUrl: link(raw.googleMapsUrl),
    phone: label(raw.phone), email: text(raw.email), whatsapp: label(raw.whatsapp),
    facebook: link(raw.facebook), instagram: link(raw.instagram), linkedin: link(raw.linkedin), youtube: link(raw.youtube),
    logoUrl: imageUrl(raw.logoUrl || raw.companyLogo || raw.logo), bannerUrl: imageUrl(raw.bannerUrl),
    coverUrl: imageUrl(raw.coverUrl || raw.coverImageUrl || raw.coverImage),
    foundedYear: label(raw.foundedYear || raw.establishedYear || raw.since), employeeCount: label(raw.employeeCount || raw.companySize),
    verificationStatus: verified ? 'verified' : 'unverified', isVerified: verified, isPremium: raw.isPremium === true,
    subscriptionPlan: text(raw.subscriptionPlan) || 'free', templateId: text(raw.templateId),
    workingHours: hours, businessHours: hours, heroBadge: text(raw.heroBadge),
    rating: enabledSections.reviews ? amount(raw.rating) : 0, reviewCount: enabledSections.reviews ? amount(raw.reviewCount) : 0,
    enabledSections, landingPublished: isLandingPublished(raw, raw.slug), indexable: verified && allowsIndexing(raw),
    products: enabledSections.products ? publicItems(raw.products) : [],
    services: enabledSections.services ? [...publicItems(raw.services), ...strings(raw.services).map(name => ({ id: '', name }))] : [],
    galleryImages: enabledSections.gallery ? [...strings(raw.galleryImages), ...strings(raw.gallery)].map(imageUrl).filter(Boolean) : [],
    faqs: records(raw.faqs).map(faq => ({ q: text(faq.q || faq.question), a: text(faq.a || faq.answer) }))
      .filter(faq => faq.q && faq.a),
    portfolioProjects: enabledSections.portfolio ? records(raw.portfolioProjects).filter(isPublicListing).map(project => ({
      id: text(project.id), title: text(project.title), description: text(project.description),
      location: text(project.location), imageUrl: imageUrl(project.imageUrl),
    })) : [],
    founder: enabledSections.founder ? person(text(founder.name) ? founder : {
      name: raw.founderName, designation: raw.founderDesignation, photoUrl: raw.founderPhotoUrl,
      bio: raw.founderBio, linkedinUrl: raw.founderLinkedInUrl, since: raw.founderSince, experience: raw.founderExperience,
    }) : undefined,
    teamMembers: enabledSections.founder ? records(raw.teamMembers).filter(isPublicListing).map(person).filter(member => member.name) : [],
  };
}

export function publicBusinessCard(company: CompanyDocument & { slug: string }, jobs: number) {
  const name = text(company.name);
  const sections = company.enabledSections as Record<string, unknown> | undefined;
  return {
    id: company.id, slug: company.slug, name, category: text(company.category), district: text(company.district),
    rating: sections?.reviews === false ? 0 : amount(company.rating),
    reviews: sections?.reviews === false ? 0 : amount(company.reviewCount),
    jobs: sections?.jobs === false ? 0 : jobs,
    isVerified: true, isPremium: company.isPremium === true,
    tagline: text(company.tagline || (sections?.about !== false && company.description)).slice(0, 300),
    logo: name.split(/\s+/).map(word => word[0]).join('').substring(0, 2).toUpperCase(),
    logoUrl: imageUrl(company.logoUrl || company.companyLogo || company.logo),
    coverUrl: imageUrl(company.coverUrl || company.coverImageUrl || company.coverImage || company.bannerUrl),
    isNew: (toDate(company.createdAt)?.getTime() || 0) > Date.now() - 7 * 86_400_000,
    phone: label(company.phone), whatsapp: label(company.whatsapp || company.phone),
  };
}

export function publicJob(raw: JobDocument & { slug: string }, company: CompanyDocument & { slug: string }) {
  const posted = [raw.publishedAt, raw.published_at, raw.postedDate, raw.datePosted, raw.approvedAt, raw.createdAt, raw.created_at]
    .map(value => toDate(value as FirestoreTime)).find(date => date && Number.isFinite(date.getTime()));
  const expiry = jobDeadline(raw);
  const jobType = text(raw.jobType || raw.type);
  const isRemote = raw.isRemote === true || ['remote', 'work_from_home', 'wfh'].includes(jobType.toLowerCase());
  return {
    id: raw.id, slug: raw.slug, title: text(raw.title), description: text(raw.description),
    companyId: company.id, companyName: text(company.name), companySlug: company.slug,
    companyWebsite: link(company.website || raw.companyWebsite),
    companyLogo: imageUrl(company.logoUrl || company.companyLogo || raw.companyLogoUrl || raw.companyLogo || raw.logoUrl || raw.logo),
    location: text(raw.location || raw.district), district: text(raw.district), state: text(raw.state),
    streetAddress: text(raw.streetAddress), postalCode: label(raw.postalCode), jobType, isRemote,
    salaryMin: amount(raw.salaryMin), salaryMax: amount(raw.salaryMax), salaryType: text(raw.salaryType),
    category: text(raw.category), experience: label(raw.experience), education: text(raw.education),
    openings: amount(raw.openings) || 1, status: text(raw.status), isActive: !isJobExpired(raw).isExpired,
    isUrgent: isJobUrgent({ isUrgent: raw.isUrgent === true, urgentUntil: raw.urgentUntil }),
    urgentUntil: toDate(raw.urgentUntil as FirestoreTime)?.toISOString(), isVerified: true,
    isPremium: raw.isPremium === true, isFeatured: raw.isFeatured === true,
    responsibilities: strings(raw.responsibilities), requirements: strings(raw.requirements || raw.qualifications),
    skills: strings(raw.skills), benefits: strings(raw.benefits),
    phone: label(raw.phone), whatsapp: label(raw.whatsapp || raw.phone),
    postedDate: posted?.toISOString(), expiryDate: expiry?.toISOString(),
    updatedAt: toDate(raw.updatedAt)?.toISOString() || posted?.toISOString(),
    indexable: allowsIndexing(raw) && allowsIndexing(company),
  };
}

export type ServerCompanyData = ReturnType<typeof publicCompany>;
export type ServerJobData = ReturnType<typeof publicJob>;

export function jobCard(job: ServerJobData) {
  const type = ({ wfh: 'WFH', walk_in: 'Walk-in', work_from_home: 'Remote' } as Record<string, string>)[job.jobType] ||
    job.jobType.replace(/[_-]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
  return {
    id: job.id, slug: job.slug, title: job.title, district: job.district, type: type || 'Not specified',
    openings: job.openings, posted: formatJobDate(job.postedDate),
    salary: formatSalaryDisplay(job.salaryMin, job.salaryMax, job.salaryType),
    location: job.isRemote ? 'Remote · India' : [job.location, job.state].filter(Boolean).join(', '),
  };
}

export function jobBrowseCard(job: ServerJobData) {
  return {
    ...jobCard(job), company: job.companyName, companySlug: job.companySlug, companyId: job.companyId,
    salaryMin: job.salaryMin, salaryMax: job.salaryMax, salaryType: job.salaryType,
    postedAt: toDate(job.postedDate)?.getTime() || 0, logo: job.companyLogo || job.companyName[0] || 'C',
    isUrgent: job.isUrgent, urgentUntil: job.urgentUntil, isPremium: job.isPremium, isFeatured: job.isFeatured,
    isVerified: job.isVerified, category: job.category, skills: job.skills, experience: job.experience,
    education: job.education, description: job.description, benefits: job.benefits,
    requirements: job.requirements, whatsapp: job.whatsapp,
  };
}

export function publicReview(raw: ListingDocument) {
  return {
    id: raw.id, companyId: text(raw.companyId), name: text(raw.userName) || 'Anonymous',
    rating: amount(raw.rating), title: text(raw.title), content: text(raw.comment),
    date: formatJobDate(raw.createdAt), type: text(raw.type), verified: true,
  };
}
