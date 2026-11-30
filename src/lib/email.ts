import { Resend } from 'resend'
import { getCanonicalPublicAppUrl } from './appUrl'

const FROM = process.env.RESEND_FROM || 'Rock & Roll Schedule <onboarding@resend.dev>'
function getResend() { return new Resend(process.env.RESEND_API_KEY) }

async function sendEmail(payload: { from: string; to: string; cc?: string; subject: string; html: string }) {
  const result = await getResend().emails.send(payload)
  if (result.error || !result.data?.id) {
    console.error('Resend email failed:', result.error || 'Missing Resend email id')
    return false
  }
  return true
}

export async function sendDemoLeadNotificationEmail({ to, lead }: {
  to: string
  lead: {
    name: string
    email: string
    phone?: string | null
    venue: string
    employeeCount: string
    schedulingMethod: string
    schedulingMethodOther?: string | null
    staffTypes: string[]
    notes?: string | null
    routingLabel: string
  }
}) {
  const rows: Array<[string, string]> = [
    ['Name', lead.name],
    ['Email', lead.email],
    ['Phone', lead.phone || 'Not provided'],
    ['Venue', lead.venue],
    ['Employee Count', lead.employeeCount],
    ['Scheduling Method', lead.schedulingMethodOther ? lead.schedulingMethod + ' - ' + lead.schedulingMethodOther : lead.schedulingMethod],
    ['Staff Types', lead.staffTypes.length ? lead.staffTypes.join(', ') : 'Not provided'],
    ['Notes', lead.notes || 'Not provided'],
    ['Routing Decision', lead.routingLabel],
  ]

  try {
    return await sendEmail({
      from: FROM,
      to,
      subject: 'New RR Schedule demo lead - ' + lead.venue,
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:#c8f135;font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">RR Schedule Demo Lead</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:28px 24px;border-radius:0 0 8px 8px">' +
        rows.map(([label, value]) => (
          '<div style="border-bottom:1px solid #e6e6e6;padding:12px 0">' +
          '<div style="color:#777;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:4px">' + escapeHtml(label) + '</div>' +
          '<div style="color:#111;font-size:15px;line-height:1.45;white-space:pre-line">' + escapeHtml(value) + '</div>' +
          '</div>'
        )).join('') +
        '</div>' +
        '</div>',
    })
  } catch (e) { console.error('Demo lead notification email failed:', e); return false }
}

export type VenueEmailBrand = {
  name: string
  logoUrl?: string | null
  accentColor?: string | null
  emailFooter?: string | null
}

