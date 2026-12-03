import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { MAX_NAME_LENGTH, normalizeName } from '@/lib/names';
import { describeSalesforceError, lookupSalesforceUser } from '@/lib/salesforce';
import { isStaffRole, normalizeSalesforceEmail } from '@/lib/salesforce-links';
import type { NextRequest } from 'next/server';

const PROFILE_SELECT = { id: true, name: true, email: true, role: true, salesforceEmail: true } as const;

export async function GET(req: NextRequest) {
  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: PROFILE_SELECT });
  return user
    ? NextResponse.json(user)
    : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

// After saving, tell the caseworker whether Salesforce recognizes the email.
// Never blocks the save: if Salesforce can't be checked, we say so.
async function checkSalesforceEmail(email: string): Promise<{ level: 'ok' | 'warning'; message: string }> {
  try {
    const result = await lookupSalesforceUser(email);
    switch (result.status) {
      case 'active':
        return { level: 'ok', message: 'Found an active Salesforce user with this email.' };
      case 'inactive':
        return { level: 'warning', message: 'This Salesforce user is deactivated, so schedules can\'t be sent as them.' };
      case 'email_only':
        return {
          level: 'warning',
          message: `This email belongs to a Salesforce user whose username is "${result.username}". Enter that username instead.`,
        };
      case 'not_found':
        return { level: 'warning', message: 'No Salesforce user matches this email. Check for typos.' };
    }
  } catch (error) {
    console.error('Salesforce user lookup failed:', error);
    return {
      level: 'warning',
      message: `Saved, but we couldn't check it against Salesforce: ${describeSalesforceError(error)}`,
    };
  }
}

// Lets any logged-in user update their own display name, and staff their Salesforce email.
export async function PATCH(req: NextRequest) {
  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: { name?: unknown; salesforceEmail?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  const data: { name?: string; salesforceEmail?: string | null } = {};

  if ('name' in body) {
    const name = normalizeName(body.name);
    if (!name) {
      return NextResponse.json(
        { error: `Name is required and must be ${MAX_NAME_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    data.name = name;
  }

  if ('salesforceEmail' in body) {
    if (!isStaffRole(session.role)) {
      return NextResponse.json({ error: 'Only staff can set a Salesforce email.' }, { status: 403 });
    }
    const email = normalizeSalesforceEmail(body.salesforceEmail);
    if (!email.ok) {
      return NextResponse.json({ error: email.error }, { status: 400 });
    }
    data.salesforceEmail = email.value;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
  }

  try {
    const updated = await prisma.user.update({
      where: { id: session.id },
      data,
      select: PROFILE_SELECT,
    });
    const salesforceCheck = updated.salesforceEmail && 'salesforceEmail' in data
      ? await checkSalesforceEmail(updated.salesforceEmail)
      : null;
    return NextResponse.json({ ...updated, salesforceCheck });
  } catch (error) {
    console.error('Failed to update profile:', error);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
