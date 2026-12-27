import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import {
  describeSalesforceError,
  findSalesforceContactIdByClientId,
  findSalesforceContactIdByEmail,
} from '@/lib/salesforce';
import type { NextRequest } from 'next/server';

// Admins resolve a resident to a Salesforce Contact by Client ID or account email.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!can(session.role, 'MANAGE_USERS')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const lookupByEmail = input.lookupByEmail === true;
  const unlink = input.unlink === true;
  const clientId = input.clientId;
  const hasClientId = typeof clientId === 'string';

  if (
    [lookupByEmail, unlink, hasClientId].filter(Boolean).length !== 1 ||
    (hasClientId && !clientId.trim())
  ) {
    return NextResponse.json(
      { error: 'Provide a Client ID, choose account-email lookup, or unlink the Contact.' },
      { status: 400 }
    );
  }

  const resident = await prisma.user.findFirst({
    where: { id, role: 'resident' },
    select: { id: true, email: true },
  });
  if (!resident) {
    return NextResponse.json({ error: 'Resident not found' }, { status: 404 });
  }

  let contactId: string | null = null;
  if (lookupByEmail || typeof clientId === 'string') {
    try {
      if (lookupByEmail) {
        contactId = await findSalesforceContactIdByEmail(resident.email);
      } else if (typeof clientId === 'string') {
        contactId = await findSalesforceContactIdByClientId(clientId.trim());
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('No Salesforce Contact matched')) {
        return NextResponse.json({ error: error.message }, { status: 404 });
      }
      if (error instanceof Error && error.message.includes('Multiple Salesforce Contacts matched')) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      console.error('Salesforce Contact lookup failed:', error);
      return NextResponse.json(
        { error: `Salesforce Contact lookup failed. ${describeSalesforceError(error)}` },
        { status: 502 }
      );
    }
  }

  try {
    const updated = await prisma.user.update({
      where: { id: resident.id },
      data: { salesforceContactId: contactId },
      select: { id: true, salesforceContactId: true },
    });
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return NextResponse.json(
          { error: 'That Salesforce Contact ID is already linked to another resident.' },
          { status: 409 }
        );
      }
      if (error.code === 'P2025') {
        return NextResponse.json({ error: 'Resident not found' }, { status: 404 });
      }
    }
    console.error('Failed to update Salesforce Contact ID:', error);
    return NextResponse.json({ error: 'Failed to update Salesforce Contact ID' }, { status: 500 });
  }
}
