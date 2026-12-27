import { NextResponse, type NextRequest } from 'next/server';
import { getAnnouncementManager } from '@/lib/announcementAccess';
import { prisma } from '@/lib/prisma';

// GET /api/events
export async function GET() {
  try {
    const events = await prisma.event.findMany({ orderBy: { startDate: 'asc' } });
    return NextResponse.json(events);
  } catch (error) {
    console.error('Error fetching events:', error);
    return NextResponse.json({ error: 'Failed to fetch events' }, { status: 500 });
  }
}

// POST /api/events
export async function POST(req: NextRequest) {
  try {
    // Only staff who manage announcements may change events.
    const manager = await getAnnouncementManager(req);
    if (manager instanceof NextResponse) return manager;
    const { title, content, startDate, endDate, startTime, endTime } = await req.json();
    if (!title?.trim() || !content?.trim() || !startDate || !endDate || !startTime || !endTime) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
    }
    const newEvent = await prisma.event.create({
      data: {
        title,
        content,
        author: manager.name,
        startDate: new Date(startDate),
        endDate: new Date(endDate),
        startTime: new Date(`${startDate}T${startTime}`),
        endTime: new Date(`${endDate}T${endTime}`),
      },
    });
    return NextResponse.json(newEvent);
  } catch (error) {
    console.error('Error creating event:', error);
    return NextResponse.json({ error: 'Failed to create event' }, { status: 500 });
  }
}
