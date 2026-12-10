import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { getFormSubmitter, requestListWhere, withAssignedCaseworkerNames } from '@/lib/requestAccess';
import type { NextRequest } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      assignedCaseworkerId,
      todayDate,
      datesRequested,
      reason,
      choreCoveredById,
      choreCoverageSignature,
      signatureDate,
      residentSignature,
    } = body;

    // File it under the logged-in user, never an ID or name sent by the browser.
    const submitter = await getFormSubmitter(req);
    if (submitter instanceof NextResponse) return submitter;

    if (
      !datesRequested?.trim() ||
      !reason?.trim() ||
      !residentSignature?.trim()
    ) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const request = await prisma.passRequest.create({
      data: {
        userId: submitter.id,
        todayDate: new Date(todayDate),
        residentName: submitter.name,
        datesRequested,
        reason,
        choreCoveredById: choreCoveredById || null,
        choreCoverageSignature: choreCoverageSignature || null,
        signatureDate: new Date(signatureDate || todayDate),
        residentSignature,
        assignedCaseworkerId: assignedCaseworkerId || null,
      },
    });

    return NextResponse.json(request);
  } catch (error) {
    console.error('Error creating pass request:', error);
    return NextResponse.json({ error: 'Failed to submit request', detail: String(error) }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const session = await getServerSessionInfo(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const requests = await prisma.passRequest.findMany({
      where: requestListWhere(session),
      orderBy: { submittedAt: 'desc' },
    });
    return NextResponse.json(await withAssignedCaseworkerNames(requests));
  } catch (error) {
    console.error('Error fetching pass requests:', error);
    return NextResponse.json({ error: 'Failed to fetch requests' }, { status: 500 });
  }
}
