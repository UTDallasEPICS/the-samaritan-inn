import { prisma } from '@/lib/prisma';
import { NextResponse, type NextRequest } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';

// Staff names for the caseworker pickers on the forms. Logged-in users only.
export async function GET(req: NextRequest) {
  if (!(await getServerSessionInfo(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const caseworkers = await prisma.user.findMany({
    where: { role: { in: ['admin', 'caseworker', 'lead_lifecoach'] } },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  return NextResponse.json(caseworkers);
}
