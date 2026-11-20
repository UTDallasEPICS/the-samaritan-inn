import { prisma } from "@/lib/prisma";
import { getUtcDateForTimeZone } from "@/lib/booking";
import {
  createSalesforceEvent,
  deleteSalesforceEvent,
  fetchSalesforceEventsForContact,
  firstOccurrenceOnOrAfter,
  isValidSalesforceId,
  SalesforceError,
  updateSalesforceEvent,
} from "@/lib/salesforce";

// Turns one approved Work Schedule form into Salesforce calendar Events: one
// Event per workday, linked to the resident's Contact through WhoId. Called by
// the approval route (api/pass/work-schedule/[id]) right after the Work Schedule
// record is created, with the same Contact id (SF_TEST_CONTACT_ID for now):
//
//   await syncShiftEventsForSchedule({ scheduleId, contactId });
//
// Each Event's Salesforce id is saved in SalesforceShiftEvent (one row per
// resident per date), so running it again never duplicates Events: unchanged
// days are skipped, changed days are updated in place, removed days are deleted.
// Salesforce failures are returned in `errors`, never thrown, so a failed sync
// can't undo or block the approval itself.

export const SHIFT_SUBJECT_PREFIX = "Work";
export type DayCode = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";

const DAY_CODES: DayCode[] = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const WEEKDAY_NUMBER: Record<DayCode, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;
const SHIFT_DESCRIPTION = "Work shift from a Work Schedule form approved in the Samaritan Inn app.";

// Optional owner (User id) for shift Events. Unset -> the integration user owns
// them, which keeps shifts off case workers' own calendars.
function getShiftOwnerId() {
  const id = process.env.SF_SHIFT_EVENT_OWNER_ID;
  return id && isValidSalesforceId(id) ? id : undefined;
}

type Shift = {
  dateKey: string; // YYYY-MM-DD, Central Time
  startTime: string; // "HH:MM" as submitted
  endTime: string;
  start: Date;
  end: Date;
};

export type ShiftChange = {
  dateKey: string;
  startTime: string;
  endTime: string;
  salesforceEventId?: string;
};

export type ShiftSyncResult = {
  scheduleId: string;
  contactId: string;
  dryRun: boolean;
  weekStart: string | null;
  created: ShiftChange[];
  updated: ShiftChange[];
  deleted: ShiftChange[];
  unchanged: number;
  skipped: string | null;
  errors: string[];
};

function parseTime(value: string | null) {
  const match = value ? TIME_PATTERN.exec(value.trim()) : null;
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

export function addDays(dateKey: string, days: number) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Same dates as the Work Schedule record (createSalesforceWorkSchedule): "Week
// of" is the first day, and each workday is its first occurrence on or after
// it. E.g. week of Wed Dec 2 -> Wed Dec 2 ... Tue Dec 8.
export function getWeekDateKeys(weekOf: Date): Record<DayCode, string> {
  return Object.fromEntries(
    DAY_CODES.map((code) => [code, firstOccurrenceOnOrAfter(weekOf, WEEKDAY_NUMBER[code])])
  ) as Record<DayCode, string>;
}

// The 7 dates of a schedule in calendar order, starting on "Week of".
export function getWeekDays(weekOf: Date) {
  const keys = getWeekDateKeys(weekOf);
  return DAY_CODES.map((dayCode) => ({ dayCode, dateKey: keys[dayCode] })).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );
}

