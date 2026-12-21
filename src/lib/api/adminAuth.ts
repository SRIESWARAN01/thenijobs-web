import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { verifySession } from './session';

export async function verifyAdminAuth(req: Request, requiredRole?: 'super_admin') {
  const session = await verifySession(req);
  if (!session.authorized) return session;

  try {
    const user = (await getAdminFirestore().collection('users').doc(session.uid).get()).data();
    const roles = requiredRole ? [requiredRole] : ['admin', 'super_admin'];
    const blockedStates = ['suspended', 'banned', 'disabled'];
    if (!user || !roles.includes(user.role) ||
        blockedStates.includes(user.status) || blockedStates.includes(user.accountStatus)) {
      return {
        authorized: false as const,
        response: NextResponse.json({ success: false, error: 'Administrator access required.' }, { status: 403 }),
      };
    }
    return { authorized: true as const, uid: session.uid, role: user.role as string, token: session.token };
  } catch (error) {
    console.error('[Admin Auth] Unable to load administrator permissions', error);
    return {
      authorized: false as const,
      response: NextResponse.json({ success: false, error: 'Admin authorization is temporarily unavailable.' }, { status: 503 }),
    };
  }
}
