import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import { normalizeSalesforceId } from '@/lib/salesforce-links';
import type { NextRequest } from 'next/server';

// Admins link (or unlink, with a blank value) a resident to their Salesforce Contact.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!can(session.role, 'MANAGE_USERS')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let raw: unknown;
  try {
    ({ salesforceContactId: raw } = await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const contactId = normalizeSalesforceId(raw);
  if (!contactId.ok) {
    return NextResponse.json({ error: contactId.error }, { status: 400 });
  }

  try {
    const updated = await prisma.user.update({
      where: { id },
      data: { salesforceContactId: contactId.value },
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
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }
    }
    console.error('Failed to update Salesforce Contact ID:', error);
    return NextResponse.json({ error: 'Failed to update Salesforce Contact ID' }, { status: 500 });
  }
}
