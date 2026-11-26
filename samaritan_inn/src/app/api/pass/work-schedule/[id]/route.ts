import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import {
  createSalesforceWorkSchedule,
  ensureContactHasResidentHousehold,
  findSalesforceContactIdByEmail,
  findSalesforceUsernameByEmail,
  isValidSalesforceContactId,
} from '@/lib/salesforce';
import type { NextRequest } from 'next/server';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const record = await prisma.workSchedule.findUnique({
      where: { id },
      include: { days: true },
    });
    if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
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

    const existing = await prisma.workSchedule.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    const shouldSyncToSalesforce = status === 'APPROVED';
    let salesforceContactId: string | null = null;
    let salesforceUsername: string | null = null;

    if (shouldSyncToSalesforce) {
      const resident = await prisma.user.findUnique({
        where: { id: existing.userId },
        select: { email: true, salesforceContactId: true },
      });
      if (!resident) {
        return NextResponse.json({ error: 'Resident account could not be found.' }, { status: 400 });
      }
      salesforceContactId = resident.salesforceContactId?.trim() ?? null;
      if (!salesforceContactId || !isValidSalesforceContactId(salesforceContactId)) {
        salesforceContactId = await findSalesforceContactIdByEmail(resident.email);
        await prisma.user.update({
          where: { id: existing.userId },
          data: { salesforceContactId },
        });
      }
      if (!isValidSalesforceContactId(salesforceContactId)) {
        return NextResponse.json(
          { error: 'This resident is not linked to a valid Salesforce Contact.' },
          { status: 400 }
        );
      }

      if (!existing.assignedCaseworkerId) {
        return NextResponse.json(
          { error: 'Assign a caseworker before approving this work schedule.' },
          { status: 400 }
        );
      }

      const assignedCaseworker = await prisma.user.findUnique({
        where: { id: existing.assignedCaseworkerId },
        select: { email: true, salesforceUsername: true, role: true },
      });
      if (
        !assignedCaseworker ||
        !['admin', 'caseworker', 'lead_lifecoach'].includes(assignedCaseworker.role)
      ) {
        return NextResponse.json(
          { error: 'The assigned caseworker could not be resolved to an eligible Prisma user.' },
          { status: 400 }
        );
      }
      // Use the saved Salesforce username if there is one; otherwise find the caseworker's
      // Salesforce user by their app email and remember it for next time.
      let assignedSalesforceUsername = assignedCaseworker.salesforceUsername?.trim() || null;
      if (!assignedSalesforceUsername) {
        assignedSalesforceUsername = await findSalesforceUsernameByEmail(assignedCaseworker.email);
        if (!assignedSalesforceUsername) {
          return NextResponse.json(
            {
              error: `No active Salesforce user has the email ${assignedCaseworker.email}. The caseworker's app email must match their Salesforce email.`,
            },
            { status: 400 }
          );
        }
        const otherOwner = await prisma.user.findFirst({
          where: { salesforceUsername: assignedSalesforceUsername, NOT: { id: existing.assignedCaseworkerId } },
          select: { email: true },
        });
        if (otherOwner) {
          return NextResponse.json(
            {
              error: `Salesforce user ${assignedSalesforceUsername} is already linked to another app account (${otherOwner.email}).`,
            },
            { status: 409 }
          );
        }
        await prisma.user.update({
          where: { id: existing.assignedCaseworkerId },
          data: { salesforceUsername: assignedSalesforceUsername },
        });
      }
      salesforceUsername = assignedSalesforceUsername;
    }

    const updated = await prisma.workSchedule.update({
      where: { id },
      data: {
        status,
        adminName: adminName ?? null,
        decisionDate: new Date(),
        commentsNotes: commentsNotes ?? null,
      },
    });

    if (shouldSyncToSalesforce) {
      try {
        const savedSchedule = await prisma.workSchedule.findUnique({
          where: { id },
          include: { days: true },
        });
        if (!savedSchedule) {
          throw new Error('Approved work schedule could not be reloaded from Prisma.');
        }
        if (!salesforceContactId || !salesforceUsername) {
          throw new Error('Salesforce caseworker configuration could not be resolved.');
        }
        await ensureContactHasResidentHousehold(salesforceContactId);
        await createSalesforceWorkSchedule(
          savedSchedule,
          salesforceContactId,
          salesforceUsername
        );
      } catch (error) {
        console.error('Approved work schedule Salesforce sync failed:', error);
        return NextResponse.json(
          {
            error: 'Approval was saved, but Salesforce work schedule creation failed.',
            detail: error instanceof Error ? error.message : 'Unknown Salesforce error.',
          },
          { status: 502 }
        );
      }
    }

    return NextResponse.json(updated);
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update', detail: String(error) }, { status: 500 });
  }
}
