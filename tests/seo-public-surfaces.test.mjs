// Static imports are linked before this module runs, so the alias hook must be
// installed first and the TypeScript helpers loaded dynamically afterwards.
import './support/tsAliasHooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  isPublicListing, allowsIndexing, isDirectoryCompany, isLandingSlug, isLandingPublished,
  isListingSlug, isPortfolioIndexable, canonicalListings,
} = await import('../src/lib/seo/publicListings.ts');
const { salaryPeriod, salaryAmount, formatSalaryDisplay } = await import('../src/lib/seo/jobSalary.ts');
const { generateJobSlug, getJobUrl, slugify } = await import('../src/lib/seo/jobSlug.ts');
const { indexingEnabled, parseJobTarget, matchesPublicJobPage, JOB_URL_PREFIX } =
  await import('../src/lib/seo/jobIndexPolicy.ts');
const {
  BUSINESS_CATEGORY_GROUPS, BUSINESS_CATEGORY_SITEMAP_SLUGS, matchesBusinessCategory,
} = await import('../src/lib/seo/businessCategories.ts');
const { matchesLocalJob } = await import('../src/lib/seo/localJobs.ts');
const {
  jobDeadline, deadlineFields, renewedJobDeadlines, indiaToday, jobDeadlineValue,
  hasPublicJobStatus, isJobExpired,
} = await import('../src/lib/seo/expiredJobUtils.ts');

const verified = {
  name: 'AGS IT Solutions', verificationStatus: 'verified', isVerified: true, isActive: true,
  accountStatus: 'active', subscriptionStatus: 'active', websiteStatus: 'active',
};

test('directory policy keeps verified legacy companies but rejects unverified, suspended and opted-out records', () => {
  // Legacy verified records still carry approvalStatus=pending; they must stay listed.
  assert.equal(isDirectoryCompany({ ...verified, approvalStatus: 'pending' }), true);
  assert.equal(isDirectoryCompany({ ...verified, approvalStatus: 'approved' }), true);
  assert.equal(isDirectoryCompany({ ...verified, approvalStatus: 'rejected' }), false);
  assert.equal(isDirectoryCompany({ ...verified, verificationStatus: 'pending', approvalStatus: 'pending' }), false);
  assert.equal(isDirectoryCompany({ ...verified, isVerified: false }), false);
  assert.equal(isDirectoryCompany({ ...verified, isActive: false }), false);
  assert.equal(isDirectoryCompany({ ...verified, accountStatus: 'suspended' }), false);
  assert.equal(isDirectoryCompany({ ...verified, subscriptionStatus: 'suspended' }), false);
  assert.equal(isDirectoryCompany({ ...verified, status: 'archived' }), false);
  assert.equal(isDirectoryCompany({ ...verified, isDeleted: true }), false);
  assert.equal(isDirectoryCompany({ ...verified, visibility: 'private' }), false);
  assert.equal(isDirectoryCompany({ ...verified, name: '  ' }), false);
  assert.equal(isDirectoryCompany(null), false);
  // Indexing opt-outs are per-record and never overridden by a plan.
  assert.equal(allowsIndexing({ googleIndex: false }), false);
  assert.equal(allowsIndexing({ noindex: true }), false);
  assert.equal(allowsIndexing({ googleIndex: true }), true);
  assert.equal(isPublicListing({ status: 'pending_approval' }), false);
});

test('landing publication and slug rules protect reserved routes and expired trials', () => {
  assert.equal(isLandingPublished(verified, 'ags-it-solutions'), true);
  assert.equal(isLandingPublished({ ...verified, websiteStatus: 'suspended' }, 'ags-it-solutions'), false);
  assert.equal(isLandingPublished({ ...verified, subscriptionStatus: 'trial_expired' }, 'ags-it-solutions'), false);
  assert.equal(isLandingPublished(verified, 'jobs-in-theni'), false);
  assert.equal(isLandingPublished(verified, 'pricing'), false);
  assert.equal(isLandingPublished(verified, '_fallback'), false);
  assert.equal(isLandingSlug('admin'), false);
  assert.equal(isLandingSlug('theni-textiles'), true);
  assert.equal(isListingSlug('_fallback'), false);
  assert.equal(isListingSlug('has space'), false);
  assert.equal(isListingSlug('valid-slug_1'), true);
});

