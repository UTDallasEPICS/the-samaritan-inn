import { prisma } from '@/lib/prisma';
import { NextResponse } from 'next/server';
import { getAnnouncementManager } from '@/lib/announcementAccess';
import type { NextRequest } from 'next/server';

// Fetch all announcements
export async function GET() {
  try {
    const announcements = await prisma.announcement.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(announcements);
  } catch (error) {
    console.error('Error fetching announcements:', error);
    return NextResponse.json({ error: 'Failed to fetch announcements' }, { status: 500 });
  }
}

// Create a new announcement
export async function POST(req: NextRequest) {
  try {
    const manager = await getAnnouncementManager(req);
    if (manager instanceof NextResponse) return manager;

    const body = await req.json();
    const { title, content, date } = body;

    // Create a new announcement
    const announcement = await prisma.announcement.create({
      // "Posted by" is the logged-in staff member's name.
      data: { title, content, author: manager.name, date },
    });

    return NextResponse.json(announcement);
  } catch (error) {
    console.error('Error creating announcement:', error);
    return NextResponse.json({ error: 'Failed to create announcement' }, { status: 500 });
  }
}