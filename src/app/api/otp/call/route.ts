import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json({ success: false, error: 'Voice-call verification is unavailable. Use SMS or email sign-in.' }, { status: 410 });
}
