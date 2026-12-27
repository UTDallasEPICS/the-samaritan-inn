import { prisma } from '@/lib/prisma';
import { NextResponse, type NextRequest } from 'next/server';
import { getServerSessionInfo } from '@/lib/getServerSessionInfo';

// Resident names for the chore-coverage search on the forms. Logged-in users only.
export async function GET(req: NextRequest) {
  if (!(await getServerSessionInfo(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim() ?? '';
  const residents = await prisma.user.findMany({
    where: {
      role: 'resident',
      ...(q ? { name: { contains: q } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
    take: 10,
  });
  return NextResponse.json(residents);
}
