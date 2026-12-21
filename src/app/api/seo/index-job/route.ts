import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { notifyGoogleJobPosting } from '@/lib/seo/googleIndexingApi';
import { indexingEnabled, parseJobTarget } from '@/lib/seo/jobIndexPolicy';

export async function POST(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  const target = parseJobTarget(await safeReadRequestBody(request));
  if (!target) return NextResponse.json({ success: false, error: 'Invalid job identifier or notification type.' }, { status: 400 });
  try {
    const result = await notifyGoogleJobPosting(target);
    return NextResponse.json(result, { status: result.status });
  } catch {
    return NextResponse.json({ success: false, error: 'Could not verify the job publication state.' }, { status: 503 });
  }
}

export async function GET(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;
  return NextResponse.json({
    enabled: indexingEnabled(), canonicalBase: 'https://www.thenijobs.com/jobs/',
    scope: 'Individual JobPosting notifications only', googleAccessVerified: false,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
