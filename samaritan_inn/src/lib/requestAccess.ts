import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { getServerSessionInfo, type ServerSessionInfo } from '@/lib/getServerSessionInfo';

// Which pass/curfew/work-schedule requests a user may list:
// - admin / lead lifecoach: every request
// - caseworker: only requests assigned to them
// - everyone else: only their own submissions
export function requestListWhere(session: ServerSessionInfo) {
  if (can(session.role, 'VIEW_ALL_CASEWORKER_REQUESTS')) return undefined;
  if (can(session.role, 'VIEW_ALL_REQUESTS')) return { assignedCaseworkerId: session.id };
  return { userId: session.id };
}

// Whether a user may open one request by its ID. Same people as requestListWhere:
// whoever submitted it, the coach it is assigned to, and admins / lead lifecoaches.
export function canViewRequest(
  session: ServerSessionInfo,
  record: { userId: string; assignedCaseworkerId: string | null }
) {
  if (record.userId === session.id) return true;
  if (can(session.role, 'VIEW_ALL_CASEWORKER_REQUESTS')) return true;
  return can(session.role, 'VIEW_ALL_REQUESTS') && record.assignedCaseworkerId === session.id;
}

// Who is submitting a form: the logged-in user and their account name, or a 401
// response when nobody is logged in. Forms are always filed under this user. Any
// userId or name the browser sends is ignored, so nobody can file a form as
// someone else. (It isn't compared either: the ID in the login cookie can be
// stale, which would wrongly block real residents.)
export async function getFormSubmitter(
  request: NextRequest
): Promise<{ id: string; name: string } | NextResponse> {
  const session = await getServerSessionInfo(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { name: true } });
  return { id: session.id, name: user?.name ?? '' };
}

// Attaches the assigned caseworker's name to each request in one query.
export async function withAssignedCaseworkerNames<T extends { assignedCaseworkerId: string | null }>(
  records: T[]
): Promise<(T & { assignedCaseworkerName: string | null })[]> {
  const ids = [...new Set(records.map(r => r.assignedCaseworkerId).filter((id): id is string => !!id))];
  const caseworkers = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const names = new Map(caseworkers.map(c => [c.id, c.name]));

  return records.map(r => ({
    ...r,
    assignedCaseworkerName: r.assignedCaseworkerId ? names.get(r.assignedCaseworkerId) ?? null : null,
  }));
}
