# THENIJOBS SEO audit

Snapshot: December 21, 2026. Production observations and local repair evidence are separate.

## Post-deployment verification

Production deployment `8714465703` for commit `710fc93` is live on `https://www.thenijobs.com`. The sitemap returned HTTP 200 and parsed as XML with 207 URLs (19 business pages, 144 location/category pages, 12 company profiles, 6 jobs-family entries and the remaining hub/marketplace pages). Representative live pages returned 200 with self-canonicals: `/`, `/jobs`, `/businesses`, `/daily-jobs`, `/pricing`, `/contact`, `/jobs-in-theni` and `/jobs-in-theni/freshers`. The sample job detail contained one H1, `JobPosting` JSON-LD and company links; `/company/middle-mate` contained one H1. Unknown category content returns `noindex, nofollow`. This verifies technical crawlability and deployed output only; Google index coverage and ranking still require Search Console evidence.

## Production observations

| Request | Result |
| --- | --- |
| `https://www.thenijobs.com/` | 200 on Vercel; homepage title, description, one H1 and canonical for `www.thenijobs.com`. |
| `https://thenijobs.com/` | 308 to `https://www.thenijobs.com/`. |
| `/robots.txt` and `/sitemap.xml` | Both 200. All 208 unique sitemap URLs returned HTTP 200 to `HEAD` without redirects. This includes six `/jobs` family entries, 12 `/company` family entries and six `/marketplace` family entries; counts include index pages where present. |
| `/companies`, `/businesses`, `/company` | `/companies` redirects 308 to `/businesses`; `/businesses` returns a self-canonical 200. Bare `/company` was a 200 with the homepage canonical. |
| `/jobs/sales-officer-mramsingh-agro-foods-pvt-ltd-theni` | 200, self-canonical, one H1 and `JobPosting` in initial HTML. |
| `/company/middle-mate` | 200, self-canonical, `LocalBusiness` in initial HTML. The heading was absent from the initial response. |
| `/marketplace/product/middle-mate/1795342908177` | 200, self-canonical, `Product` in initial HTML. The heading was absent from the initial response. |
| `https://thenijobs-9f01d.web.app/` | 200, separate serving stack, `index, follow` and an apex `https://thenijobs.com` canonical in the observed HTML. |

These are point-in-time HTTP and HTML observations. A `HEAD` check does not detect a soft 404. Google index coverage, rich-result eligibility, search ranking and field Core Web Vitals were not verified.

Lighthouse 13.9.1 audited the live homepage: **Performance 42, Accessibility 95, Best Practices 100, SEO 100**. The lab run reported FCP 2.7 s, LCP 4.4 s, TBT 10,130 ms, CLS 0 and 3,171 KiB transferred. A separate Chromium reload with browser cache bypassed recorded five tasks above 50 ms, 549 ms of long-task blocking, and a longest task of 284 ms. These runs used different execution conditions and do not measure field LCP, INP or CLS. The desktop homepage check had a viewport width of 800 px and content width of 795 px.

The live homepage and hero image returned HSTS and `nosniff`. The CSP was report-only. The existing hero image was cacheable for 30 days with seven days of stale-while-revalidate.

## Implemented in the audit worktree

| Change | Intended outcome |
| --- | --- |
| Consistent job deadlines and visibility | Interpret date-only deadlines through the end of the date in India; handle historic timestamp/date fields and status spellings. Exclude closed, archived, deleted and expired postings from `JobPosting` and the sitemap. |
| Job and company canonical paths | Preserve established slugs. Resolve regular Firestore job document IDs ahead of streaming so redirects can return HTTP 308. Keep legacy alias handling in the page. Redirect bare `/company` to `/businesses`. |
| Company visibility | Guard server reads used by company pages and marketplace detail pages; do not render metadata or public schema from non-directory companies. |
| Seeker metadata and privacy | Public UID portfolios require a current entitlement and opt-in. Server-generated metadata and JSON-LD use a limited profile. Embedded previews no longer change the host page's robots, title or canonical tags. |
| Indexed URLs | Preserve live job, directory, company, marketplace and portfolio route families. Existing redirects from `/companies` and `/services` stay in place. |
| Homepage LCP image | Lighthouse identified the 343,774-byte hero background as LCP. A responsive `<picture>` now selects the 42,446-byte rendition at narrow widths and prioritizes the selected resource. Local Chromium loaded the small rendition at 390 px and the original at 800 px. This reduces the mobile image bytes by 88%; the production LCP improvement has not been measured. |

