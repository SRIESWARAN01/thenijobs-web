import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { resolveAuthRedirect } from '@/lib/authRedirect';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { verifySession } from '@/lib/api/session';
import type { User } from '@/lib/types';

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;

  const { role } = await safeReadRequestBody<{ role?: unknown }>(request, {});
  const provider = session.token.firebase.sign_in_provider;
  if ((role !== 'job_seeker' && role !== 'business_owner') ||
      !['google.com', 'phone'].includes(provider) || (provider === 'phone' && role !== 'job_seeker')) {
    return NextResponse.json({ success: false, error: 'Invalid sign-in provider or account type.' }, { status: 400 });
  }

  try {
    const db = getAdminFirestore();
    const userRef = db.collection('users').doc(session.uid);
    const seekerRef = db.collection('seekerProfiles').doc(session.uid);
    const flagsRef = db.doc('platformSettings/public');
    const profile = await db.runTransaction(async (transaction) => {
      const existing = (await transaction.get(userRef)).data();
      if (existing) return { ...existing, uid: session.uid } as User;
      const flags = (await transaction.get(flagsRef)).data();
      if (flags?.features?.registrationEnabled === false) return null;

      const isBusiness = role === 'business_owner';
      const seekerProfileExists = !isBusiness && (await transaction.get(seekerRef)).exists;
      const { email, name, picture, phone_number: phone } = session.token;
      const now = new Date();
      const newUser: User = {
        uid: session.uid,
        role,
        email: email || '',
        displayName: name || '',
        ...(phone && { phone }),
        ...(picture && { photoURL: picture }),
        authProvider: provider,
        isVerified: provider === 'phone' || session.token.email_verified === true,
        accountStatus: isBusiness ? 'pending_approval' : 'active',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
        ...(isBusiness && { approvalStatus: 'pending', paymentStatus: 'unpaid', isEmployer: true, canPostJobs: false }),
      };
      transaction.create(userRef, newUser);
      if (!isBusiness && !seekerProfileExists) {
        transaction.create(seekerRef, {
          uid: session.uid, name: newUser.displayName, email: newUser.email, phone: phone || '',
          isPortfolioPublic: false, skills: [], experience: [], education: [], createdAt: now, updatedAt: now,
        });
      }
      return newUser;
    });

    if (!profile) return NextResponse.json({ success: false, error: 'Registration is temporarily closed.' }, { status: 403 });
    return NextResponse.json({
      success: true, userId: session.uid, role: profile.role, redirectTo: resolveAuthRedirect(profile),
    });
  } catch (error) {
    console.error('[Registration] Profile creation failed', error);
    return NextResponse.json({ success: false, error: 'Could not finish account setup. Please retry.' }, { status: 503 });
  }
}
