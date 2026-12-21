import Link from 'next/link';
import { connection } from 'next/server';
import Header from '@/components/navigation/Header';
import BottomNav from '@/components/navigation/BottomNav';
import { getPublicJobsServer } from '@/lib/firebase/firestoreServer';
import { jobBrowseCard } from '@/lib/seo/publicData';
import { matchesLocalJob } from '@/lib/seo/localJobs';
import { LOCATIONS_DATA, CATEGORIES_LIST } from '@/components/seo/locationData';

type JobCard = ReturnType<typeof jobBrowseCard>;

function sortJobs(jobs: JobCard[]) {
  return [...jobs].sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    return b.postedAt - a.postedAt;
  });
}

function JobRow({ job }: { job: JobCard }) {
  return (
    <li className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm hover:shadow-md hover:border-blue-100 transition-all">
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-xl border border-gray-100 bg-white flex items-center justify-center overflow-hidden shrink-0 font-bold text-blue-700">
          {job.logo?.startsWith('http') ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={job.logo} alt="" className="w-full h-full object-cover" loading="lazy" />
          ) : job.logo || job.company?.[0] || 'J'}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-gray-900 text-base leading-tight break-words">
            <Link href={`/jobs/${job.slug || job.id}`} className="hover:text-blue-600">{job.title}</Link>
          </h3>
          <p className="text-xs text-gray-600 mt-1 font-medium break-words">
            <Link href={`/company/${job.companySlug}`} className="hover:text-blue-600 hover:underline">{job.company}</Link>
            {job.isVerified && <span className="ml-1.5 text-emerald-600 font-bold">Verified</span>}
          </p>
          <p className="text-xs text-gray-500 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-emerald-700">{job.salary}</span>
            <span>{job.type}</span>
            <span>{job.location}</span>
            {job.experience && <span>{job.experience}</span>}
            {job.posted && <span>Posted {job.posted}</span>}
            {job.isUrgent && <span className="font-bold text-red-600">Urgent</span>}
          </p>
        </div>
        <Link
          href={`/jobs/${job.slug || job.id}`}
          className="hidden sm:inline-flex shrink-0 items-center px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700"
        >
          View job
        </Link>
      </div>
    </li>
  );
}

/**
 * Body of every `/jobs-in-<location>` and `/jobs-in-<location>/<category>` page.
 *
 * Server-rendered so the job links exist in the initial HTML: these pages were
 * client-only, which left a crawler with a heading and no postings. The jobs
 * come from the same approved, unexpired projection the main directory uses.
 */
