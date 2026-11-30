import { NextRequest, NextResponse } from 'next/server'

function clean(value: string | null, fallback = '') {
  return (value || fallback).trim()
}

function eventDateTime(dateValue: string, timeValue: string, fallbackHour = 9) {
  const [year, month, day] = dateValue.split('-').map(Number)
  const [hour = String(fallbackHour), minute = '00'] = (timeValue || `${fallbackHour}:00`).split(':')
  return new Date(year, month - 1, day, Number(hour), Number(minute), 0)
}

function stamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

function escapeICS(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function fileName(title: string) {
  const safe = title.toLowerCase().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')
  return `${safe || 'rock-and-roll-shift'}.ics`
}

function isMobile(req: NextRequest) {
  const ua = req.headers.get('user-agent') || ''
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
}

export function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const title = clean(params.get('title'), 'Rock & Roll Schedule Event')
  const venue = clean(params.get('venue'), 'Rock & Roll Schedule')
  const date = clean(params.get('date'))
  const time = clean(params.get('time'))
  const notes = clean(params.get('notes'))

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'Missing event date' }, { status: 400 })
  }

  const start = eventDateTime(date, time)
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000)

  if (!isMobile(req)) {
    const googleParams = new URLSearchParams({
      action: 'TEMPLATE',
      text: title,
      dates: `${stamp(start)}/${stamp(end)}`,
      location: venue,
      details: notes ? `Notes: ${notes}` : '',
    })
    return NextResponse.redirect(`https://calendar.google.com/calendar/render?${googleParams.toString()}`)
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Rock & Roll Schedule//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeICS(title)}`,
    `LOCATION:${escapeICS(venue)}`,
    notes ? `DESCRIPTION:${escapeICS(notes)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean)

  return new NextResponse(lines.join('\r\n'), {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName(title)}"`,
      'Cache-Control': 'no-store',
    },
  })
}
