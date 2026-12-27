import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';
import { getFormSubmitter, requestListWhere, withAssignedCaseworkerNames } from '@/lib/requestAccess';
import {
  MAX_SALESFORCE_EMPLOYER_LOCATION_LENGTH,
  MAX_SALESFORCE_EMPLOYER_NAME_LENGTH,
  MAX_SALESFORCE_TRAVEL_TIME_LENGTH,
  normalizeSalesforceTravelTime,
  WORK_SCHEDULE_DAY_CODES,
  WORK_SCHEDULE_EMPLOYMENT_STATUSES,
  WORK_SCHEDULE_TRANSPORTATION_VALUES,
} from '@/lib/work-schedule-validation';
import type { NextRequest } from 'next/server';

interface DayInput {
  dayOfWeek: string;
  startTime: string | null;
  endTime: string | null;
}

const isAllowedValue = <T extends readonly string[]>(
  values: T,
  value: unknown
): value is T[number] => typeof value === 'string' && values.includes(value);

function parseDayTime(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return undefined;
  const time = value.trim();
  if (!time) return null;
  return /^(?:([01]\d|2[0-3])):([0-5]\d)$/.test(time) ? time : undefined;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    const {
      assignedCaseworkerId,
      room,
      employmentStatus,
      employerName,
      employerLocation,
      weekOf,
      transportation,
      estimatedTravelTime,
      residentSignature,
      signatureDate,
      days,
    } = body as Record<string, unknown>;

    // File it under the logged-in user, never an ID or name sent by the browser.
    const submitter = await getFormSubmitter(req);
    if (submitter instanceof NextResponse) return submitter;

    if (
      !isAllowedValue(WORK_SCHEDULE_EMPLOYMENT_STATUSES, employmentStatus) ||
      typeof weekOf !== 'string' ||
      !weekOf.trim() ||
      !isAllowedValue(WORK_SCHEDULE_TRANSPORTATION_VALUES, transportation) ||
      typeof residentSignature !== 'string' ||
      !residentSignature.trim() ||
      typeof room !== 'string' ||
      typeof assignedCaseworkerId !== 'string' ||
      typeof signatureDate !== 'string'
    ) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    if (employmentStatus === 'EMPLOYED' && (typeof employerName !== 'string' || !employerName.trim())) {
      return NextResponse.json({ error: 'Employer name required when employed' }, { status: 400 });
    }
    if (typeof employerName === 'string' && employerName.length > MAX_SALESFORCE_EMPLOYER_NAME_LENGTH) {
      return NextResponse.json(
        { error: `Employer name must be ${MAX_SALESFORCE_EMPLOYER_NAME_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    if (employerName !== undefined && employerName !== null && typeof employerName !== 'string') {
      return NextResponse.json({ error: 'Employer name must be text.' }, { status: 400 });
    }
    if (
      typeof employerLocation === 'string' &&
      employerLocation.length > MAX_SALESFORCE_EMPLOYER_LOCATION_LENGTH
    ) {
      return NextResponse.json(
        { error: `Employer location must be ${MAX_SALESFORCE_EMPLOYER_LOCATION_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    if (
      employerLocation !== undefined &&
      employerLocation !== null &&
      typeof employerLocation !== 'string'
    ) {
      return NextResponse.json({ error: 'Employer location must be text.' }, { status: 400 });
    }
    if (estimatedTravelTime !== undefined && typeof estimatedTravelTime !== 'string') {
      return NextResponse.json({ error: 'Estimated travel time must be text.' }, { status: 400 });
    }
    const travelTime = typeof estimatedTravelTime === 'string' ? estimatedTravelTime : '';
    if (normalizeSalesforceTravelTime(travelTime).length > MAX_SALESFORCE_TRAVEL_TIME_LENGTH) {
      return NextResponse.json(
        {
          error: `Estimated travel time must be ${MAX_SALESFORCE_TRAVEL_TIME_LENGTH} Salesforce characters or fewer after formatting (for example, '400 minutes' becomes '400 min').`,
        },
        { status: 400 }
      );
    }

    const weekOfDate = new Date(weekOf);
    if (Number.isNaN(weekOfDate.getTime())) {
      return NextResponse.json({ error: 'Please provide a valid week.' }, { status: 400 });
    }
    const signatureDateValue = new Date(signatureDate);
    if (Number.isNaN(signatureDateValue.getTime())) {
      return NextResponse.json({ error: 'Please provide a valid signature date.' }, { status: 400 });
    }
    const monthOf = weekOfDate.toLocaleString('default', { month: 'long', year: 'numeric' });

    if (!Array.isArray(days) || days.length !== WORK_SCHEDULE_DAY_CODES.length) {
      return NextResponse.json({ error: 'Provide one schedule entry for each day of the week.' }, { status: 400 });
    }
    const dayRows: DayInput[] = [];
    const seenDays = new Set<string>();
    for (const day of days) {
      if (!day || typeof day !== 'object' || Array.isArray(day)) {
        return NextResponse.json({ error: 'Invalid schedule day.' }, { status: 400 });
      }
      const { dayOfWeek, startTime, endTime } = day as Record<string, unknown>;
      if (!isAllowedValue(WORK_SCHEDULE_DAY_CODES, dayOfWeek) || seenDays.has(dayOfWeek)) {
        return NextResponse.json({ error: 'Each weekday must be included exactly once.' }, { status: 400 });
      }
      seenDays.add(dayOfWeek);

      const parsedStart = parseDayTime(startTime);
      const parsedEnd = parseDayTime(endTime);
      if (parsedStart === undefined || parsedEnd === undefined) {
        return NextResponse.json(
          { error: `${dayOfWeek} times must use 24-hour HH:MM format.` },
          { status: 400 }
        );
      }
      if (Boolean(parsedStart) !== Boolean(parsedEnd)) {
        return NextResponse.json(
          { error: `${dayOfWeek} requires both a start and end time.` },
          { status: 400 }
        );
      }
      dayRows.push({ dayOfWeek, startTime: parsedStart, endTime: parsedEnd });
    }

    const schedule = await prisma.workSchedule.create({
      data: {
        userId: submitter.id,
        residentName: submitter.name,
        assignedCaseworkerId: assignedCaseworkerId || null,
        room: room || '',
        employmentStatus,
        employerName: typeof employerName === 'string' && employerName ? employerName : null,
        employerLocation: typeof employerLocation === 'string' && employerLocation ? employerLocation : null,
        weekOf: weekOfDate,
        monthOf,
        transportation,
        estimatedTravelTime: travelTime,
        residentSignature,
        signatureDate: signatureDateValue,
        days: { create: dayRows },
      },
      include: { days: true },
    });

    return NextResponse.json(schedule);
  } catch (error) {
    console.error('Error creating work schedule:', error);
    return NextResponse.json({ error: 'Failed to submit request', detail: String(error) }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  const session = await getServerSessionInfo(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const schedules = await prisma.workSchedule.findMany({
      where: requestListWhere(session),
      orderBy: { submittedAt: 'desc' },
    });
    return NextResponse.json(await withAssignedCaseworkerNames(schedules));
  } catch (error) {
    console.error('Error fetching work schedules:', error);
    return NextResponse.json(
      { error: 'Failed to fetch work schedules' },
      { status: 500 }
    );
  }
}
