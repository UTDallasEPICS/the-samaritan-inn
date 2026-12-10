import { NextResponse, type NextRequest } from 'next/server'
import { getAnnouncementManager } from '@/lib/announcementAccess'
import { prisma } from '@/lib/prisma'

// PUT /api/events/:id
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    // Only staff who manage announcements may change events.
    const manager = await getAnnouncementManager(req);
    if (manager instanceof NextResponse) return manager;
    const { title, content, startDate, endDate, startTime, endTime } =
      await req.json()

    // validate…
    if (
      !title?.trim() ||
      !content?.trim() ||
      !startDate ||
      !endDate ||
      !startTime ||
      !endTime
    ) {
      return NextResponse.json(
        { error: 'All fields are required' },
        { status: 400 }
      )
    }

    // Option A: client already sends full ISO strings for startTime/endTime,
    // so just parse them directly:
    const updatedEvent = await prisma.event.update({
      where: { id },
      data: {
        title,
        content,
        startDate: new Date(startDate),
        endDate:   new Date(endDate),
        startTime: new Date(startTime),
        endTime:   new Date(endTime),
      },
    })

    return NextResponse.json(updatedEvent)
  } catch (error) {
    console.error('Error updating event:', error)
    return NextResponse.json(
      { error: 'Failed to update event' },
      { status: 500 }
    )
  }
}

// DELETE /api/events/:id
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  try {
    // Only staff who manage announcements may change events.
    const manager = await getAnnouncementManager(req);
    if (manager instanceof NextResponse) return manager;
    await prisma.event.delete({ where: { id } })
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting event:', error)
    return NextResponse.json(
      { error: 'Failed to delete event' },
      { status: 500 }
    )
  }
}
