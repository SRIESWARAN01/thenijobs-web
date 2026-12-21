import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { getCompanyBySlugServer } from '@/lib/firebase/firestoreServer';
import { isListingSlug } from '@/lib/seo/publicListings';
import { canonicalCompanyUrl } from '@/lib/seo/seoEngine';
import { invalidateListings } from '@/lib/seo/publicCache';

const sitemapUrl = 'https://www.thenijobs.com/sitemap.xml';

export async function POST(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  const body = await safeReadRequestBody<Record<string, unknown>>(request, {});
  const { companyId, slug } = body;
  if ((!companyId && !slug) || Object.keys(body).some(key => key !== 'companyId' && key !== 'slug') ||
      (companyId !== undefined && !isListingSlug(companyId)) || (slug !== undefined && !isListingSlug(slug))) {
    return NextResponse.json({ success: false, error: 'Invalid company identifier.' }, { status: 400 });
  }
  try {
    const company = await getCompanyBySlugServer(companyId || slug!, true);
    if (!company?.indexable || (companyId && company.id !== companyId) || (slug && company.slug !== slug)) {
      return NextResponse.json({ success: false, error: 'Company is not eligible at this canonical URL.' }, { status: 409 });
    }
    invalidateListings('companies');
    return NextResponse.json({
      success: true, submitted: false, sitemapUrl, url: canonicalCompanyUrl(company.slug),
      ...(company.landingPublished && { websiteUrl: `https://www.thenijobs.com/${company.slug}` }),
      message: 'Eligible for sitemap discovery. Check Search Console for actual index coverage.',
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Could not verify company publication.' }, { status: 503 });
  }
}

export async function GET(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  return NextResponse.json({ sitemapUrl, discovery: 'Sitemap and public links', googleAccessVerified: false },
    { headers: { 'Cache-Control': 'private, no-store' } });
}
