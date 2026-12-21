import { NextResponse } from 'next/server';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getAdminAuth } from '@/lib/firebase/firebaseAdmin';

type SessionResult =
  | { authorized: true; uid: string; token: DecodedIdToken }
  | { authorized: false; response: NextResponse };

const invalidTokenCodes = new Set([
  'auth/argument-error',
  'auth/invalid-argument',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
  'auth/user-not-found',
]);

export async function verifySession(request: Request): Promise<SessionResult> {
  const bearer = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!bearer || bearer.length > 8192) {
    return {
      authorized: false,
      response: NextResponse.json({ success: false, error: 'Please sign in.' }, { status: 401 }),
    };
  }

  try {
    const token = await getAdminAuth().verifyIdToken(bearer, true);
    if (token.firebase?.sign_in_provider === 'anonymous') {
      return {
        authorized: false,
        response: NextResponse.json({ success: false, error: 'Please sign in with a verified sign-in method.' }, { status: 401 }),
      };
    }
    return { authorized: true, uid: token.uid, token };
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code && invalidTokenCodes.has(code)) {
      return {
        authorized: false,
        response: NextResponse.json({ success: false, error: 'Session expired or invalid. Please sign in again.' }, { status: 401 }),
      };
    }
    console.error('[Session] Firebase token verification unavailable', code);
    return {
      authorized: false,
      response: NextResponse.json({ success: false, error: 'Sign-in verification is temporarily unavailable.' }, { status: 503 }),
    };
  }
}

export function isDocumentId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 1500 && /^[^/\s]+$/.test(value) &&
    value !== '.' && value !== '..' && !/^__.*__$/.test(value);
}
