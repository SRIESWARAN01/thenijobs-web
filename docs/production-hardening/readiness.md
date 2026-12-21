# THENIJOBS production readiness — December 20, 2026

**Release decision: owner-directed production deployment on December 21, 2026.** Core hardening and SEO changes are committed after isolated verification; the rollback baseline is production deployment `8700017205` (`ebb99f5`). Real SMS delivery, Razorpay settlement, historical data reconciliation and live post-deployment checks remain tracked below.

[Architecture diagram](architecture.md) · [SEO report](seo.md)

## Status and evidence

| Workstream | Status | Evidence or outstanding work |
| --- | --- | --- |
| Repository and recovery | COMPLETED AND VERIFIED | Actual repo is `thenijobs-web-main/thenijobs-web-main`. Dependency updates, deployment-guide redactions, the responsive homepage image and the remaining hardening/SEO work were pushed without force to [`audit/production-hardening`](https://github.com/SRIESWARAN01/thenijobs-web/tree/audit/production-hardening). Recovery ref `recovery/pre-production-audit-ebb99f5` points to baseline `ebb99f5`; a separate recovery patch preserves the five pre-audit edits, which were excluded from the commits. The audit branch was fast-forwarded to `main` for the owner-requested release. |
| Dependencies | COMPLETED AND VERIFIED | Next.js 16.5.3, Firebase 13.5.1, Firebase Admin 14.7.0, Firestore 9.4.1 and Storage 9.1.0. SheetJS 0.20.3 round-tripped XLSX, XLS and CSV fixtures. The production audit fell from 25 findings to zero; the full audit, including dev dependencies, also reported zero. |
| Firebase SMS sign-in | COMPLETED AND VERIFIED | Emulator rejected an incorrect code, accepted the issued code, and returned a Firebase identity. Chromium exercised `/login?method=phone&redirect=...` against a production build. The requested seeker page opened, and Firestore recorded a verified seeker with the phone provider. |
| Real SMS, Google and recovery | BLOCKED | Carrier delivery, Firebase authorized domains and production reCAPTCHA need a controlled staging account. Web phone sign-in remains behind `NEXT_PUBLIC_FIREBASE_PHONE_AUTH_ENABLED`. Production Google/recovery flows were not exercised. |
| Business signup and admin approval | COMPLETED AND VERIFIED | Isolated requests verified idempotent registration, distinct slugs on collision, private company verification fields, and authorization denial for a non-admin. In Chromium, an admin approved a test business; Firestore recorded the approval and one 15-day trial. |
| Employer jobs and seeker applications | COMPLETED AND VERIFIED | Chromium submitted a job through the employer wizard, approved it from the admin queue, and applied as a seeker. The live emulator document showed `active` and the apply request returned `201`. The repeat/concurrency smoke checks verified one job ID or application and one applicant-count increment. |
| Resumes | COMPLETED AND VERIFIED | PDF upload, authenticated owner download, a company's download via its application, refusal for an unrelated business, and owner removal were checked with the Firebase Storage emulator. New PDF uploads are capped at 4 MiB. |
| Existing resume URLs and company records | PENDING | Inventory legacy Firebase download tokens and their references before migrating. Historical public company docs can still contain contact or verification fields, including admin-imported records. New private records do not clean up historical data. |
| Directory, talent search and marketplace | COMPLETED AND VERIFIED | In the isolated build, restricted talent summaries omitted contact details and private candidates. An approved employer published a product in Chromium. A signed-out visitor submitted an enquiry, and the employer inbox displayed the new lead, its submitted email and a legacy-name fixture. Production compatibility with historical catalogue URLs remains open. |
| Public seeker portfolios | COMPLETED BUT NOT VERIFIED | The isolated public profile endpoint denied an unpaid profile. Public UID portfolios now require a current entitlement and opt-in; successful purchase, template publishing and continued service of historical links need staging verification. |
| Billing and receipts | COMPLETED BUT NOT VERIFIED | Emulator checked `401` without a session, price mismatch `409`, and `503` for subscription and public-portfolio checkout without a gateway. Order and payment counts were unchanged, and the portfolio stayed private. Captured-only settlement and verified receipt retrieval are implemented. |
| Razorpay E2E | BLOCKED | No test credentials were available. Live keys were not used. Test successful/failed/cancelled/delayed captures, duplicate webhook delivery, renewals, approval-dependent activation and receipts using test mode with isolated Firebase. Existing in-flight orders need reconciliation before cutover. |
| Credential history | BLOCKED | `THENIJOBS_DEPLOYMENT_AND_ROLLBACK.md` and `THENIJOBS_PRODUCTION_DEPLOYMENT_GUIDE.md` contained the same live-format Razorpay credential pair. The audit branch redacts the pair. It did not match the locally configured secret, and its status in Razorpay is unknown. GitHub reported secret scanning is disabled. Review and revoke the exposed credential if still active; the default branch and Git history still contain it. |
| In-app notifications and data retention | COMPLETED AND VERIFIED | Employer and candidate Firestore alerts verified during hiring. Admin retention read returned data and the old bulk write returned `410`. |
| Saved jobs and interview scheduling | COMPLETED AND VERIFIED | Chromium saved the published test job and showed it in Saved Jobs. The employer scheduled an in-person interview from Candidate Pipeline. Firestore recorded one saved job, one application, one applicant-count increment, one scheduled interview and the candidate's interview notice. Delivery and retry behavior for reminders remain unverified. |
| Other dashboards and integrations | PENDING | Separate staging walkthroughs are still needed for company-account recovery/reset, bulk import, public portfolio templates and external AI. WhatsApp delivery needs provider verification. No web push registration or service worker was found in this checkout. |
| Visual verification | COMPLETED BUT NOT VERIFIED | Chromium covered the main seeker, employer and admin paths against the emulator-backed server. Checked an 800 px viewport and a narrow 389 px layout. Real-device and full dashboard coverage remain outstanding. |
| SEO repairs | COMPLETED AND VERIFIED | Public pages are server-rendered from sanitized projections: home, jobs, businesses, 18 business categories, nine location hubs and category hubs, daily jobs, pricing, company/landing/job/marketplace detail. Isolated SSR checks passed 79/79 (one H1, canonicals, crawlable links, structured data, trial copy, unknown-route noindex). Sitemap XML escaping/token stripping passed strict parsing. Plan-independent eligibility includes verified businesses and approved active jobs while excluding expired/unapproved/opted-out records. Google Indexing API admin guards and public-page validation are tested. Secondary helpline updated to +91 70948 26586. Actual Google index coverage, Search Console and rankings remain unverified because the APIs are unavailable. |
| Performance | COMPLETED BUT NOT VERIFIED | A live Lighthouse mobile lab run scored 42 for performance; LCP was 4.4 s and TBT 10,130 ms. The responsive hero asset is 88% smaller on mobile and browser selection was checked at 390 and 800 px. Receipt generation is loaded on demand and private talent reads are bounded. There is no comparable post-deployment performance measurement. |
| Branch preview | COMPLETED AND VERIFIED | GitHub reports Vercel Preview deployment `8706376969` succeeded for `2807934`. Unauthenticated requests redirect to Vercel SSO, so the preview's pages and Firebase configuration could not be verified. |
| Production web, rules and functions deployment | BLOCKED | Vercel serves the main site; GitHub's deployment record identified `ebb99f5` as the latest production revision during the audit. Firebase Hosting remains reachable. The Firebase CLI listed live payment, application, candidate contact, moderation, automation and SSR functions. Historical Functions source at `1a13c6a` includes payment and application entry points; it was not matched to the live revisions. The workstation has no linked Vercel project or token, verified staging release or payment cutover. |
| Android | BLOCKED | No Gradle project, native source, APK or AAB was found. The live web manifest and its three icons returned 200; the manifest uses standalone display. This does not verify native installation or Android release signing. No signing keys were modified. |

## Verification evidence

- Worktree regression suite: **507 passed, 0 failed across 105 suites**, including new executable policy tests for public listings, canonical collisions, sitemap XML, Google indexing guards and SSR crawlability source checks. The suite includes source checks and fixtures; it does not establish provider behavior.
- Crawler-style SSR verification against the isolated production build passed **79/79** checks across the sitemap, home, directories, business categories, company/landing/job/marketplace detail pages, daily jobs, all nine location hubs and category hubs, pricing and registration copy.
- Archived snapshots of the pushed preview (`2807934`) and the pre-audit baseline (`ebb99f5`) each had **477 passes and the same 9 failures** when run with the same isolated dependencies. Eight are source assertions for auth/payment routes; one requires local backup files excluded from clean copies. These are separate from the updated worktree suite.
- Standalone TypeScript check: passed. ESLint: **0 errors, 1,050 warnings**. `npm audit --audit-level=low`: **0 reported vulnerabilities**.
- The final isolated production build passed on Windows with Node.js 24.21.0: Turbopack compiled and all 343 static-generation tasks completed. Location hubs, business pages and detail routes correctly build as dynamic server-rendered routes.
- `node tests/emulator-production-smoke.mjs` passed against `next start` and the Auth, Firestore and Storage emulators. Checks included the application counter, conversation, notification, PDF bytes and authorization, catalogue approval, sitemap contents and unchanged billing record counts. No production Firebase writes, live OTP sends or Razorpay charges were made.
- The presence of deployed Firebase functions was confirmed by a read-only CLI inventory. The deployment list does not establish their runtime authorization, code revision or current webhook routing.

## Reproduction

Run `npm test`, `npx tsc --noEmit --incremental false`, `npm run lint`, `npm audit`, and `npm run build` from the app directory. Run builds and integration checks from a clean copy with no workstation `.env`, payment keys, service-account file or backups.

Run Firebase emulators with Java 21 and `firebase emulators:start --project demo-thenijobs-audit --only auth,firestore,storage`. Start Next.js on `127.0.0.1:15311` from the isolated copy with:

| Variable | Isolated value |
| --- | --- |
| `FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | `demo-thenijobs-audit` |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | `demo-thenijobs-audit-api-key` |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | `demo-thenijobs-audit.firebaseapp.com` |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | `demo-thenijobs-audit.appspot.com` |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | `1:100000000000:web:0000000000000000000000` |
| `NEXT_PUBLIC_FIREBASE_EMULATORS`, `NEXT_PUBLIC_FIREBASE_PHONE_AUTH_ENABLED` | `true` |
| `FIREBASE_AUTH_EMULATOR_HOST` | `127.0.0.1:19099` |
| `FIRESTORE_EMULATOR_HOST` | `127.0.0.1:18080` |
| `FIREBASE_STORAGE_EMULATOR_HOST` | `127.0.0.1:19199` |

Run `node tests/emulator-production-smoke.mjs` with the same server emulator variables and `AUDIT_WEB_URL` pointing to the loopback app (default `http://127.0.0.1:15311`). The smoke test writes its records only to this demo project. Its billing checks expect no gateway keys; configure real test-mode credentials separately when exercising settlement.

## Rollout and rollback gates

1. Obtain a dedicated Firebase/Vercel staging target, securely configure Razorpay test credentials and webhook secrets, and obtain the deployed Functions source and configuration. Set `RAZORPAY_TEST_FIREBASE_PROJECT_ID` to the staging Firebase project. Establish which clients use the live order, ad payment, candidate contact, talent search and application callables, and which URLs receive webhooks.
2. Export current Firestore data and record Hosting releases, deployed Firestore rules, Storage rules, indexes, function revisions and the previous Vercel deployment. Keep access limited and rehearse rollback in staging. Review orders created before server-owned bindings; reconcile against Razorpay before migrating billing.
3. Verify user onboarding, legacy/company access, rule queries and indexes with representative anonymized fixtures. Review legacy mappings that have a user-side `companyId` but no matching owner or staff assignment; establish membership from verified records. Verify real OTP and gateway flows in staging. Audit company/contact projections and migrate existing resume token links without disabling the only working copy.
4. Confirm required production indexes are ready. Promote the tested server and compatible client/rules together in an approved window. Monitor authentication errors, order and receipt transitions, job publication and alerts. Roll back the application and rules together if write failures or entitlement inconsistencies rise. Reconcile any capture or entitlement committed after release without overwriting payment history.