test('canonical listings keep existing slugs, suffix duplicates deterministically and never collapse IDs', () => {
  const rows = canonicalListings([
    { id: 'doc-b', slug: 'ags', name: 'B' },
    { id: 'doc-a', slug: 'ags', name: 'A' },
    { id: 'doc-c', slug: '', name: 'C' },
    { id: 'doc-a', slug: 'ags', name: 'A duplicate row' },
  ], (row) => row.name.toLowerCase());
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((row) => row.id), ['doc-a', 'doc-b', 'doc-c']);
  assert.equal(rows[0].slug, 'ags');
  assert.notEqual(rows[1].slug, rows[0].slug);
  assert.equal(new Set(rows.map((row) => row.slug)).size, 3);
  for (const row of rows) assert.equal(isListingSlug(row.slug), true);
  const reversed = canonicalListings([
    { id: 'doc-c', slug: '', name: 'C' },
    { id: 'doc-a', slug: 'ags', name: 'A' },
    { id: 'doc-b', slug: 'ags', name: 'B' },
  ], (row) => row.name.toLowerCase());
  assert.deepEqual(Object.fromEntries(reversed.map((row) => [row.id, row.slug])),
    Object.fromEntries(rows.map((row) => [row.id, row.slug])));
});

test('portfolio indexing requires owner opt-in, published status and a safe custom URL', () => {
  const site = { status: 'published', googleIndex: true, customUrl: 'anbarasan-dev' };
  assert.equal(isPortfolioIndexable(site), true);
  assert.equal(isPortfolioIndexable({ ...site, googleIndex: false }), false);
  assert.equal(isPortfolioIndexable({ ...site, googleIndex: undefined }), false);
  assert.equal(isPortfolioIndexable({ ...site, status: 'draft' }), false);
  assert.equal(isPortfolioIndexable({ ...site, customUrl: 'bad url' }), false);
});

test('salary periods are mapped to schema.org units and reversed ranges stay negotiable', () => {
  assert.equal(salaryPeriod('Monthly'), 'MONTH');
  assert.equal(salaryPeriod('per hour'), 'HOUR');
  assert.equal(salaryPeriod('Per-Day'), 'DAY');
  assert.equal(salaryPeriod('annual'), 'YEAR');
  assert.equal(salaryPeriod('unknown'), undefined);
  assert.deepEqual(salaryAmount(15000, 25000), { minValue: 15000, maxValue: 25000 });
  assert.deepEqual(salaryAmount(20000, 20000), { value: 20000 });
  assert.deepEqual(salaryAmount(0, 12000), { maxValue: 12000 });
  assert.equal(salaryAmount(25000, 15000), undefined);
  assert.equal(formatSalaryDisplay(15000, 25000, 'Monthly'), '₹15,000 – ₹25,000 per month');
  assert.equal(formatSalaryDisplay(500, 0, 'Hourly'), 'From ₹500 per hour');
  assert.equal(formatSalaryDisplay(20000, 20000, 'month'), '₹20,000 per month');
  assert.equal(formatSalaryDisplay(0, 0, 'month'), 'Salary Negotiable');
  assert.equal(formatSalaryDisplay(25000, 15000, 'month'), 'Salary Negotiable');
});

test('job slugs are stable and getJobUrl prefers stored slugs', () => {
  assert.equal(slugify('  Medical Records Reviewer! '), 'medical-records-reviewer');
  assert.equal(generateJobSlug('Medical Records Reviewer', 'AGS IT Solutions', 'Theni'),
    'medical-records-reviewer-ags-it-solutions-theni');
  assert.equal(generateJobSlug('Role', 'Company', 'Theni', '2'), 'role-company-theni-2');
  assert.equal(getJobUrl({ id: 'abc', slug: 'stored-slug', title: 'T', companyName: 'C' }), '/jobs/stored-slug');
  assert.equal(getJobUrl({ id: 'abc', title: 'T', companyName: 'C', location: 'D' }), '/jobs/t-c-d');
  assert.equal(getJobUrl({ id: 'abc' }), '/jobs/abc');
});