export default async function LocationJobs({
  locationSlug,
  categorySlug,
}: {
  locationSlug: string;
  categorySlug?: string;
}) {
  const loc = LOCATIONS_DATA[locationSlug] ?? {
    slug: locationSlug,
    name: locationSlug.charAt(0).toUpperCase() + locationSlug.slice(1),
    district: 'Theni',
    description: `Find the latest job vacancies in ${locationSlug}, Tamil Nadu with direct employer contact on THENIJOBS.`,
    highlights: [],
  };
  const category = categorySlug ? CATEGORIES_LIST.find((entry) => entry.slug === categorySlug) : undefined;

  // Public listings are read per request from the live projection rather than
  // frozen at build time (there are no build-time Firebase credentials).
  await connection();

  let jobs: JobCard[] = [];
  try {
    jobs = sortJobs((await getPublicJobsServer())
      .filter((job) => matchesLocalJob(job, loc.slug, category?.slug))
      .map(jobBrowseCard));
  } catch {
    // Keep the hub page available during a data outage; the sitemap only
    // advertises pages the directory can resolve.
  }

  const heading = category
    ? `${category.name} Jobs in ${loc.name}`
    : `Jobs in ${loc.name}, Tamil Nadu`;
  const intro = category
    ? `Verified ${category.name.toLowerCase()} openings in ${loc.name}, Tamil Nadu. Every listing is posted by a reviewed employer on THENIJOBS.`
    : loc.description;

  return (
    <main className="min-h-screen bg-[#F8FAFC] text-[#0F172A]" style={{ fontFamily: "'Inter', sans-serif" }}>
      <Header />

      <section className="relative pt-20 pb-10 bg-gradient-to-b from-blue-50/70 to-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mb-5 font-medium">
            <Link href="/" className="hover:text-blue-600">Home</Link>
            <span aria-hidden="true">/</span>
            <Link href="/jobs" className="hover:text-blue-600">Jobs</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/jobs-in-${loc.slug}`} className="hover:text-blue-600">Jobs in {loc.name}</Link>
            {category && (
              <>
                <span aria-hidden="true">/</span>
                <span className="text-gray-900 font-bold">{category.name}</span>
              </>
            )}
          </nav>

          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-100/80 text-blue-700 text-xs font-bold mb-3">
              {loc.name}, Tamil Nadu Job Portal
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight mb-4" style={{ fontFamily: "'Poppins', sans-serif" }}>
              {heading}
            </h1>
            <p className="text-base sm:text-lg text-gray-700 leading-relaxed">{intro}</p>
            <p className="text-sm font-semibold text-gray-600 mt-3">
              {jobs.length} active {jobs.length === 1 ? 'opening' : 'openings'} listed
            </p>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid lg:grid-cols-[1fr_300px] gap-8">
          <section aria-labelledby="local-jobs">
            <h2 id="local-jobs" className="text-lg font-bold text-gray-900 mb-4">
              {category ? `${category.name} vacancies in ${loc.name}` : `Latest vacancies in ${loc.name}`}
            </h2>
            {jobs.length > 0 ? (
              <ul className="space-y-3">
                {jobs.map((job) => <JobRow key={job.id} job={job} />)}
              </ul>
            ) : (
              <div className="bg-white rounded-2xl p-10 border border-gray-200 text-center">
                <p className="text-gray-600 mb-4">No active openings are listed in {loc.name} right now.</p>
                <Link href="/jobs" className="inline-block px-5 py-2.5 bg-blue-600 text-white rounded-xl font-semibold text-sm hover:bg-blue-700">
                  Browse all jobs
                </Link>
              </div>
            )}

            <div className="bg-white rounded-2xl p-6 sm:p-8 border border-gray-200 mt-8">
              <h2 className="text-xl font-bold text-gray-900 mb-3" style={{ fontFamily: "'Poppins', sans-serif" }}>
                How to find jobs in {loc.name} with THENIJOBS
              </h2>
              <p className="text-sm text-gray-600 leading-relaxed">
                THENIJOBS lists vacancies from verified local employers. Open a posting to read the full
                description, salary and contact details, then apply directly with your THENIJOBS profile.
                There are no consultancy fees, and every employer profile can be reviewed before you apply.
              </p>
              {loc.highlights.length > 0 && (
                <ul className="mt-4 grid sm:grid-cols-2 gap-2 text-sm text-gray-700">
                  {loc.highlights.map((highlight) => <li key={highlight}>• {highlight}</li>)}
                </ul>
              )}
            </div>
          </section>

          <aside className="space-y-6">
            <nav aria-label="Job categories" className="bg-white rounded-2xl p-5 border border-gray-200">
              <h2 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">
                {category ? `Other categories in ${loc.name}` : `Job categories in ${loc.name}`}
              </h2>
              <ul className="space-y-1.5">
                {CATEGORIES_LIST.filter((entry) => entry.slug !== category?.slug).map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      href={`/jobs-in-${loc.slug}/${entry.slug}`}
                      className="text-sm text-blue-700 hover:underline"
                    >
                      {entry.name} jobs in {loc.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>

            <nav aria-label="Other locations" className="bg-white rounded-2xl p-5 border border-gray-200">
              <h2 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Jobs nearby</h2>
              <ul className="space-y-1.5">
                {Object.values(LOCATIONS_DATA).filter((entry) => entry.slug !== loc.slug).map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      href={category ? `/jobs-in-${entry.slug}/${category.slug}` : `/jobs-in-${entry.slug}`}
                      className="text-sm text-blue-700 hover:underline"
                    >
                      Jobs in {entry.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        </div>
      </div>
      <BottomNav />
    </main>
  );
}
