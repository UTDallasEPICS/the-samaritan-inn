import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import { canViewRequest } from '@/lib/requestAccess';
import type { NextRequest } from 'next/server';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const session = await getServerSessionInfo(req);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const record = await prisma.extendedCurfewRequest.findUnique({ where: { id } });
    // Same people who can see it in a list; others get "Not found" so IDs can't be probed.
    if (!record || !canViewRequest(session, record)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json(record);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch', detail: String(error) }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const session = await getServerSessionInfo(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!can(session.role, 'REVIEW_REQUESTS')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { status, commentsNotes, adminName } = await req.json();
    if (!['APPROVED', 'DENIED', 'PENDING'].includes(status)) {
      return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
    }
    const updated = await prisma.extendedCurfewRequest.update({
      where: { id },
      data: {
        status,
        adminName: adminName ?? null,
        decisionDate: new Date(),
        commentsNotes: commentsNotes ?? null,
      },
    });
    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update', detail: String(error) }, { status: 500 });
  }
}