test('Google Indexing API is production opt-in only and validates targets strictly', () => {
  const prod = {
    GOOGLE_JOB_INDEXING_ENABLED: 'true', VERCEL_ENV: 'production', NODE_ENV: 'production',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'thenijobs-9f01d',
  };
  assert.equal(indexingEnabled(prod), true);
  assert.equal(indexingEnabled({ ...prod, GOOGLE_JOB_INDEXING_ENABLED: 'false' }), false);
  assert.equal(indexingEnabled({ ...prod, VERCEL_ENV: 'preview' }), false);
  assert.equal(indexingEnabled({ ...prod, NODE_ENV: 'development' }), false);
  assert.equal(indexingEnabled({ ...prod, NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-thenijobs-audit' }), false);
  assert.equal(indexingEnabled({ ...prod, FIRESTORE_EMULATOR_HOST: '127.0.0.1:18080' }), false);
  assert.equal(indexingEnabled({ ...prod, FIREBASE_PROJECT_ID: 'other-project' }), false);

  assert.deepEqual(parseJobTarget({ url: `${JOB_URL_PREFIX}role-company-theni` }),
    { jobId: undefined, slug: 'role-company-theni', type: 'URL_UPDATED' });
  assert.equal(parseJobTarget({ url: 'https://evil.example/jobs/x' }), null);
  assert.equal(parseJobTarget({ url: `${JOB_URL_PREFIX}role`, slug: 'other' }), null);
  assert.equal(parseJobTarget({ jobId: 'abc', type: 'URL_REMOVED' }), null);
  assert.equal(parseJobTarget({ jobId: 'abc', extra: true }), null);
  assert.equal(parseJobTarget({}), null);
});

test('public job HTML must be self-canonical, indexable and the only JobPosting', () => {
  const url = `${JOB_URL_PREFIX}role-company-theni`;
  const jobId = 'job-123';
  const schema = { '@type': 'JobPosting', url, identifier: { value: `THENIJOBS-${jobId}` } };
  const html = `<html><head><link rel="canonical" href="${url}"><meta name="robots" content="index,follow"></head>` +
    `<body><script type="application/ld+json">${JSON.stringify(schema)}</script></body></html>`;
  assert.equal(matchesPublicJobPage(200, html, '', url, jobId, 'URL_UPDATED'), true);
  assert.equal(matchesPublicJobPage(200, html, 'noindex', url, jobId, 'URL_UPDATED'), false);
  assert.equal(matchesPublicJobPage(200, html, '', 'https://www.thenijobs.com/jobs/other', jobId, 'URL_UPDATED'), false);
  assert.equal(matchesPublicJobPage(200, html.replace('role-company-theni', 'stale-slug'), '', url, jobId, 'URL_UPDATED'), false);
  assert.equal(matchesPublicJobPage(503, html, '', url, jobId, 'URL_UPDATED'), false);
  assert.equal(matchesPublicJobPage(404, '', '', url, jobId, 'URL_DELETED'), true);
  assert.equal(matchesPublicJobPage(404, '', '', url, jobId, 'URL_UPDATED'), false);
  const noindexHtml = HTML_NOINDEX.replace('__SCHEMA__', '');
  assert.equal(matchesPublicJobPage(200, noindexHtml, '', url, jobId, 'URL_DELETED'), true);
  assert.equal(matchesPublicJobPage(200, html, '', url, jobId, 'URL_DELETED'), false);
});
const HTML_NOINDEX = '<link rel="canonical" href="x"><meta name="robots" content="noindex">__SCHEMA__';

test('business category map covers every sitemap slug and matches stored labels by whole word', () => {
  assert.ok(BUSINESS_CATEGORY_SITEMAP_SLUGS.length >= 18);
  for (const slug of BUSINESS_CATEGORY_SITEMAP_SLUGS) {
    const group = BUSINESS_CATEGORY_GROUPS[slug];
    assert.ok(group && group.label && group.description, `missing group for ${slug}`);
  }
  assert.equal(new Set(BUSINESS_CATEGORY_SITEMAP_SLUGS).size, BUSINESS_CATEGORY_SITEMAP_SLUGS.length);
  assert.equal(matchesBusinessCategory('IT & Software', 'it-software'), true);
  assert.equal(matchesBusinessCategory('Textiles & Garments', 'textiles'), true);
  assert.equal(matchesBusinessCategory('Healthcare & Hospital', 'healthcare'), true);
  assert.equal(matchesBusinessCategory('Healthcare & Hospital', 'healthcare-hospital'), true);
  assert.equal(matchesBusinessCategory('Hotels & Restaurants', 'hotel-restaurant'), true);
  assert.equal(matchesBusinessCategory('Anything at all', 'all'), true);
  // Whole-word matching: "IT" must not match hospitality and "auto" not "automation".
  assert.equal(matchesBusinessCategory('Hospitality', 'it-software'), false);
  assert.equal(matchesBusinessCategory('Automation Services', 'automobile'), false);
  assert.equal(matchesBusinessCategory('Retail', 'textiles'), false);
  assert.equal(matchesBusinessCategory(undefined, 'textiles'), false);
});

test('location hubs use whole-word category and place matching with approved jobs only', () => {
  const job = {
    id: 'j1', title: 'Security Guard', company: 'AGS', companyName: 'AGS', companySlug: 'ags',
    location: 'Theni', district: 'Theni', state: 'Tamil Nadu', isRemote: false, isUrgent: false,
    category: 'Security', jobType: 'Full-time', skills: [], experience: 'Fresher',
  };
  assert.equal(matchesLocalJob(job, 'theni'), true);
  assert.equal(matchesLocalJob(job, 'madurai'), false);
  assert.equal(matchesLocalJob(job, 'theni', 'security'), true);
  assert.equal(matchesLocalJob(job, 'theni', 'it'), false);
  assert.equal(matchesLocalJob(job, 'theni', 'freshers'), true);
  assert.equal(matchesLocalJob(job, 'theni', 'part-time'), false);
  assert.equal(matchesLocalJob({ ...job, isRemote: true, location: 'Chennai', district: 'Chennai' }, 'theni', 'work-from-home'), true);
  assert.equal(matchesLocalJob({ ...job, isRemote: true, location: 'Chennai', district: 'Chennai' }, 'theni'), false);
  // "IT" is whole-word so it does not match "hospitality" in a title or category.
  assert.equal(matchesLocalJob({ ...job, title: 'Hospitality Associate', category: 'Hospitality', skills: [] }, 'theni', 'it'), false);
  assert.equal(matchesLocalJob({ ...job, title: 'IT Support', category: 'IT', skills: [] }, 'theni', 'it'), true);
  assert.equal(matchesLocalJob(job, 'theni', 'no-such-category'), false);
});

test('deadlines use India end-of-day, earliest field wins and employer edits sync every field', () => {
  const endOfDay = new Date('2026-12-31T23:59:59.999+05:30');
  assert.equal(jobDeadline({ deadline: '2026-12-31' }).getTime(), endOfDay.getTime());
  assert.equal(jobDeadline({ deadline: '31/12/2026' }).getTime(), endOfDay.getTime());
  assert.equal(jobDeadline({ application_deadline: '2026-12-31' }).getTime(), endOfDay.getTime());
  assert.equal(jobDeadline({ expiryDate: '2026-12-31' }).getTime(), endOfDay.getTime());
  assert.equal(jobDeadline({ deadline: '2026-12-31', applicationDeadline: '2026-12-20' }).getTime(),
    new Date('2026-12-20T23:59:59.999+05:30').getTime());
  assert.equal(jobDeadline({ deadline: '2026-02-30' }), null);
  assert.equal(jobDeadline({}), null);

  const now = new Date('2026-12-20T06:00:00Z');
  const fields = deadlineFields('2026-12-31', now);
  assert.equal(fields.deadline, '2026-12-31');
  assert.equal(fields.applicationDeadline, '2026-12-31');
  assert.equal(fields.application_deadline, '2026-12-31');
  assert.equal(fields.expiryDate, '2026-12-31');
  assert.equal(fields.expiresAt.getTime(), endOfDay.getTime());
  assert.equal(deadlineFields('2026-12-01', now), null);
  assert.equal(deadlineFields('not-a-date', now), null);
  assert.equal(deadlineFields('2026-12-31', new Date('2026-12-31T18:30:00Z')), null, 'after India end of day');

  assert.equal(indiaToday(new Date('2026-12-31T18:29:59Z')), '2026-12-31');
  assert.equal(indiaToday(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
  assert.equal(jobDeadlineValue({ deadline: '2026-12-31' }), '2026-12-31');

  const renewal = renewedJobDeadlines(30, now);
  assert.equal(renewal.deadline, '2027-01-19');
  assert.equal(renewal.applicationDeadline, renewal.deadline);
  assert.equal(renewal.application_deadline, renewal.deadline);
  assert.equal(renewal.expiryDate, renewal.deadline);
  assert.ok(renewal.expiresAt instanceof Date);
});

test('job availability requires a public listing plus both approval fields and respects deadlines', () => {
  const live = { status: 'active', isActive: true, approvalStatus: 'approved', deadline: '2026-12-31' };
  assert.equal(hasPublicJobStatus(live), true);
  assert.equal(hasPublicJobStatus({ ...live, approvalStatus: 'pending' }), false);
  assert.equal(hasPublicJobStatus({ ...live, approval_status: 'pending' }), false);
  assert.equal(hasPublicJobStatus({ ...live, approvalStatus: undefined, approval_status: undefined }), true);
  assert.equal(hasPublicJobStatus({ ...live, status: 'closed' }), false);
  assert.equal(hasPublicJobStatus({ ...live, status: 'APPROVED' }), true);
  assert.equal(hasPublicJobStatus({ ...live, isActive: false }), false);
  assert.equal(isJobExpired(live, new Date('2026-12-31T18:29:00Z')).isExpired, false);
  assert.equal(isJobExpired(live, new Date('2026-12-31T18:30:00Z')).reason, 'past_deadline');
  assert.equal(isJobExpired({ ...live, status: 'closed' }, new Date('2026-12-20T00:00:00Z')).reason, 'status_expired');
  assert.equal(isJobExpired({ ...live, status: 'rejected' }, new Date('2026-12-20T00:00:00Z')).reason, 'status_inactive');
  assert.equal(isJobExpired(null).reason, 'not_found');
});
