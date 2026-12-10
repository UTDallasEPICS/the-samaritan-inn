import { NextResponse } from 'next/server';

// Public registration is disabled; resident accounts are created through the admin-only endpoint.
function notFound() {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

export const GET = notFound;
export const POST = notFound;
