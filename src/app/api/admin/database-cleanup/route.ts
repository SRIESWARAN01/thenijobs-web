import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';

export async function GET(request: Request) {
  const admin = await verifyAdminAuth(request);
  if (!admin.authorized) return admin.response;

  try {
    const db = getAdminFirestore();
    const [users, companies, subscriptions, rejectedUsers, rejectedCompanies] = await Promise.all([
      db.collection('users').count().get(),
      db.collection('companies').count().get(),
      db.collection('subscriptions').count().get(),
      db.collection('users').where('approvalStatus', '==', 'rejected').count().get(),
      db.collection('companies').where('verificationStatus', '==', 'rejected').count().get(),
    ]);
    return NextResponse.json({
      success: true,
      summary: {
        users: users.data().count,
        companies: companies.data().count,
        subscriptions: subscriptions.data().count,
        rejectedUsers: rejectedUsers.data().count,
        rejectedCompanies: rejectedCompanies.data().count,
      },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('[Admin Retention] Could not read database counts', error);
    return NextResponse.json({ success: false, error: 'Unable to load retention counts.' }, { status: 503 });
  }
}

export function POST() {
  return NextResponse.json({ success: false, error: 'Bulk cleanup is no longer available.' }, { status: 410 });
}