function buildShifts(
  weekOf: Date,
  days: { dayOfWeek: string; startTime: string | null; endTime: string | null }[]
): Shift[] {
  const weekKeys = getWeekDateKeys(weekOf);
  const shifts: Shift[] = [];

  for (const day of days) {
    const dateKey = weekKeys[day.dayOfWeek as DayCode];
    const start = parseTime(day.startTime);
    const end = parseTime(day.endTime);
    if (!dateKey || !start || !end) continue; // day off or incomplete

    const startAt = getUtcDateForTimeZone(dateKey, start.hour, start.minute);
    let endAt = getUtcDateForTimeZone(dateKey, end.hour, end.minute);
    if (endAt <= startAt) {
      // Overnight shift (e.g. 22:00-06:00) ends the next day.
      endAt = getUtcDateForTimeZone(addDays(dateKey, 1), end.hour, end.minute);
    }

    shifts.push({
      dateKey,
      startTime: day.startTime!.trim(),
      endTime: day.endTime!.trim(),
      start: startAt,
      end: endAt,
    });
  }

  return shifts.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

function buildSubject(employerName: string | null) {
  return `${SHIFT_SUBJECT_PREFIX}: ${employerName?.trim() || "Shift"}`;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

// Salesforce answers 404 when the Event was already deleted (e.g. by hand).
function isGoneFromSalesforce(error: unknown) {
  return error instanceof SalesforceError && error.status === 404;
}

export async function syncShiftEventsForSchedule(input: {
  scheduleId: string;
  contactId: string;
  dryRun?: boolean;
}): Promise<ShiftSyncResult> {
  const contactId = input.contactId.trim();
  const result: ShiftSyncResult = {
    scheduleId: input.scheduleId,
    contactId,
    dryRun: input.dryRun ?? false,
    weekStart: null,
    created: [],
    updated: [],
    deleted: [],
    unchanged: 0,
    skipped: null,
    errors: [],
  };

  try {
    if (!isValidSalesforceId(contactId)) {
      result.errors.push(`"${contactId}" is not a valid Salesforce Contact id.`);
      return result;
    }

    const schedule = await prisma.workSchedule.findUnique({
      where: { id: input.scheduleId },
      include: { days: true },
    });
    if (!schedule) {
      result.errors.push("Work schedule not found.");
      return result;
    }
    if (schedule.status !== "APPROVED") {
      result.skipped = `Schedule is ${schedule.status}, only APPROVED schedules are synced.`;
      return result;
    }

    const weekKeys = getWeekDays(schedule.weekOf).map((d) => d.dateKey);
    result.weekStart = weekKeys[0];

    const subject = buildSubject(schedule.employerName);
    const shifts = buildShifts(schedule.weekOf, schedule.days);
    const existing = await prisma.salesforceShiftEvent.findMany({
      where: { userId: schedule.userId, dateKey: { in: weekKeys } },
    });

    const toCreate: Shift[] = [];
    const toUpdate: { shift: Shift; row: (typeof existing)[number] }[] = [];
    for (const shift of shifts) {
      const row = existing.find((r) => r.dateKey === shift.dateKey);
      if (!row) {
        toCreate.push(shift);
      } else if (
        row.startTime !== shift.startTime ||
        row.endTime !== shift.endTime ||
        row.contactId !== contactId ||
        row.subject !== subject
      ) {
        toUpdate.push({ shift, row });
      } else {
        result.unchanged += 1;
      }
    }
    const toDelete = existing.filter(
      (row) => !shifts.some((s) => s.dateKey === row.dateKey)
    );

    const describe = (s: { dateKey: string; startTime: string; endTime: string }, id?: string) => ({
      dateKey: s.dateKey,
      startTime: s.startTime,
      endTime: s.endTime,
      ...(id ? { salesforceEventId: id } : {}),
    });

    if (result.dryRun) {
      result.created = toCreate.map((s) => describe(s));
      result.updated = toUpdate.map(({ shift, row }) => describe(shift, row.salesforceEventId));
      result.deleted = toDelete.map((row) => describe(row, row.salesforceEventId));
      return result;
    }

    const rowData = (shift: Shift, salesforceEventId: string) => ({
      startTime: shift.startTime,
      endTime: shift.endTime,
      contactId,
      subject,
      salesforceEventId,
      workScheduleId: schedule.id,
    });

    const createEvent = (shift: Shift) =>
      createSalesforceEvent({
        title: subject,
        startDate: shift.start.toISOString(),
        endDate: shift.end.toISOString(),
        description: SHIFT_DESCRIPTION,
        ownerId: getShiftOwnerId(),
        whoId: contactId,
      });

    // 1. Days that are no longer workdays.
    for (const row of toDelete) {
      try {
        try {
          await deleteSalesforceEvent(row.salesforceEventId);
        } catch (error) {
          if (!isGoneFromSalesforce(error)) throw error;
        }
        await prisma.salesforceShiftEvent.delete({ where: { id: row.id } });
        result.deleted.push(describe(row, row.salesforceEventId));
      } catch (error) {
        result.errors.push(`Could not delete the Event for ${row.dateKey}: ${errorMessage(error)}`);
      }
    }

    // 2. Days whose hours (or employer/resident) changed: update the same Event.
    for (const { shift, row } of toUpdate) {
      try {
        let eventId = row.salesforceEventId;
        try {
          await updateSalesforceEvent(eventId, {
            Subject: subject,
            StartDateTime: shift.start.toISOString(),
            EndDateTime: shift.end.toISOString(),
            WhoId: contactId,
          });
        } catch (error) {
          if (!isGoneFromSalesforce(error)) throw error;
          eventId = await createEvent(shift); // deleted in Salesforce: make it again
        }
        await prisma.salesforceShiftEvent.update({
          where: { id: row.id },
          data: rowData(shift, eventId),
        });
        result.updated.push(describe(shift, eventId));
      } catch (error) {
        result.errors.push(`Could not update the Event for ${shift.dateKey}: ${errorMessage(error)}`);
      }
    }

    // 3. New workdays.
    for (const shift of toCreate) {
      let eventId: string | null = null;
      try {
        eventId = await createEvent(shift);
        await prisma.salesforceShiftEvent.create({
          data: { userId: schedule.userId, dateKey: shift.dateKey, ...rowData(shift, eventId) },
        });
        result.created.push(describe(shift, eventId));
      } catch (error) {
        const orphan = eventId ? ` (Event ${eventId} was created but not saved locally)` : "";
        result.errors.push(`Could not create the Event for ${shift.dateKey}: ${errorMessage(error)}${orphan}`);
      }
    }
  } catch (error) {
    result.errors.push(errorMessage(error));
  }

  return result;
}

// Deletes every shift Event this app created for one resident (Salesforce and
// local rows). Used by the test page; also the building block if denying an
// approved schedule should remove its Events.
export async function deleteShiftEventsForUser(userId: string) {
  const rows = await prisma.salesforceShiftEvent.findMany({ where: { userId } });
  const deleted: string[] = [];
  const errors: string[] = [];

  for (const row of rows) {
    try {
      try {
        await deleteSalesforceEvent(row.salesforceEventId);
      } catch (error) {
        if (!isGoneFromSalesforce(error)) throw error;
      }
      await prisma.salesforceShiftEvent.delete({ where: { id: row.id } });
      deleted.push(row.dateKey);
    } catch (error) {
      errors.push(`${row.dateKey}: ${errorMessage(error)}`);
    }
  }

  return { deleted, errors };
}

// Reads back the shift Events that exist in Salesforce for a resident's week.
export async function getShiftEventsForWeek(contactId: string, weekOf: Date) {
  const days = getWeekDays(weekOf);
  const from = getUtcDateForTimeZone(days[0].dateKey, 0);
  const to = getUtcDateForTimeZone(addDays(days[0].dateKey, 7), 0);
  const events = await fetchSalesforceEventsForContact(
    contactId,
    from,
    to,
    `${SHIFT_SUBJECT_PREFIX}:`
  );
  return { days, events };
}
