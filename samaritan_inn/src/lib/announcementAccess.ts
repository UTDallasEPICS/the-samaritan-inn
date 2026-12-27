import { NextResponse, type NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { can } from '@/lib/permissions';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';

/**
 * For creating, editing or deleting announcements and events: the logged-in
 * staff member (with their name, used as "Posted by"), or an error response
 * when nobody is logged in (401) or they may not manage announcements (403).
 */
export async function getAnnouncementManager(
  request: NextRequest
): Promise<{ id: string; name: string } | NextResponse> {
  const session = await getServerSessionInfo(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!can(session.role, 'MANAGE_ANNOUNCEMENTS')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const user = await prisma.user.findUnique({ where: { id: session.id }, select: { name: true } });
  return { id: session.id, name: user?.name ?? '' };
}
