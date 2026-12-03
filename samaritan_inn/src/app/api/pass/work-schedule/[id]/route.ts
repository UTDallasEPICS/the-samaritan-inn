import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import {
  createSalesforceWorkSchedule,
  describeSalesforceError,
  isAllowedSalesforceJwtUsername,
  isValidSalesforceId,
} from '@/lib/salesforce';
import { isStaffRole, normalizeSalesforceEmail, normalizeSalesforceId } from '@/lib/salesforce-links';
import type { NextRequest } from 'next/server';

// Temporary: while residents are being linked, unlinked residents sync to this test Contact.
function getTestContactId() {
  const result = normalizeSalesforceId(process.env.SF_TEST_CONTACT_ID);
  return result.ok ? result.value : null;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const record = await prisma.workSchedule.findUnique({
      where: { id },
      include: { days: true, user: { select: { salesforceContactId: true } } },
    });
    if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const caseworker = record.assignedCaseworkerId
      ? await prisma.user.findUnique({
          where: { id: record.assignedCaseworkerId },
          select: { id: true, name: true, role: true },
        })
      : null;

    const { user, ...schedule } = record;
    const residentLinked = !!user?.salesforceContactId;
    return NextResponse.json({
      ...schedule,
      residentSalesforceLinked: residentLinked,
      usingTestContact: !residentLinked && !!getTestContactId(),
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

// Strips the joined resident row so the response shape matches what the UI already expects.
function withoutUser<T extends { user: unknown }>(record: T): Omit<T, 'user'> {
  const copy: Partial<T> = { ...record };
  delete copy.user;
  return copy as Omit<T, 'user'>;
}

type SyncTarget = { ok: true; contactId: string; username: string } | { ok: false; message: string };

// Works out which Salesforce Contact + caseworker login to sync with, or why we can't.
async function resolveSyncTarget(schedule: {
  id: string;
  assignedCaseworkerId: string | null;
  user: { salesforceContactId: string | null } | null;
}): Promise<SyncTarget> {
  const residentId = normalizeSalesforceId(schedule.user?.salesforceContactId);
  const contactId = (residentId.ok && residentId.value) || getTestContactId();
  if (!contactId || !isValidSalesforceId(contactId)) {
    return {
      ok: false,
      message:
        "This resident isn't linked to Salesforce yet. An admin can add their Salesforce Contact ID on the Manage Users page.",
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
    select: { name: true, role: true, email: true, salesforceEmail: true },
  });
  if (!caseworker || !isStaffRole(caseworker.role)) {
    // Deleted or no longer staff: unlink them so the schedule can be reassigned.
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

  // Login email by default (original behaviour); a Salesforce email on their Profile overrides it.
  const email = normalizeSalesforceEmail(caseworker.salesforceEmail || caseworker.email);
  if (!email.ok || !email.value) {
    return {
      ok: false,
      message: `${caseworker.name} doesn't have a usable Salesforce email. They can add one on their Profile page.`,
    };
  }
  if (!isAllowedSalesforceJwtUsername(email.value)) {
    return {
      ok: false,
      message: `${caseworker.name}'s Salesforce email (${email.value}) isn't in SF_JWT_ALLOWED_USERNAMES on this server. If their Salesforce username is different from their login email, they can add it on their Profile page.`,
    };
  }

  return { ok: true, contactId, username: email.value };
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

    const existing = await prisma.workSchedule.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Always save the decision first so a Salesforce problem never loses it.
    const updated = await prisma.workSchedule.update({
      where: { id },
      data: {
        status,
        adminName: adminName ?? null,
        decisionDate: new Date(),
        commentsNotes: commentsNotes ?? null,
      },
      include: { days: true, user: { select: { salesforceContactId: true } } },
    });

    if (status !== 'APPROVED') {
      return NextResponse.json(withoutUser(updated));
    }

    // `saved: true` tells the UI the decision is stored even though the sync didn't happen.
    const syncWarning = (message: string, httpStatus: number) =>
      NextResponse.json(
        { error: `Decision saved, but not sent to Salesforce. ${message}`, saved: true },
        { status: httpStatus }
      );

    const target = await resolveSyncTarget(updated);
    if (!target.ok) {
      return syncWarning(target.message, 409);
    }

    try {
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
