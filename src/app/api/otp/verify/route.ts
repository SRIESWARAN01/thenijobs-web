import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json({ success: false, verified: false, error: 'Use the mobile sign-in form to verify the SMS code with Firebase.' }, { status: 410 });
}
