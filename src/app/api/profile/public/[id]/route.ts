import { NextResponse } from 'next/server';
import { getEligiblePublicSeekerProfile, projectPublicSeekerProfile } from '@/lib/portfolio/publicSeekerProfile';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const missing = () => NextResponse.json({ error: 'Portfolio not found.' }, { status: 404 });
  try {
    const profile = await getEligiblePublicSeekerProfile(id);
    if (!profile) return missing();
    return NextResponse.json(projectPublicSeekerProfile(profile, true), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[Public Portfolio] Could not load the public profile', error);
    return NextResponse.json({ error: 'Portfolio is temporarily unavailable.' }, { status: 503 });
  }
}
