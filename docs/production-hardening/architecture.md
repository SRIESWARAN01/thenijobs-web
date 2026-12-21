# THENIJOBS architecture

Audit snapshot: December 20, 2026. The application is a Next.js App Router server app; `public/manifest.json` describes the web app. No native Android project or signed Android artifact was in the workspace.

```mermaid
flowchart LR
    Visitors["Visitors · seekers · employers · admins"]
    Domain["www.thenijobs.com · Vercel"]
    Legacy["thenijobs-9f01d.web.app · deployed Firebase Hosting"]
    Pages["Next.js pages · server rendering · public metadata"]
    Client["React client · authenticated dashboards"]
    API["Next.js route handlers · account, hiring, billing, resumes"]
    Marketplace["Public marketplace pages · catalogue and enquiry form"]
    Auth["Firebase Authentication · email, Google, phone"]
    Rules["Firestore and Storage client rules"]
    Firestore["Firestore · companies, jobs, applications, conversations, notifications, subscriptions and payments"]
    Storage["Cloud Storage · media and private resume PDFs"]
    Gateway["Razorpay · order, checkout, capture and webhook"]
    Cron["Scheduled expiry · Vercel cron"]
    Functions["Deployed Cloud Functions · source absent from checkout"]
    Providers["Optional services · WhatsApp · Google Indexing · AI"]
    Crawlers["Search crawlers · robots.txt, XML sitemap and JSON-LD"]

    Visitors --> Domain
    Visitors --> Legacy
    Domain --> Pages
    Pages --> Client
    Pages -->|public projections| Firestore
    Pages --> Marketplace
    Marketplace -->|enquiry write| Rules
    Client -->|sign-in and ID token| Auth
    Client -->|scoped reads and edits| Rules
    Rules --> Firestore
    Rules --> Storage
    Client -->|bearer token| API
    API -->|revocation-aware token check| Auth
    API -->|server-authorized transactions| Firestore
    API -->|authorized resume upload/download| Storage
    Client -->|checkout widget| Gateway
    API <-->|orders, verified capture and signed events| Gateway
    Cron --> API
    API --> Providers
    Legacy --> Functions
    Functions -.-> Firestore
    Crawlers --> Pages
```

## Data boundaries in the audit worktree

- **Identity:** Firebase issues the signed-in user's ID token. Server routes use the authenticated Firebase UID, and privileged routes also read the current Firestore role. Server-managed approval, billing and entitlement fields are outside ordinary client writes.
- **Hiring:** A business registration reserves its slug and links the company atomically. Approval and trial records are server-managed. New employer jobs enter review. Applying commits the application, conversation, employer notification and counter together; the employer's status update commits the candidate alert. Interview scheduling currently creates the interview, updates the application and posts the notice as separate operations.
- **Billing:** The server binds each gateway order to the account, purpose, target, currency and price. Capture confirmation is reconciled before the payment, receipt and eligibility update are committed. This diagram describes the audit implementation; live Razorpay routing and settlement verification remain release gates.
- **Privacy:** New resume files are served by an authenticated download route. Public candidate profiles use an allowlist and expiry check. New company verification documents live in a separate access-controlled collection. Historical bearer URLs and company fields require a migration review.
- **Marketplace:** Company catalogues are saved with the company profile. Indexed item pages resolve the company and render metadata server-side. The enquiry form writes a Firestore lead, which the target company reads in the employer inbox under Firestore rules.
- **Deployment:** Vercel is the observed stack for the canonical site. The Firebase Hosting site remains independently reachable. `firebase.json` contains static rewrites that do not represent the observed SSR deployment. The isolated verification project is `demo-thenijobs-audit`.
- **Public reads and crawlers:** server-rendered public pages and `sitemap.xml` read sanitized Firestore REST projections with a 60-second cache; publication mutations invalidate the cache. The sitemap lists eligible companies, approved active jobs, public marketplace items and fixed hub routes. Crawlers receive server-owned metadata, canonical URLs and JSON-LD rather than client-fetched records.
- **Moderation and indexing:** admin job moderation, job creation, approval/rejection, renewal and cron expiry run through authenticated server routes/transactions and invalidate public caches. Optional Google Indexing API notifications are limited to qualifying individual job URLs and are disabled unless production opt-in and public-page checks pass.
- **Contact configuration:** the official secondary helpline is `+91 70948 26586`, defined in `src/lib/constants.ts` and used by public contact surfaces.
