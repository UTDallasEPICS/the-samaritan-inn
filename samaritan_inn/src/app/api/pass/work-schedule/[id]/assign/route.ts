import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import { isStaffRole } from '@/lib/salesforce-links';
import type { NextRequest } from 'next/server';

// Reassigns a work schedule to a different caseworker (used from the detail popup).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!can(session.role, 'REVIEW_REQUESTS')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let caseworkerId: unknown;
  try {
    ({ assignedCaseworkerId: caseworkerId } = await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (typeof caseworkerId !== 'string' || !caseworkerId.trim()) {
    return NextResponse.json({ error: 'Choose a caseworker.' }, { status: 400 });
  }

  try {
    const caseworker = await prisma.user.findUnique({
      where: { id: caseworkerId.trim() },
      select: { id: true, name: true, role: true },
    });
    if (!caseworker || !isStaffRole(caseworker.role)) {
      return NextResponse.json({ error: 'That user is not an active caseworker.' }, { status: 400 });
    }

    const existing = await prisma.workSchedule.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    await prisma.workSchedule.update({
      where: { id },
      data: { assignedCaseworkerId: caseworker.id },
    });

    return NextResponse.json({
      assignedCaseworker: { id: caseworker.id, name: caseworker.name },
    });
  } catch (error) {
    console.error('Failed to reassign caseworker:', error);
    return NextResponse.json({ error: 'Failed to reassign caseworker' }, { status: 500 });
  }
}
