import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getPublicJobCanonicalSlugById } from '@/lib/firebase/firestoreServer';

/**
 * THENIJOBS — Edge Canonical Domain Redirection Middleware
 *
 * Enforces https://www.thenijobs.com as the primary canonical production domain.
 * Permanently redirects (HTTP 301) alias/apex domains (thenijobs.com, thenijobs.in, www.thenijobs.in)
 * to https://www.thenijobs.com, preventing redirect loops, duplicate content, and split SEO equity.
 *
 * NOTE: www.thenijobs.com is the authoritative canonical domain configured on Vercel.
 * Requests arriving at www.thenijobs.com must NEVER redirect back to apex thenijobs.com,
 * as Vercel's edge already 308-redirects apex to www, which would cause an infinite ERR_TOO_MANY_REDIRECTS loop.
 */
export async function proxy(request: NextRequest) {
  // Respect Vercel forwarded host header if present, falling back to Host header
  const rawHost = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const hostname = rawHost.split(':')[0].toLowerCase();

  // Alias and apex domains that must permanently 301-redirect to canonical https://www.thenijobs.com
  const isAliasHost =
    hostname === 'thenijobs.com' ||
    hostname === 'thenijobs.in' ||
    hostname === 'www.thenijobs.in';

  if (isAliasHost) {
    const url = request.nextUrl.clone();
    url.protocol = 'https';
    url.host = 'www.thenijobs.com';
    url.port = '';
    return NextResponse.redirect(url, 301);
  }

  // Resolve Firestore document IDs before the page's loading boundary sends a 200.
  const jobId = /^\/jobs\/([a-z0-9]{20}|[a-f0-9]{64})\/?$/i.exec(request.nextUrl.pathname)?.[1];
  if (jobId && (request.method === 'GET' || request.method === 'HEAD')) {
    const slug = await getPublicJobCanonicalSlugById(jobId);
    if (slug && slug !== jobId) {
      const url = request.nextUrl.clone();
      url.pathname = `/jobs/${encodeURIComponent(slug)}`;
      return NextResponse.redirect(url, 308);
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static chunks)
     * - _next/image (image optimization API)
     * - favicon, logo and static image files
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
