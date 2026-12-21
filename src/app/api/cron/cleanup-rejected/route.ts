import { NextResponse } from 'next/server';

export function GET() {
  return NextResponse.json(
    { success: false, error: 'Automatic purging is disabled. Rejected registrations are retained for review.' },
    { status: 410 },
  );
}

export const POST = GET;
