// TEMPORARY TEST ROUTE for creating Salesforce shift Events from work schedules.
// Delete the whole src/app/test-work-schedule-sync/ folder when testing is done.
//
// GET  /test-work-schedule-sync/api  -> approved schedules + the Events saved for them
// POST /test-work-schedule-sync/api  -> { action, ... }
//   "preview" | "run"  { scheduleId, contactId }  sync one schedule (preview writes nothing)
//   "read"             { scheduleId, contactId }  read that week's shift Events from Salesforce
//   "clear"            { userId }                 delete that resident's shift Events
//
// Admins only, and disabled in production builds.

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerSessionInfo } from "@/lib/getServerSessionInfo";
import { can } from "@/lib/permissions";
import { isValidSalesforceId } from "@/lib/salesforce";
import {
  deleteShiftEventsForUser,
  getShiftEventsForWeek,
  getWeekDays,
  syncShiftEventsForSchedule,
} from "@/lib/work-schedule-sync";

export const dynamic = "force-dynamic";

async function guard(request: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const session = await getServerSessionInfo(request);
  if (!session) {
    return NextResponse.json({ error: "Sign in as an admin first." }, { status: 401 });
  }
  if (!can(session.role, "MANAGE_USERS")) {
    return NextResponse.json({ error: "Admins only." }, { status: 403 });
  }
  return null;
}

function salesforceHost() {
  try {
    // Same order as src/lib/salesforce.ts uses to pick the org.
    return new URL(process.env.SF_INSTANCE_URL || process.env.SF_DOMAIN_URL || "").host || null;
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const denied = await guard(request);
  if (denied) return denied;

  const schedules = await prisma.workSchedule.findMany({
    where: { status: "APPROVED" },
    orderBy: [{ weekOf: "desc" }, { submittedAt: "desc" }],
    take: 30,
    include: {
      days: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          salesforceShiftEvents: { orderBy: { dateKey: "asc" } },
        },
      },
    },
  });

  const testContactId = process.env.SF_TEST_CONTACT_ID ?? "";

  return NextResponse.json({
    salesforceHost: salesforceHost(),
    // The one Contact every approval uses while testing (same as the approval route).
    testContactId: isValidSalesforceId(testContactId) ? testContactId : null,
    schedules: schedules.map(({ user, ...schedule }) => {
      const weekDays = getWeekDays(schedule.weekOf);
      const week = weekDays.map((d) => d.dateKey);
      return {
        ...schedule,
        weekDays,
        user: { id: user.id, name: user.name, email: user.email },
        savedEvents: user.salesforceShiftEvents.filter((e) => week.includes(e.dateKey)),
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  const denied = await guard(request);
  if (denied) return denied;

  const body = await request.json().catch(() => ({}));
  const contactId = typeof body.contactId === "string" ? body.contactId.trim() : "";

  try {
    switch (body.action) {
      case "preview":
      case "run":
        return NextResponse.json(
          await syncShiftEventsForSchedule({
            scheduleId: body.scheduleId,
            contactId,
            dryRun: body.action === "preview",
          })
        );

      case "read": {
        if (!isValidSalesforceId(contactId)) {
          return NextResponse.json({ error: "Enter a valid Contact id first." }, { status: 400 });
        }
        const schedule = await prisma.workSchedule.findUnique({ where: { id: body.scheduleId } });
        if (!schedule) {
          return NextResponse.json({ error: "Work schedule not found." }, { status: 404 });
        }
        return NextResponse.json(await getShiftEventsForWeek(contactId, schedule.weekOf));
      }

      case "clear":
        return NextResponse.json(await deleteShiftEventsForUser(body.userId));

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