Vercel recorded a successful protected Preview for `2807934`, which contains the hero change. The live homepage still served the previous revision; the mobile asset returned 404 there.

The final isolated production build rendered `Product` structured data for a new approved listing. A pending listing returned HTTP 200 with `noindex` and no `Product` schema. The smoke test also confirmed an approved company and product in the sitemap, HTTP 308 from a job document ID to its slug, and exclusion of an expired job from both the sitemap and `JobPosting` markup.

## Release-candidate verification (December 21, 2026)

The uncommitted SEO worktree was built and exercised against the isolated `demo-thenijobs-audit` project and production build (`next start`), without touching production data or external indexing services:

- **Crawlable server-rendered listings:** `/`, `/jobs`, `/businesses`, all 18 business-category pages, the nine location hubs and their category routes, `/daily-jobs`, `/pricing`, company profiles, company landing pages, job details and marketplace item pages now resolve their public data and metadata on the server. Initial HTML contains one `H1`, self-referential canonicals and crawlable `/jobs/...` and `/company/...` links where listings exist.
- **Plan-independent eligibility:** verified, active, publicly listed businesses and approved, active, unexpired jobs enter public projections and the sitemap regardless of subscription plan, while rejected, pending-verification, archived, deleted, suspended, opted-out, expired or closed records stay excluded. Landing publication and suspended websites are checked separately.
- **Stable URLs:** existing slugs are retained, legacy collisions receive deterministic suffixes, and newly created companies/jobs reserve slugs transactionally. Unknown location categories return `noindex` 404 content (`dynamicParams = false`; the root loading boundary streams a 200 soft-404 response).
- **Structured data and copy:** `LocalBusiness` uses district when no street address exists; `JobPosting`, `Product` and pricing `OfferCatalog` are server-rendered; pricing, registration and feature-lock copy use the shared 15-day trial constant; the unsupported "indexed within 3–7 days" claim was removed; location hubs render job links without client-only loaders.
- **Google notification safety:** `/api/seo/*` endpoints require an authenticated admin, verify the target is currently public and that its public HTML is indexable, sanitize errors, and leave Indexing API calls behind an explicit production opt-in. No Indexing API or Search Console submissions were made.
- **Sitemap:** `prepareSitemap()` escapes XML, removes token-bearing and duplicate image URLs, and keeps the 208 observed production page URLs plus new eligible listings; the live sitemap will be regenerated by the deployed code.
- **Contact details:** the secondary helpline is now `+91 70948 26586` in constants, footer, contact metadata, documentation and tests.

Verification results: standalone TypeScript passed; Node regression suite **507/507 passed** (105 suites); ESLint **0 errors, 1,050 warnings**; `npm audit --audit-level=low` found **0 vulnerabilities**; isolated production build exited 0; emulator production smoke passed all groups (OTP, onboarding/approval, PDF and applications, privacy/talent, billing fail-closed, cleanup 410, redirects/expiry/sitemap); SSR crawlability script passed **79/79** checks.

## Release checks still required

- Compare the full production sitemap with the release sitemap, including legacy aliases and removed/expired jobs. Check HTTP status and redirect chains against a production-like deployment. Next.js streaming can return 200 plus `noindex` for unknown detail URLs; record soft 404s separately from true HTTP 404s.
- Confirm Search Console property access, submit the canonical sitemap if required, and verify real job structured data with the Rich Results Test. No Search Console submissions were made during this audit.
- Check rendered headings and business/product content on detail pages that fill in their main content after hydration.
- Reconcile Firebase Hosting's duplicate site and canonical policy after confirming app links and rollback. Its existing SSR release was not changed.
- Measure representative job details, directory, marketplace and authenticated workflows on mobile/desktop under production load. Lighthouse lab results do not replace field measurements.
