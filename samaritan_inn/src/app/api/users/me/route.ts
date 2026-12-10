import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { can } from '@/lib/permissions';
import { MAX_NAME_LENGTH, normalizeName } from '@/lib/names';
import { isActiveSalesforceUsername } from '@/lib/salesforce';
import type { NextRequest } from 'next/server';

export async function GET(req: NextRequest) {
  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!can(session.role, 'EDIT_OWN_SALESFORCE_USERNAME')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { salesforceUsername: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }
    return NextResponse.json(user);
  } catch (error) {
    console.error('users/me GET error:', error);
    return NextResponse.json(
      { error: 'Unable to load your Salesforce username.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSessionInfo(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const input = body as Record<string, unknown>;
  const data: { name?: string; salesforceUsername?: string | null } = {};

  if ('name' in input) {
    const name = normalizeName(input.name);
    if (!name) {
      return NextResponse.json(
        { error: `Name is required and must be ${MAX_NAME_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    data.name = name;
  }

  if ('salesforceUsername' in input) {
    if (!can(session.role, 'EDIT_OWN_SALESFORCE_USERNAME')) {
      return NextResponse.json(
        { error: 'Only staff can update a Salesforce username.' },
        { status: 403 }
      );
    }
    if (typeof input.salesforceUsername !== 'string') {
      return NextResponse.json(
        { error: 'Salesforce username must be text.' },
        { status: 400 }
      );
    }

    const username = input.salesforceUsername.trim() || null;
    if (username && username.length > 255) {
      return NextResponse.json(
        { error: 'Salesforce username must be 255 characters or fewer.' },
        { status: 400 }
      );
    }

    if (username) {
      let isActive: boolean;
      try {
        isActive = await isActiveSalesforceUsername(username);
      } catch (error) {
        console.error('Salesforce username validation failed:', error);
        return NextResponse.json(
          { error: 'Unable to validate this username with Salesforce. Please try again.' },
          { status: 502 }
        );
      }
      if (!isActive) {
        return NextResponse.json(
          { error: 'No active Salesforce user was found with that username.' },
          { status: 422 }
        );
      }
    }

    data.salesforceUsername = username;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  }

  try {
    const user = await prisma.user.update({
      where: { id: session.id },
      data,
      select: { name: true, salesforceUsername: true },
    });
    return NextResponse.json(user);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return NextResponse.json(
        { error: 'That Salesforce username is already assigned to another user.' },
        { status: 409 }
      );
    }
    console.error('users/me PATCH error:', error);
    return NextResponse.json(
      { error: 'Unable to update your profile.' },
      { status: 500 }
    );
  }
}