function normalizeBrand(venue: string | VenueEmailBrand): VenueEmailBrand {
  if (typeof venue === 'string') return { name: venue }
  return venue
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

function safeColor(value?: string | null) {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#c8f135'
}

function formatEmailDate(value: string) {
  const date = new Date(value + 'T12:00:00')
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

function formatEmailTime(value: string) {
  const [hours = '0', minutes = '0'] = value.split(':')
  const date = new Date()
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
}

function compactDateTime(dateValue: string, timeValue: string, fallbackHour: string) {
  const [year, month, day] = dateValue.split('-')
  const [hours = fallbackHour, minutes = '00'] = timeValue ? timeValue.split(':') : [fallbackHour, '00']
  return `${year}${month}${day}T${hours.padStart(2, '0')}${minutes.padStart(2, '0')}00`
}

function shiftWhen(eventDate: string, eventTime: string) {
  const date = formatEmailDate(eventDate)
  return eventTime ? `${date} &bull; ${formatEmailTime(eventTime)}` : date
}

function calendarUrl(eventName: string, venueName: string, eventDate: string, eventTime: string, notes?: string) {
  const params = new URLSearchParams({
    title: eventName,
    venue: venueName,
    date: eventDate,
    time: eventTime || '',
    notes: notes || '',
  })
  return `${getCanonicalPublicAppUrl()}/calendar/add?${params.toString()}`
}

function googleCalendarUrl(eventName: string, venueName: string, eventDate: string, eventTime: string, notes?: string) {
  const start = compactDateTime(eventDate, eventTime, '09')
  const end = compactDateTime(eventDate, eventTime ? String((Number(eventTime.split(':')[0]) + 4) % 24) : '13:00', '13')
  const details = notes ? `Notes: ${notes}` : ''
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: eventName,
    dates: `${start}/${end}`,
    location: venueName,
    details,
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

function brandTitle(venueName: string) {
  return `${venueName} Shifts`
}

function fromForVenue(venue: string | VenueEmailBrand) {
  const brand = normalizeBrand(venue)
  const match = FROM.match(/<(.+)>/)
  if (!match) return FROM
  return `${brandTitle(brand.name)} <${match[1]}>`
}

function emailTemplate(title: string, staffName: string, eventName: string, venue: string | VenueEmailBrand, eventDate: string, eventTime: string, notes?: string, myShiftsUrl?: string) {
  const brand = normalizeBrand(venue)
  const accent = safeColor(brand.accentColor)
  const logo = brand.logoUrl
    ? '<img src="' + escapeHtml(brand.logoUrl) + '" alt="' + escapeHtml(brand.name) + '" style="display:block;max-width:84px;max-height:84px;margin:0 auto 14px;border-radius:8px">' 
    : ''
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const addToCalendarUrl = calendarUrl(eventName, brand.name, eventDate, eventTime, notes)
  return '<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:0">' +
    '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
    logo +
    '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
    '</div>' +
    '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
    '<p style="margin:0 0 24px;color:#444;font-size:14px">' + escapeHtml(title) + '</p>' +
    '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:20px;margin-bottom:24px">' +
    '<div style="font-size:18px;font-weight:700;color:#111;margin-bottom:12px">' + escapeHtml(eventName) + '</div>' +
    '<div style="font-size:13px;color:#666;margin-bottom:6px">Venue: ' + escapeHtml(brand.name) + '</div>' +
    '<div style="font-size:13px;color:#666;margin-bottom:6px">Date: ' + shiftWhen(eventDate, eventTime) + '</div>' +
    (notes ? '<div style="font-size:13px;color:#666">Notes: ' + escapeHtml(notes) + '</div>' : '') +
    '</div>' +
    '<a href="' + escapeHtml(addToCalendarUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 0 24px">Add to Calendar</a>' +
    (myShiftsUrl ? '<a href="' + escapeHtml(myShiftsUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 0 24px 10px">View My Shifts</a>' : '') +
    '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
    '</div>' +
    '</div>'
}

export type BulkAssignmentShift = {
  eventName: string
  eventDate: string
  eventTime: string
  notes?: string | null
}

function roleEmailNoun(roleLabel: string) {
  return roleLabel
    .replace(/\s+staff$/i, '')
    .replace(/\s+engineer$/i, '')
    .toLowerCase()
}

function bulkEmailTemplate(
  staffName: string,
  venue: VenueEmailBrand,
  roleLabel: string,
  shifts: BulkAssignmentShift[],
  myShiftsUrl: string,
  standingRuleText?: string | null
) {
  const brand = normalizeBrand(venue)
  const accent = safeColor(brand.accentColor)
  const logo = brand.logoUrl
    ? '<img src="' + escapeHtml(brand.logoUrl) + '" alt="' + escapeHtml(brand.name) + '" style="display:block;max-width:84px;max-height:84px;margin:0 auto 14px;border-radius:8px">'
    : ''
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const rows = shifts.map(shift => {
    const addToCalendarUrl = calendarUrl(shift.eventName, brand.name, shift.eventDate, shift.eventTime, shift.notes || '')
    return '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:18px;margin-bottom:12px">' +
      '<div style="font-size:17px;font-weight:700;color:#111;margin-bottom:10px">' + escapeHtml(shift.eventName) + '</div>' +
      '<div style="font-size:13px;color:#666;margin-bottom:6px">Role: ' + escapeHtml(roleLabel) + '</div>' +
      '<div style="font-size:13px;color:#666;margin-bottom:6px">Date: ' + shiftWhen(shift.eventDate, shift.eventTime) + '</div>' +
      '<div style="font-size:13px;color:#666;margin-bottom:6px">Venue: ' + escapeHtml(brand.name) + '</div>' +
      (shift.notes ? '<div style="font-size:13px;color:#666;margin-bottom:12px">Notes: ' + escapeHtml(shift.notes) + '</div>' : '') +
      '<a href="' + escapeHtml(addToCalendarUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:5px;padding:10px 14px">Add to Calendar</a>' +
      '</div>'
  }).join('')
  return '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
    '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
    logo +
    '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
    '</div>' +
    '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
    '<p style="margin:0 0 24px;color:#444;font-size:14px">' +
      (standingRuleText
        ? escapeHtml(standingRuleText) + ' Here are your upcoming shifts:'
        : 'You have been assigned to ' + shifts.length + ' upcoming ' + escapeHtml(roleEmailNoun(roleLabel)) + ' shift' + (shifts.length === 1 ? '' : 's') + ':') +
    '</p>' +
    rows +
    '<a href="' + escapeHtml(myShiftsUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px">View My Shifts</a>' +
    '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
    '</div>' +
    '</div>'
}

export async function sendAssignmentEmail({ to, staffName, eventName, eventDate, eventTime, venueName, venueBrand, notes, myShiftsUrl }: {
  to: string; staffName: string; eventName: string; eventDate: string; eventTime: string; venueName: string; venueBrand?: VenueEmailBrand; notes?: string; myShiftsUrl?: string
}) {
  const brand = venueBrand || { name: venueName }
  try {
    return await sendEmail({
      from: fromForVenue(brand), to,
      subject: 'You have been assigned: ' + eventName + ' — ' + shiftWhen(eventDate, eventTime).replace(/&bull;/g, '-'),
      html: emailTemplate('You have been assigned to the following shift:', staffName, eventName, brand, eventDate, eventTime, notes, myShiftsUrl),
    })
  } catch (e) { console.error('Assignment email failed:', e); return false }
}

export async function sendSoundShiftOfferEmail({ to, staffName, eventName, eventDate, eventTime, venueBrand, acceptUrl, declineUrl, notes }: {
  to: string
  staffName: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  acceptUrl: string
  declineUrl: string
  notes?: string | null
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const logo = brand.logoUrl
    ? '<img src="' + escapeHtml(brand.logoUrl) + '" alt="' + escapeHtml(brand.name) + '" style="display:block;max-width:84px;max-height:84px;margin:0 auto 14px;border-radius:8px">'
    : ''
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: 'Can you take sound for ' + eventName + '?',
      html: '<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        logo +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
        '<p style="margin:0 0 24px;color:#444;font-size:14px">' + escapeHtml(brand.name) + ' has an open sound shift. Can you take it?</p>' +
        '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:20px;margin-bottom:24px">' +
        '<div style="font-size:18px;font-weight:700;color:#111;margin-bottom:12px">' + escapeHtml(eventName) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:6px">Date: ' + shiftWhen(eventDate, eventTime) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:6px">Venue: ' + escapeHtml(brand.name) + '</div>' +
        (notes ? '<div style="font-size:13px;color:#666">Notes: ' + escapeHtml(notes) + '</div>' : '') +
        '</div>' +
        '<a href="' + escapeHtml(acceptUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:999px;padding:13px 20px;margin:0 10px 18px 0">Accept shift</a>' +
        '<a href="' + escapeHtml(declineUrl) + '" style="display:inline-block;color:#555;text-decoration:underline;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin:0 0 18px">Decline</a>' +
        '<p style="margin:0 0 10px;color:#777;font-size:12px">This link expires in 7 days. If the shift is already filled, accepting will not change the schedule.</p>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div>' +
        '</div>',
    })
  } catch (e) { console.error('Sound shift offer email failed:', e); return false }
}

export async function sendAssignmentRemovalEmail({ to, staffName, eventName, eventDate, eventTime, venueBrand, managerName, myShiftsUrl }: {
  to: string
  staffName: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  managerName?: string | null
  myShiftsUrl?: string
}) {
  const contact = managerName?.trim() || venueBrand.name
  try {
    return await sendEmail({
      from: fromForVenue(venueBrand),
      to,
      subject: 'Removed from ' + eventName + ' — ' + shiftWhen(eventDate, eventTime).replace(/&bull;/g, '-'),
      html: emailTemplate(
        "You've been removed from " + eventName + ' on ' + formatEmailDate(eventDate) + ' — contact ' + contact + ' if this is a mistake.',
        staffName,
        eventName,
        venueBrand,
        eventDate,
        eventTime,
        '',
        myShiftsUrl
      ),
    })
  } catch (e) { console.error('Assignment removal email failed:', e); return false }
}

export async function sendBulkAssignmentEmail({ to, staffName, roleLabel, shifts, venueBrand, myShiftsUrl, monthLabel, standingRuleText }: {
  to: string; staffName: string; roleLabel: string; shifts: BulkAssignmentShift[]; venueBrand: VenueEmailBrand; myShiftsUrl: string; monthLabel?: string; standingRuleText?: string | null
}) {
  try {
    return await sendEmail({
      from: fromForVenue(venueBrand), to,
      subject: monthLabel
        ? venueBrand.name + ' — your ' + roleEmailNoun(roleLabel) + ' shifts for ' + monthLabel + '.'
        : 'You have been assigned ' + shifts.length + ' shift' + (shifts.length === 1 ? '' : 's'),
      html: bulkEmailTemplate(staffName, venueBrand, roleLabel, shifts, myShiftsUrl, standingRuleText),
    })
  } catch (e) { console.error('Bulk assignment email failed:', e); return false }
}

export type MonthlyScheduleShift = BulkAssignmentShift & {
  roleLabel: string
}

function monthlyScheduleTemplate(staffName: string, venue: VenueEmailBrand, monthLabel: string, shifts: MonthlyScheduleShift[], myShiftsUrl: string) {
  const brand = normalizeBrand(venue)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const rows = shifts.map(shift => {
    const addToCalendarUrl = calendarUrl(shift.eventName, brand.name, shift.eventDate, shift.eventTime, shift.notes || '')
    return '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:18px;margin-bottom:12px">' +
      '<div style="font-size:17px;font-weight:700;color:#111;margin-bottom:10px">' + escapeHtml(shift.eventName) + '</div>' +
      '<div style="font-size:13px;color:#666;margin-bottom:6px">Role: ' + escapeHtml(shift.roleLabel) + '</div>' +
      '<div style="font-size:13px;color:#666;margin-bottom:6px">Date: ' + shiftWhen(shift.eventDate, shift.eventTime) + '</div>' +
      (shift.notes ? '<div style="font-size:13px;color:#666;margin-bottom:12px">Notes: ' + escapeHtml(shift.notes) + '</div>' : '') +
      '<a href="' + escapeHtml(addToCalendarUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:5px;padding:10px 14px">Add to Calendar</a>' +
      '</div>'
  }).join('')
  return '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
    '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
    '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
    '</div>' +
    '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
    '<p style="margin:0 0 24px;color:#444;font-size:14px">You are on for these ' + escapeHtml(monthLabel) + ' shows:</p>' +
    rows +
    '<a href="' + escapeHtml(myShiftsUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px">View My Shifts</a>' +
    '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
    '</div>' +
    '</div>'
}

export async function sendMonthlyScheduleEmail({ to, staffName, monthLabel, shifts, venueBrand, myShiftsUrl }: {
  to: string
  staffName: string
  monthLabel: string
  shifts: MonthlyScheduleShift[]
  venueBrand: VenueEmailBrand
  myShiftsUrl: string
}) {
  try {
    return await sendEmail({
      from: fromForVenue(venueBrand),
      to,
      subject: "You're on for " + venueBrand.name + ' — ' + monthLabel,
      html: monthlyScheduleTemplate(staffName, venueBrand, monthLabel, shifts, myShiftsUrl),
    })
  } catch (e) { console.error('Monthly schedule email failed:', e); return false }
}

export async function sendAvailabilityRequestEmail({ to, staffName, roleLabel, shifts, venueBrand, reviewUrl }: {
  to: string
  staffName: string
  roleLabel: string
  shifts: BulkAssignmentShift[]
  venueBrand: VenueEmailBrand
  reviewUrl: string
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const rows = shifts.map(shift => (
    '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:16px;margin-bottom:10px">' +
      '<div style="font-size:16px;font-weight:700;color:#111;margin-bottom:8px">' + escapeHtml(shift.eventName) + '</div>' +
      '<div style="font-size:13px;color:#666">' + shiftWhen(shift.eventDate, shift.eventTime) + '</div>' +
      (shift.notes ? '<div style="font-size:13px;color:#666;margin-top:6px">Notes: ' + escapeHtml(shift.notes) + '</div>' : '') +
    '</div>'
  )).join('')

  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: staffName + ' submitted availability for ' + shifts.length + ' shift' + (shifts.length === 1 ? '' : 's'),
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">' + escapeHtml(staffName) + ' is available.</p>' +
        '<p style="margin:0 0 24px;color:#444;font-size:14px">Role: ' + escapeHtml(roleLabel) + '. Review and approve in the manager schedule before any staff confirmation is sent.</p>' +
        rows +
        '<a href="' + escapeHtml(reviewUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px">Review Requests</a>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div>' +
        '</div>',
    })
  } catch (e) { console.error('Availability request email failed:', e); return false }
}

export async function sendStaffInviteEmail({ to, staffName, managerName, venueBrand, inviteUrl }: {
  to: string
  staffName: string
  managerName?: string | null
  venueBrand: VenueEmailBrand
  inviteUrl: string
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const firstName = staffName.trim().split(/\s+/)[0] || staffName
  const senderName = managerName?.trim() || brand.name
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: "You're on the schedule at " + brand.name,
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Hey ' + escapeHtml(firstName) + ',</p>' +
        '<p style="margin:0 0 22px;color:#444;font-size:14px;line-height:1.5">' + escapeHtml(senderName) + ' added you to RR Schedule. Set up your account to see your upcoming shifts.</p>' +
        '<a href="' + escapeHtml(inviteUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 0 24px">Set up my account</a>' +
        '<p style="margin:0 0 10px;color:#777;font-size:12px;line-height:1.5">This secure invite expires in 7 days. If it expires, ask a manager to resend it.</p>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div></div>',
    })
  } catch (e) { console.error('Staff invite email failed:', e); return false }
}

export async function sendPasswordResetEmail({ to, recipientName, venueBrand, resetUrl, audience }: {
  to: string
  recipientName: string
  venueBrand: VenueEmailBrand
  resetUrl: string
  audience: 'manager' | 'staff'
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const first = recipientName.trim().split(/\s+/)[0] || recipientName
  const intro = audience === 'manager'
    ? 'Someone asked to reset the manager password for ' + brand.name + ' on RR Schedule. If that was you, use the button below to sign in and set a new password from Settings.'
    : 'Someone asked to reset your RR Schedule passcode at ' + brand.name + '. If that was you, use the button below to choose a new passcode.'
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: audience === 'manager' ? 'Reset your RR Schedule password' : 'Reset your RR Schedule passcode',
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Hey ' + escapeHtml(first) + ',</p>' +
        '<p style="margin:0 0 22px;color:#444;font-size:14px;line-height:1.5">' + escapeHtml(intro) + '</p>' +
        '<a href="' + escapeHtml(resetUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 0 24px">' + (audience === 'manager' ? 'Reset password' : 'Reset passcode') + '</a>' +
        '<p style="margin:0 0 10px;color:#777;font-size:12px;line-height:1.5">If you did not ask for this, you can ignore this email - nothing changes until the link is used. The link expires in 7 days.</p>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div></div>',
    })
  } catch (e) { console.error('Password reset email failed:', e); return false }
}

export async function sendCoverageRequestEmail({ to, staffName, eventName, eventDate, eventTime, venueBrand, roleLabel, originalStaffName, note, prepNotes, coverUrl, declineUrl }: {
  to: string
  staffName: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  roleLabel: string
  originalStaffName: string
  note?: string | null
  prepNotes?: string | null
  coverUrl: string
  declineUrl?: string | null
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const prepBlock = prepNotes?.trim()
    ? '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:18px;margin-bottom:16px">' +
      '<div style="font-size:13px;font-weight:700;color:#111;letter-spacing:1px;text-transform:uppercase;margin-bottom:10px">Prep Notes</div>' +
      '<div style="font-size:13px;color:#666;line-height:1.5">' + escapeHtml(prepNotes.trim()).replace(/\n/g, '<br>') + '</div>' +
      '</div>'
    : ''
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: roleLabel + ' coverage needed: ' + eventName,
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
        '<p style="margin:0 0 24px;color:#444;font-size:14px">We are looking for ' + escapeHtml(roleLabel.toLowerCase()) + ' coverage at ' + escapeHtml(brand.name) + '. If you can cover this shift, let management know below. Thank you!</p>' +
        '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:18px;margin-bottom:16px">' +
        '<div style="font-size:17px;font-weight:700;color:#111;margin-bottom:10px">' + escapeHtml(eventName) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:6px">Venue: ' + escapeHtml(brand.name) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:6px">Date: ' + shiftWhen(eventDate, eventTime) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:6px">Original staff: ' + escapeHtml(originalStaffName) + '</div>' +
        (note ? '<div style="font-size:13px;color:#666">Note: ' + escapeHtml(note) + '</div>' : '') +
        '</div>' +
        prepBlock +
        '<a href="' + escapeHtml(coverUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px">I Can Cover</a>' +
        (declineUrl ? '<a href="' + escapeHtml(declineUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px 10px">Sorry, I Can&#039;t</a>' : '') +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div>' +
        '</div>',
    })
  } catch (e) { console.error('Coverage request email failed:', e); return false }
}

export async function sendCoverageResolvedEmail({ to, staffName, eventName, eventDate, eventTime, venueBrand, message }: {
  to: string
  staffName: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  message: string
}) {
  try {
    return await sendEmail({
      from: fromForVenue(venueBrand),
      to,
      subject: 'Coverage updated: ' + eventName,
      html: emailTemplate(message, staffName, eventName, venueBrand, eventDate, eventTime),
    })
  } catch (e) { console.error('Coverage resolved email failed:', e); return false }
}

export async function sendClaimEmail({ to, staffName, eventName, eventDate, eventTime, venueName, venueBrand, notes }: {
  to: string; staffName: string; eventName: string; eventDate: string; eventTime: string; venueName: string; venueBrand?: VenueEmailBrand; notes?: string
}) {
  const brand = venueBrand || { name: venueName }
  try {
    return await sendEmail({
      from: fromForVenue(brand), to,
      subject: 'Shift confirmed: ' + eventName,
      html: emailTemplate('Your shift has been confirmed:', staffName, eventName, brand, eventDate, eventTime, notes),
    })
  } catch (e) { console.error('Claim email failed:', e); return false }
}

export async function sendReminderEmail({ to, staffName, eventName, eventDate, eventTime, venueName, venueBrand, notes }: {
  to: string; staffName: string; eventName: string; eventDate: string; eventTime: string; venueName: string; venueBrand?: VenueEmailBrand; notes?: string
}) {
  const email = reminderEmailPayload({ to, staffName, eventName, eventDate, eventTime, venueName, venueBrand, notes })
  try {
    return await sendEmail({
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
    })
  } catch (e) { console.error('Reminder email failed:', e); return false }
}

export function reminderEmailPayload({ to, staffName, eventName, eventDate, eventTime, venueName, venueBrand, notes }: {
  to: string; staffName: string; eventName: string; eventDate: string; eventTime: string; venueName: string; venueBrand?: VenueEmailBrand; notes?: string
}) {
  const brand = venueBrand || { name: venueName }
  return {
    from: fromForVenue(brand),
    to,
    subject: 'Reminder: upcoming shift - ' + eventName,
    html: emailTemplate('Reminder: you have an upcoming shift:', staffName, eventName, brand, eventDate, eventTime, notes),
  }
}

export async function sendEventUpdateEmail({ to, staffName, eventName, eventDate, eventTime, venueBrand, category, message }: {
  to: string
  staffName: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  category: string
  message: string
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: category + ' update: ' + eventName,
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Hi ' + escapeHtml(staffName) + ',</p>' +
        '<p style="margin:0 0 20px;color:#444;font-size:14px;line-height:1.5">There is a new ' + escapeHtml(category.toLowerCase()) + ' update for your shift.</p>' +
        '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:18px;margin-bottom:22px">' +
        '<div style="font-size:18px;font-weight:700;color:#111;margin-bottom:10px">' + escapeHtml(eventName) + '</div>' +
        '<div style="font-size:13px;color:#666;margin-bottom:14px">' + shiftWhen(eventDate, eventTime) + '</div>' +
        '<div style="font-size:12px;color:#777;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">' + escapeHtml(category) + '</div>' +
        '<div style="font-size:14px;color:#222;line-height:1.5;white-space:pre-line">' + escapeHtml(message).replace(/\n/g, '<br>') + '</div>' +
        '</div>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div></div>',
    })
  } catch (e) { console.error('Event update email failed:', e); return false }
}

export async function sendGoogleChangeReviewEmail({ to, venueBrand, changes, reviewUrl, months }: {
  to: string
  venueBrand: VenueEmailBrand
  changes: Array<{ eventName: string; eventDate: string | null; changeType: string; summary: string }>
  reviewUrl: string
  months: string[]
}) {
  const brand = normalizeBrand(venueBrand)
  const accent = safeColor(brand.accentColor)
  const footer = brand.emailFooter?.trim() || 'Rock & Roll Schedule - Venue Staffing Made Simple'
  const label: Record<string, string> = {
    cancelled: 'Cancellation',
    time_changed: 'Date/time change',
    title_changed: 'Title change',
    details_changed: 'Description change',
  }
  const rows = changes.slice(0, 12).map(change => (
    '<div style="background:#fff;border:1px solid #e5e5e5;border-radius:6px;padding:16px;margin-bottom:10px">' +
      '<div style="font-size:15px;font-weight:700;color:#111;margin-bottom:8px">' + escapeHtml(change.eventName) + '</div>' +
      '<div style="font-size:12px;color:#777;text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">' +
        escapeHtml(label[change.changeType] || 'Google change') +
        (change.eventDate ? ' &bull; ' + escapeHtml(change.eventDate) : '') +
      '</div>' +
      '<div style="font-size:13px;color:#444;line-height:1.5">' + escapeHtml(change.summary) + '</div>' +
    '</div>'
  )).join('')
  const extra = changes.length > 12
    ? '<p style="margin:0 0 18px;color:#666;font-size:13px">Plus ' + String(changes.length - 12) + ' more pending change' + (changes.length - 12 === 1 ? '' : 's') + '.</p>'
    : ''
  try {
    return await sendEmail({
      from: fromForVenue(brand),
      to,
      subject: changes.length + ' Google Calendar change' + (changes.length === 1 ? '' : 's') + ' need review',
      html: '<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:0">' +
        '<div style="background:#0a0a0a;padding:20px 24px;border-radius:8px 8px 0 0">' +
        '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(brandTitle(brand.name)) + '</span>' +
        '</div>' +
        '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
        '<p style="margin:0 0 8px;color:#111;font-size:16px">Google Calendar changes need manager review.</p>' +
        '<p style="margin:0 0 24px;color:#444;font-size:14px;line-height:1.5">The automatic checker scanned ' + escapeHtml(months.join(' and ')) + ' and queued these changes. Nothing has been applied locally, and staff have not been notified.</p>' +
        rows +
        extra +
        '<a href="' + escapeHtml(reviewUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:12px 0 24px">Review Google Changes</a>' +
        '<p style="margin:0;color:#999;font-size:12px">' + escapeHtml(footer) + '</p>' +
        '</div>' +
        '</div>',
    })
  } catch (e) { console.error('Google change review email failed:', e); return false }
}

function briefLine(label: string, value?: string | null, link?: string | null) {
  if (!value) return ''
  const body = link
    ? '<a href="' + escapeHtml(link) + '" style="color:#111;text-decoration:underline">' + escapeHtml(value) + '</a>'
    : escapeHtml(value)
  return '<tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#777;font-size:12px;text-transform:uppercase;letter-spacing:1px;width:180px;vertical-align:top">' + escapeHtml(label) + '</td><td style="padding:10px 0;border-bottom:1px solid #eee;color:#222;font-size:14px;line-height:1.45">' + body.replace(/\n/g, '<br>') + '</td></tr>'
}

export async function sendEventBriefEmail({ to, cc, eventName, eventDate, eventTime, venueBrand, notes, eventSchedule, publicEventDescription, ticketUrl, ticketPriceNote, hospitalityNotes, venueRules, venueAddress, mapsUrl, parkingInstructions, loadInNotes, wifiInfo, greenRoomNotes, venueContactName, venueContactPhone, venueContactEmail, accessibilityNotes }: {
  to: string
  cc?: string
  eventName: string
  eventDate: string
  eventTime: string
  venueBrand: VenueEmailBrand
  notes?: string | null
  eventSchedule?: string | null
  publicEventDescription?: string | null
  ticketUrl?: string | null
  ticketPriceNote?: string | null
  hospitalityNotes?: string | null
  venueRules?: string | null
  venueAddress?: string | null
  mapsUrl?: string | null
  parkingInstructions?: string | null
  loadInNotes?: string | null
  wifiInfo?: string | null
  greenRoomNotes?: string | null
  venueContactName?: string | null
  venueContactPhone?: string | null
  venueContactEmail?: string | null
  accessibilityNotes?: string | null
}) {
  const accent = safeColor(venueBrand.accentColor)
  const addToCalendarUrl = calendarUrl(eventName, venueBrand.name, eventDate, eventTime, notes || '')
  const contact = [venueContactName, venueContactPhone, venueContactEmail].filter(Boolean).join(' / ')
  const rows =
    briefLine('Venue', venueBrand.name) +
    briefLine('When', shiftWhen(eventDate, eventTime)) +
    briefLine('Description', publicEventDescription) +
    briefLine('Event Schedule', eventSchedule) +
    briefLine('Tickets', ticketPriceNote || ticketUrl, ticketUrl || null) +
    briefLine('Address', venueAddress, mapsUrl || null) +
    briefLine('Load-In', loadInNotes) +
    briefLine('Parking', parkingInstructions) +
    briefLine('Wi-Fi', wifiInfo) +
    briefLine('Green Room', greenRoomNotes) +
    briefLine('Hospitality', hospitalityNotes) +
    briefLine('Venue Rules', venueRules) +
    briefLine('Contact', contact) +
    briefLine('Accessibility', accessibilityNotes) +
    briefLine('Event Notes', notes)
  const html = '<div style="font-family:sans-serif;max-width:680px;margin:0 auto;padding:0">' +
    '<div style="background:#0a0a0a;padding:22px 24px;border-radius:8px 8px 0 0">' +
    '<span style="color:' + accent + ';font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">' + escapeHtml(venueBrand.name) + ' Event Brief</span>' +
    '</div>' +
    '<div style="background:#f9f9f9;padding:32px 24px;border-radius:0 0 8px 8px">' +
    '<h1 style="margin:0 0 8px;color:#111;font-size:26px;line-height:1.2">' + escapeHtml(eventName) + '</h1>' +
    '<p style="margin:0 0 24px;color:#555;font-size:15px">' + shiftWhen(eventDate, eventTime) + '</p>' +
    '<table role="presentation" style="border-collapse:collapse;width:100%;background:#fff;border:1px solid #e5e5e5;border-radius:6px;margin-bottom:24px">' +
    '<tbody>' + rows + '</tbody></table>' +
    '<a href="' + escapeHtml(addToCalendarUrl) + '" style="display:inline-block;background:' + accent + ';color:#111;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 10px 12px 0">Add to Calendar</a>' +
    (mapsUrl ? '<a href="' + escapeHtml(mapsUrl) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;border-radius:6px;padding:12px 18px;margin:0 0 12px">Get Directions</a>' : '') +
    '</div></div>'
  try {
    return await sendEmail({
      from: fromForVenue(venueBrand),
      to,
      ...(cc ? { cc } : {}),
      subject: 'Event brief: ' + eventName,
      html,
    })
  } catch (e) { console.error('Event brief email failed:', e); return false }
}
