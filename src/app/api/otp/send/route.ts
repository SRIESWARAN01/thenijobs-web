import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json({ success: false, error: 'Use the mobile sign-in form to request an SMS from Firebase.' }, { status: 410 });
}
