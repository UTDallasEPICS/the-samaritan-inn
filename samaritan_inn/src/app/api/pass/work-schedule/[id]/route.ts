import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import {
  createSalesforceWorkSchedule,
  describeSalesforceError,
  ensureContactHasResidentHousehold,
  isValidSalesforceContactId,
} from '@/lib/salesforce';
import { isStaffRole, normalizeSalesforceId } from '@/lib/salesforce-links';
import { MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH } from '@/lib/work-schedule-validation';
import { canViewRequest } from '@/lib/requestAccess';
import type { NextRequest } from 'next/server';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const session = await getServerSessionInfo(req);
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const record = await prisma.workSchedule.findUnique({
      where: { id },
      include: { days: true, user: { select: { salesforceContactId: true } } },
    });
    // Same people who can see it in a list; others get "Not found" so IDs can't be probed.
    if (!record || !canViewRequest(session, record)) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const caseworker = record.assignedCaseworkerId
      ? await prisma.user.findUnique({
          where: { id: record.assignedCaseworkerId },
          select: { id: true, name: true, role: true },
        })
      : null;

    const { user, ...schedule } = record;
    return NextResponse.json({
      ...schedule,
      residentSalesforceLinked: isValidSalesforceContactId(user?.salesforceContactId ?? ''),
      // 'missing' = the ID points at a user that was deleted or is no longer staff.
      assignedCaseworker: !record.assignedCaseworkerId
        ? null
        : caseworker && isStaffRole(caseworker.role)
          ? { id: caseworker.id, name: caseworker.name }
          : 'missing',
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to fetch', detail: String(error) }, { status: 500 });
  }
}

function withoutUser<T extends { user: unknown }>(record: T): Omit<T, 'user'> {
  const copy: Partial<T> = { ...record };
  delete copy.user;
  return copy as Omit<T, 'user'>;
}

type SyncTarget =
  | { ok: true; contactId: string; username: string }
  | { ok: false; message: string };

type ScheduleForSync = {
  id: string;
  assignedCaseworkerId: string | null;
  user: {
    salesforceContactId: string | null;
  } | null;
};

async function resolveSyncTarget(schedule: ScheduleForSync): Promise<SyncTarget> {
  if (!schedule.user) {
    return { ok: false, message: 'The resident account could not be found.' };
  }

  const storedContactId = normalizeSalesforceId(schedule.user.salesforceContactId);
  const contactId =
    storedContactId.ok && storedContactId.value && isValidSalesforceContactId(storedContactId.value)
      ? storedContactId.value
      : null;

  if (!contactId) {
    return {
      ok: false,
      message:
        "This resident isn't linked to a Salesforce Contact. Add their Salesforce Client ID on Manage Users, then retry.",
    };
  }

  if (!schedule.assignedCaseworkerId) {
    return {
      ok: false,
      message: 'No caseworker is assigned. Choose one under "Assigned Caseworker" above.',
    };
  }

  const caseworker = await prisma.user.findUnique({
    where: { id: schedule.assignedCaseworkerId },
    select: { name: true, role: true, salesforceUsername: true },
  });
  if (!caseworker || !isStaffRole(caseworker.role)) {
    await prisma.workSchedule.update({
      where: { id: schedule.id },
      data: { assignedCaseworkerId: null },
    });
    return {
      ok: false,
      message:
        'The assigned caseworker was removed or is no longer staff, so they were unassigned. Choose a new caseworker under "Assigned Caseworker" above.',
    };
  }

  const username = caseworker.salesforceUsername?.trim();
  if (!username) {
    return {
      ok: false,
      message: `${caseworker.name} needs to add their Salesforce username on the Profile page.`,
    };
  }

  return { ok: true, contactId, username };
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
    if (commentsNotes != null && typeof commentsNotes !== 'string') {
      return NextResponse.json({ error: 'Comments must be text.' }, { status: 400 });
    }
    const normalizedCommentsNotes =
      typeof commentsNotes === 'string' ? commentsNotes.trim() : null;
    if (
      status === 'APPROVED' &&
      normalizedCommentsNotes !== null &&
      normalizedCommentsNotes.length > MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH
    ) {
      return NextResponse.json(
        {
          error: `Comments must be ${MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH} characters or fewer for Salesforce. Shorten the comment and submit the approval again.`,
        },
        { status: 400 }
      );
    }

    const existing = await prisma.workSchedule.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Save the decision first so a Salesforce problem never loses it.
    const updated = await prisma.workSchedule.update({
      where: { id },
      data: {
        status,
        adminName: adminName ?? null,
        decisionDate: new Date(),
        commentsNotes: normalizedCommentsNotes || null,
      },
      include: {
        days: true,
        user: { select: { salesforceContactId: true } },
      },
    });

    if (status !== 'APPROVED') {
      return NextResponse.json(withoutUser(updated));
    }

    const syncWarning = (message: string, httpStatus: number) =>
      NextResponse.json(
        { error: `Decision saved, but not sent to Salesforce. ${message}`, saved: true },
        { status: httpStatus }
      );

    let target: SyncTarget;
    try {
      target = await resolveSyncTarget(updated);
    } catch (error) {
      console.error('Approved work schedule Salesforce target resolution failed:', error);
      return syncWarning(`${describeSalesforceError(error)} Use "Retry Salesforce Sync" to try again.`, 502);
    }
    if (!target.ok) {
      return syncWarning(target.message, 409);
    }

    try {
      await ensureContactHasResidentHousehold(target.contactId);
      await createSalesforceWorkSchedule(updated, target.contactId, target.username);
    } catch (error) {
      console.error('Approved work schedule Salesforce sync failed:', error);
      return syncWarning(`${describeSalesforceError(error)} Use "Retry Salesforce Sync" to try again.`, 502);
    }

    return NextResponse.json(withoutUser(updated));
  } catch (error) {
    return NextResponse.json({ error: 'Failed to update', detail: String(error) }, { status: 500 });
  }
}
