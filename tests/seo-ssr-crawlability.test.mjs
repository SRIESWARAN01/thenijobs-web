import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve('src');
const read = (relative) => readFileSync(path.join(src, relative), 'utf8');

test('homepage renders job and company listings on the server', () => {
  const page = read('app/page.tsx');
  assert.match(page, /await connection\(\)/);
  assert.match(page, /getPublicJobsServer\(\)/);
  assert.match(page, /getCompaniesForBrowse\(\)/);
  assert.match(page, /<TrendingJobs initialJobs=\{openings\}/);
  assert.match(page, /<FeaturedBusinesses companies=\{companies\}/);
  assert.match(page, /<TrustedEmployersStrip employers=\{employers\}/);
  assert.match(page, /try \{[\s\S]*catch \{/);

  for (const [file, prop] of [
    ['components/home/TrendingJobs.tsx', 'initialJobs'],
    ['components/home/FeaturedBusinesses.tsx', 'initialCompanies'],
    ['components/home/TrustedEmployersStrip.tsx', 'initialEmployers'],
  ]) {
    const section = read(file);
    assert.match(section, new RegExp(prop), `${file} accepts ${prop}`);
    assert.match(section, new RegExp(`if \\(${prop}\\) return;`), `${file} skips the client fetch when server data exists`);
  }
});

test('location and category hubs render crawlable links from the shared projection', () => {
  const hub = read('components/seo/LocationJobs.tsx');
  assert.doesNotMatch(hub, /^['"]use client/m);
  assert.match(hub, /await connection\(\)/);
  assert.match(hub, /getPublicJobsServer\(\)/);
  assert.match(hub, /matchesLocalJob\(/);
  assert.match(hub, /href=\{`\/jobs\/\$\{job\.slug \|\| job\.id\}`\}/);
  assert.match(hub, /href=\{`\/company\/\$\{job\.companySlug\}`\}/);
  assert.match(hub, /<h1\b/);
  assert.match(hub, /catch \{/);
  assert.match(read('components/seo/LocationCategoryPage.tsx'), /<LocationJobs locationSlug=\{locationSlug\} categorySlug=\{categorySlug\}/);

  const locationRoutes = readdirSync(path.join(src, 'app')).filter((name) => name.startsWith('jobs-in-'));
  assert.ok(locationRoutes.length >= 9, 'expected nine or more location routes');
  for (const route of locationRoutes) {
    const file = path.join(src, 'app', route, 'page.tsx');
    assert.ok(existsSync(file), `${route}/page.tsx exists`);
    const source = readFileSync(file, 'utf8');
    assert.match(source, /LocationJobs|LocationCategoryPage/, `${route} uses the shared hub`);
    const categoryFile = path.join(src, 'app', route, '[category]', 'page.tsx');
    assert.match(readFileSync(categoryFile, 'utf8'), /export const dynamicParams = false;/, `${route} rejects unknown categories with 404`);
    assert.doesNotMatch(source, /LocationJobPageClient|CategoryJobPageClient/, `${route} has no client-only hub`);
  }
  for (const removed of [
    'components/seo/LocationJobPageClient.tsx',
    'components/seo/CategoryJobPageClient.tsx',
    'app/businesses/[category]/BusinessCategoryPageClient.tsx',
  ]) {
    assert.equal(existsSync(path.join(src, removed)), false, `${removed} should be deleted`);
  }
});

test('business category pages cover every sitemap slug without a client-only loader', () => {
  const page = read('app/businesses/[category]/page.tsx');
  assert.doesNotMatch(page, /^['"]use client/m);
  assert.match(page, /getCompaniesForBrowse\(\)/);
  assert.match(page, /matchesBusinessCategory\(business\.category, category\)/);
  assert.match(page, /BUSINESS_CATEGORY_SITEMAP_SLUGS/);
  assert.match(page, /<h1\b/);
  assert.match(page, /canonical: canonicalUrl/);
  assert.match(page, /<Link href=\{`\/company\/\$\{business\.slug\}`\}/);

  const sitemap = read('app/sitemap.ts');
  assert.match(sitemap, /BUSINESS_CATEGORY_SITEMAP_SLUGS/);
});

test('company, landing, job, directory and pricing pages start from server data', () => {
  for (const [file, pattern] of [
    ['app/company/[slug]/page.tsx', /getCompanyBySlugServer\(slug\)/],
    ['app/company/[slug]/page.tsx', /getCompanyPageContent\(company\)/],
    ['app/[companySlug]/page.tsx', /getCompanyBySlugServer\(companySlug\)/],
    ['app/jobs/[id]/page.tsx', /getJobByIdServer\(id\)/],
    ['app/jobs/page.tsx', /getJobsForBrowse\(\)/],
    ['app/seeker/jobs/page.tsx', /getJobsForBrowse\(\)/],
    ['app/businesses/page.tsx', /getCompaniesForBrowse\(\)/],
    ['app/seeker/companies/page.tsx', /getCompaniesForBrowse\(\)/],
    ['app/marketplace/[type]/[companySlug]/[itemId]/page.tsx', /getMarketplaceItemServer\(type, companySlug, itemId\)/],
    ['app/pricing/page.tsx', /getSubscriptionCatalog\(\)/],
  ]) {
    assert.match(read(file), pattern, `${file} should use server data (${pattern})`);
  }
  assert.equal(existsSync(path.join(src, 'app/company/[slug]/CompanyProfilePageClient.tsx')), false);
  assert.equal(existsSync(path.join(src, 'app/[companySlug]/CompanyLandingPageClient.tsx')), false);

  const pricing = read('app/pricing/PricingClient.tsx');
  assert.match(pricing, /plans\.map\(/);
  assert.match(pricing, /featureMatrix\.map\(/);
  assert.match(read('app/pricing/page.tsx'), /plans\.filter\(plan => plan\.isActive/);

  const detail = read('app/jobs/[id]/page.tsx');
  assert.match(detail, /if \(job\.slug !== id\) permanentRedirect/);
  assert.match(detail, /robots: \{ index: job\.indexable, follow: true \}/);
  assert.match(detail, /if \(!job\.isActive\) return <JobDetailPageClient id=\{job\.id\} \/>/);
  // A closed job must not be embedded in public HTML or the React payload.
  assert.match(detail, /if \(!job\.isActive\)[\s\S]*?\n\s*const breadcrumbs/);

  const landing = read('app/[companySlug]/page.tsx');
  assert.match(landing, /if \(!company\.landingPublished\)/);
  assert.match(landing, /robots: \{ index: false, follow: true \}/);
});

test('daily jobs hub server-renders active listings with crawlable job links', () => {
  const page = read('app/daily-jobs/page.tsx');
  assert.match(page, /await connection\(\)/);
  assert.match(page, /getPublicJobsServer\(true\)/);
  assert.match(page, /<DailyJobsClient initialJobs=\{initialJobs\} \/>/);
  const client = read('app/daily-jobs/DailyJobsClient.tsx');
  assert.match(client, /useState<DailyJob\[\]>\(initialJobs \?\? \[\]\)/);
  assert.match(client, /if \(initialJobs\) return;/);
  assert.match(client, /href=\{`\/jobs\/\$\{job\.slug \|\| job\.id\}`\}/);
});

test('admin SEO page makes no automated ranking or indexing claims', () => {
  const admin = read('app/admin/seo/page.tsx');
  assert.doesNotMatch(admin, /indexNow|instant.?index|guaranteed/i);
  assert.match(admin, /Search Console/);
  assert.match(admin, /Rich Results/);
  const register = read('app/company/register/page.tsx');
  assert.doesNotMatch(register, /Google will index your page within/i);
  assert.doesNotMatch(register, /indexed within \d/);
});

test('employer deadline edits write one synchronized field set and reuse public expiry rules', () => {
  const quick = read('components/employer/JobQuickUpdateModals.tsx');
  assert.match(quick, /import \{ deadlineFields, indiaToday \} from '@\/lib\/seo\/expiredJobUtils'/);
  assert.match(quick, /const saveDeadline = \(\) => \{[\s\S]*deadlineFields\(deadline\)/);
  assert.match(quick, /onClick=\{saveDeadline\}/);
  assert.match(quick, /min=\{indiaToday\(\)\}/);

  for (const file of [
    'components/jobs/editor/CompanyJobsListManager.tsx',
    'components/jobs/editor/CompanyJobDetailManager.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /import \{[^}]*jobDeadline[^}]*\} from '@\/lib\/seo\/expiredJobUtils'/, `${file} uses shared deadline`);
    assert.match(source, /jobDeadline\(j/, `${file} resolves status through jobDeadline`);
    assert.doesNotMatch(source, /j\.deadline\.includes\('\/'\)/, `${file} no longer hand-parses deadline strings`);
  }
});

test('trial copy follows the shared 15-day constant', () => {
  const constants = read('lib/constants.ts');
  assert.match(constants, /FREE_TRIAL_DURATION_DAYS = 15/);
  assert.match(constants, /FREE_TRIAL_NAME = `\$\{FREE_TRIAL_DURATION_DAYS\}-Day Free Trial`/);
  for (const file of [
    'components/employer/FeatureLockModal.tsx',
    'lib/notifications/adminWhatsAppAlert.ts',
    'lib/subscriptionService.ts',
    'app/employer/post-job/page.tsx',
    'app/employer/layout.tsx',
    'app/employer/dashboard/page.tsx',
    'app/admin/subscriptions/page.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /FREE_TRIAL_NAME/, `${file} should use FREE_TRIAL_NAME`);
    assert.doesNotMatch(source, /7-Day Free Trial|7-day Standard free trial|7-Day Free Trial Active/i, `${file} keeps stale 7-day trial copy`);
  }
});

test('employer website tooling distinguishes published pages from private previews', () => {
  const page = read('app/employer/website/page.tsx');
  assert.match(page, /isDirectoryCompany|isLandingPublished|allowsIndexing/);
  assert.match(page, /\/employer\/website\/preview/);
  const preview = read('app/employer/website/preview/page.tsx');
  assert.match(preview, /robots: \{ index: false/);
  const layout = read('app/employer/layout.tsx');
  assert.match(layout, /'\/employer\/website'/);
});
